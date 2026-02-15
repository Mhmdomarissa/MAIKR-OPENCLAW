import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "../utils/sheetStructure.js";

function norm(s) {
  return String(s || "").trim();
}

function nowISO() {
  return new Date().toISOString();
}

function colToA1(n) {
  let s = "";
  n += 1;
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function sendDraftsForCampaign({
  spreadsheetId,
  tabName,
  campaignId,
  maxSends = 5,
  maxRows = 5000,
}) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });
  const gmail = google.gmail({ version: "v1", auth });

  const info = await inspectSheet({ spreadsheetId, tabName });
  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const statusIdx = headersLower.indexOf("status");
  const campaignIdx = headersLower.indexOf("campaign_id");
  const draftIdIdx = headersLower.indexOf("draft_id");
  const messageIdIdx = headersLower.indexOf("message_id");
  const threadIdIdx = headersLower.indexOf("thread_id");
  const lastActionIdx = headersLower.indexOf("last_action_at");

  if (statusIdx === -1) throw new Error("status column missing.");
  if (campaignIdx === -1) throw new Error("campaign_id column missing.");
  if (draftIdIdx === -1) throw new Error("draft_id column missing.");
  if (messageIdIdx === -1) throw new Error("message_id column missing.");
  if (threadIdIdx === -1) throw new Error("thread_id column missing.");
  if (lastActionIdx === -1) throw new Error("last_action_at column missing.");

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;

  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${safeTab}'!A${dataStartRow}:${lastCol}${dataStartRow + maxRows - 1}`;

  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
  const rows = res.data.values || [];

  let sent = 0;

  const statusUpdates = [];
  const messageUpdates = [];
  const threadUpdates = [];
  const lastActionUpdates = [];
  const sentAtUpdates = [];

  const sentAtIdx = headersLower.indexOf("sent_at");

  for (let i = 0; i < rows.length && sent < maxSends; i++) {
    const r = rows[i] || [];
    const rowNumber = dataStartRow + i;

    const status = norm(r[statusIdx]);
    const campaign = norm(r[campaignIdx]);
    const draftId = norm(r[draftIdIdx]);

    if (status === "DRAFTED" && campaign === campaignId && draftId) {
      const sendRes = await gmail.users.drafts.send({
        userId: "me",
        requestBody: { id: draftId },
      });

      const messageId = sendRes.data.id;
      const threadId = sendRes.data.threadId;
      const now = nowISO();

      statusUpdates.push({
        range: `'${safeTab}'!${colToA1(statusIdx)}${rowNumber}`,
        values: [["SENT"]],
      });

      messageUpdates.push({
        range: `'${safeTab}'!${colToA1(messageIdIdx)}${rowNumber}`,
        values: [[messageId]],
      });

      threadUpdates.push({
        range: `'${safeTab}'!${colToA1(threadIdIdx)}${rowNumber}`,
        values: [[threadId]],
      });

      lastActionUpdates.push({
        range: `'${safeTab}'!${colToA1(lastActionIdx)}${rowNumber}`,
        values: [[now]],
      });

      if (sentAtIdx !== -1) {
        sentAtUpdates.push({
          range: `'${safeTab}'!${colToA1(sentAtIdx)}${rowNumber}`,
          values: [[now]]
        });
      }

      sent++;
    }
  }

  async function batchUpdate(data) {
    if (!data.length) return;
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "RAW", data },
    });
  }

  await batchUpdate(statusUpdates);
  await batchUpdate(messageUpdates);
  await batchUpdate(threadUpdates);
  await batchUpdate(lastActionUpdates);

  return { sent, headerRowNumber: headerRow, dataStartRow };
}