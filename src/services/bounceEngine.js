import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "../utils/sheetStructure.js";

// Helper to normalize strings
const norm = (str) => String(str || "").trim();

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

export async function checkBouncesThreadBased({ spreadsheetId, tabName, campaignId, maxLookbackDays = 14 }) {
  console.log(`\n🔍 Checking bounces (Thread-Based)...`);

  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });
  const gmail = google.gmail({ version: "v1", auth });

  // 1. Inspect Sheet
  const info = await inspectSheet({ spreadsheetId, tabName });
  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const statusIdx = headersLower.indexOf("status");
  const threadIdx = headersLower.indexOf("thread_id");
  const bounceTypeIdx = headersLower.indexOf("bounce_type"); // might be missing
  const bounceDetectedIdx = headersLower.indexOf("bounce_detected_at");
  const errorReasonIdx = headersLower.indexOf("error_reason");
  const lastActionIdx = headersLower.indexOf("last_action_at");
  const campaignIdx = headersLower.indexOf("campaign_id");

  if (statusIdx === -1 || threadIdx === -1 || bounceDetectedIdx === -1) {
    throw new Error("Missing required columns: status, thread_id, bounce_detected_at");
  }

  // 2. Read Sheet Data
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;
  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${tabName}'!A${dataStartRow}:${lastCol}5000`;

  const sheetRes = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
  const rows = sheetRes.data.values || [];

  // 3. Build Thread Map
  // Map threadId -> { rowIndex, currentStatus }
  // Only for rows that are SENT or FOLLOWUP_SENT
  const threadMap = new Map();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const status = norm(row[statusIdx]);
    const tid = norm(row[threadIdx]);
    const cid = campaignIdx !== -1 ? norm(row[campaignIdx]) : null;

    if (campaignId && cid !== campaignId) continue;

    if ((status === "SENT" || status === "FOLLOWUP_SENT") && tid) {
      threadMap.set(tid, { rowIndex: dataStartRow + i, status });
    }
  }

  console.log(`   Monitoring ${threadMap.size} active threads for bounces.`);
  if (threadMap.size === 0) {
    return { found: 0, matched: 0, updated: 0, hard: 0, soft: 0, unknown: 0 };
  }

  // 4. Search Gmail for Bounces
  const query = `(from:mailer-daemon OR from:postmaster OR subject:(Delivery Status Notification) OR subject:(Undelivered Mail Returned)) newer_than:${maxLookbackDays}d`;

  let messages = [];
  try {
    const searchRes = await gmail.users.messages.list({
      userId: "me",
      q: query,
      maxResults: 100 // Process batch of 100
    });
    messages = searchRes.data.messages || [];
  } catch (e) {
    console.error("   Gmail Search Failed:", e.message);
    return { error: e.message };
  }

  console.log(`   Found ${messages.length} potential bounce messages.`);

  // 5. Process Messages
  let stats = { found: messages.length, matched: 0, updated: 0, hard: 0, soft: 0, unknown: 0 };
  const updates = [];

  for (const msg of messages) {
    const tid = msg.threadId;
    if (!threadMap.has(tid)) continue; // Ignore if not in our active list

    stats.matched++;

    // Fetch full message to analyze
    const msgDetails = await gmail.users.messages.get({
      userId: "me",
      id: msg.id,
      format: "full"
    });

    const snippet = (msgDetails.data.snippet || "").toLowerCase();
    const payload = JSON.stringify(msgDetails.data.payload || {}).toLowerCase();
    const content = snippet + " " + payload;

    // Classification Logic
    let newStatus = "BOUNCE_UNKNOWN";
    let reason = "Unknown reason";

    // Hard patterns: 550, 554, address not found, user unknown
    const hardKeywords = ["550", "551", "552", "553", "554", "address not found", "does not exist", "user unknown", "no such user", "permanent error", "rejected"];
    // Soft patterns: 421, 450, 451, mailbox full
    const softKeywords = ["421", "450", "451", "452", "temporary failure", "mailbox full", "quota exceeded", "try again later"];

    // Check Hard Match
    const hardMatch = hardKeywords.find(k => content.includes(k));
    if (hardMatch) {
      newStatus = "BOUNCED_HARD";
      reason = `Hard Bounce: ${hardMatch}`;
      stats.hard++;
    } else {
      // Check Soft Match
      const softMatch = softKeywords.find(k => content.includes(k));
      if (softMatch) {
        newStatus = "BOUNCED_SOFT";
        reason = `Soft Bounce: ${softMatch}`;
        stats.soft++;
      } else {
        stats.unknown++;
      }
    }

    const { rowIndex } = threadMap.get(tid);
    const timeNow = new Date().toISOString();

    updates.push({
      range: `'${tabName}'!${colToA1(statusIdx)}${rowIndex}`,
      values: [[newStatus]]
    });
    if (bounceTypeIdx !== -1) {
      updates.push({
        range: `'${tabName}'!${colToA1(bounceTypeIdx)}${rowIndex}`,
        values: [[newStatus]]
      });
    }
    updates.push({
      range: `'${tabName}'!${colToA1(bounceDetectedIdx)}${rowIndex}`,
      values: [[timeNow]]
    });
    if (errorReasonIdx !== -1) {
      updates.push({
        range: `'${tabName}'!${colToA1(errorReasonIdx)}${rowIndex}`,
        values: [[reason]]
      });
    }
    if (lastActionIdx !== -1) {
      updates.push({
        range: `'${tabName}'!${colToA1(lastActionIdx)}${rowIndex}`,
        values: [[timeNow]]
      });
    }

    stats.updated++;
    threadMap.delete(tid); // Prevent processing same thread twice in one run
  }

  // 6. Batch Update
  if (updates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: updates
      }
    });
  }

  console.log(`   Result:`, stats);
  return stats;
}
