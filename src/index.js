import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";
import { google } from "googleapis";
import { getGoogleClient } from "./config/googleAuth.js";
import { inspectSheet } from "./utils/sheetStructure.js";
import { draftForCampaign } from "./services/draftEngine.js";
import { sendDraftsForCampaign } from "./services/sendEngine.js";
import { assignCampaignToNewRows } from "./services/campaign.js";
import { checkBouncesThreadBased } from "./services/bounceEngine.js";
import { checkRepliesThreadBased } from "./services/replyEngine.js";
import { runStatusEvaluation } from "./services/statusEngine.js";
import { sendFollowups } from "./services/followupEngine.js";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN missing");

const bot = new TelegramBot(token, { polling: true });

let selectedCampaign = null;
let pendingSendCount = 0;
let pendingFollowupCount = 0;

console.log("🤖 Agent (Enhanced) is running...");

bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text?.trim();

  if (!text) return;

  // 1. /start
  if (text === "/start") {
    return bot.sendMessage(
      chatId,
      `Hello! I am your Outreach Agent 2.0 🚀\n\n` +
      `/campaign NAME - select campaign\n` +
      `/stats - view funnel\n` +
      `/draft N - draft N emails\n` +
      `/send N - send N drafts\n` +
      `/check_status - update bounces/replies/transitions\n` +
      `/followup N - send N follow-ups`
    );
  }

  // 2. /campaign
  if (text.startsWith("/campaign")) {
    const parts = text.split(" ");
    if (parts.length < 2) return bot.sendMessage(chatId, "Usage: /campaign NAME");
    selectedCampaign = parts[1];

    // Auto-assign new rows
    try {
      const { assigned } = await assignCampaignToNewRows({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
        campaignId: selectedCampaign
      });
      return bot.sendMessage(chatId, `✅ Selected: ${selectedCampaign}\n(Assigned to ${assigned} new rows)`);
    } catch (e) {
      console.error(e);
      return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
    }
  }

  // 3. /stats
  if (text === "/stats") {
    if (!selectedCampaign) return bot.sendMessage(chatId, "Select campaign first: /campaign NAME");

    try {
      const auth = await getGoogleClient();
      const sheets = google.sheets({ version: "v4", auth });

      const info = await inspectSheet({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
      });

      const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());
      const statusIdx = headersLower.indexOf("status");
      const campaignIdx = headersLower.indexOf("campaign_id");

      if (statusIdx === -1 || campaignIdx === -1) {
        return bot.sendMessage(chatId, "Sheet missing status/campaign_id columns.");
      }

      const safeTab = String(process.env.GOOGLE_SHEET_TAB || "").trim().replace(/'/g, "''");
      const dataStartRow = info.headerRowNumber + 1;

      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        range: `'${safeTab}'!A${dataStartRow}:ZZ5000`,
      });

      const rows = res.data.values || [];
      const stats = {};

      for (const r of rows) {
        const cid = (r[campaignIdx] || "").trim();
        if (cid !== selectedCampaign) continue;
        const s = (r[statusIdx] || "EMPTY").trim();
        stats[s] = (stats[s] || 0) + 1;
      }

      return bot.sendMessage(chatId, `📊 Stats for ${selectedCampaign}:\n` + JSON.stringify(stats, null, 2));
    } catch (e) {
      console.error(e);
      return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
    }
  }

  // 4. /draft
  if (text.startsWith("/draft")) {
    if (!selectedCampaign) return bot.sendMessage(chatId, "Select campaign first: /campaign NAME");
    const count = parseInt(text.split(" ")[1] || "5");

    try {
      const res = await draftForCampaign({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
        campaignId: selectedCampaign,
        maxDrafts: count,
      });

      return bot.sendMessage(chatId, `📝 Drafted ${res.drafted} emails.`);
    } catch (e) {
      console.error(e);
      return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
    }
  }

  // 5. /send
  if (text.startsWith("/send")) {
    if (!selectedCampaign) return bot.sendMessage(chatId, "Select campaign first: /campaign NAME");
    const count = parseInt(text.split(" ")[1] || "5");
    pendingSendCount = count;
    return bot.sendMessage(chatId, `⚠️ Ready to SEND ${count} emails?\nType CONFIRM_SEND to proceed.`);
  }

  if (text === "CONFIRM_SEND") {
    if (pendingSendCount > 0) {
      try {
        const res = await sendDraftsForCampaign({
          spreadsheetId: process.env.GOOGLE_SHEET_ID,
          tabName: process.env.GOOGLE_SHEET_TAB,
          campaignId: selectedCampaign,
          maxSends: pendingSendCount,
        });

        pendingSendCount = 0;
        return bot.sendMessage(chatId, `🚀 Sent ${res.sent} emails.`);
      } catch (e) {
        console.error(e);
        return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
      }
    }

    // Also handle Confirm Followup
    if (pendingFollowupCount > 0) {
      try {
        const res = await sendFollowups({
          spreadsheetId: process.env.GOOGLE_SHEET_ID,
          tabName: process.env.GOOGLE_SHEET_TAB,
          campaignId: selectedCampaign,
          maxFollowups: pendingFollowupCount
        });

        pendingFollowupCount = 0;
        return bot.sendMessage(chatId, `� Sent ${res.sent} follow-ups.`);
      } catch (e) {
        console.error(e);
        return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
      }
    }

    return bot.sendMessage(chatId, "Nothing pending confirmation.");
  }

  // 6. /check_status
  if (text === "/check_status") {
    try {
      bot.sendMessage(chatId, "🔍 Running Status Checks (Bounces, Replies, Transitions)...");

      const bounces = await checkBouncesThreadBased({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
        campaignId: selectedCampaign // optional filter
      });

      const replies = await checkRepliesThreadBased({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
        campaignId: selectedCampaign
      });

      const status = await runStatusEvaluation({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
        tabName: process.env.GOOGLE_SHEET_TAB,
        campaignId: selectedCampaign,
        waitDays: 3
      });

      let msg = "✅ Check Complete:\n";
      msg += `Bounces: ${bounces.updated} (Hard: ${bounces.hard}, Soft: ${bounces.soft})\n`;
      msg += `Replies: ${replies.updated}\n`;
      msg += `Transitions (to NO_REPLY_PENDING): ${status.updated}`;

      return bot.sendMessage(chatId, msg);
    } catch (e) {
      console.error(e);
      return bot.sendMessage(chatId, `❌ Error: ${e.message}`);
    }
  }

  // 7. /followup
  if (text.startsWith("/followup")) {
    if (!selectedCampaign) return bot.sendMessage(chatId, "Select campaign first: /campaign NAME");
    const count = parseInt(text.split(" ")[1] || "5");
    pendingFollowupCount = count;
    return bot.sendMessage(chatId, `⚠️ Ready to send ${count} FOLLOW-UPS?\nType CONFIRM_SEND to proceed.`);
  }

  // Polling errors
  bot.on("polling_error", (error) => {
    // console.error(`[polling_error] ${JSON.stringify(error)}`);
  });
});