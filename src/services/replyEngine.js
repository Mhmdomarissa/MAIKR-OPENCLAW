import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "../utils/sheetStructure.js";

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

export async function checkRepliesThreadBased({ spreadsheetId, tabName, campaignId, maxLookbackDays = 14 }) {
  console.log(`\n📬 Checking replies (Thread-Based + Timestamp)...`);

  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });
  const gmail = google.gmail({ version: "v1", auth });

  // 1. Inspect Sheet
  const info = await inspectSheet({ spreadsheetId, tabName });
  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const statusIdx = headersLower.indexOf("status");
  const threadIdx = headersLower.indexOf("thread_id");
  const replyDetectedIdx = headersLower.indexOf("reply_detected_at");
  const lastActionIdx = headersLower.indexOf("last_action_at");
  const sentAtIdx = headersLower.indexOf("sent_at");
  const campaignIdx = headersLower.indexOf("campaign_id");

  if (statusIdx === -1 || threadIdx === -1 || replyDetectedIdx === -1 || sentAtIdx === -1) {
    throw new Error("Missing columns: need status, thread_id, reply_detected_at, sent_at");
  }

  // 2. Read Sheet Data
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;
  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${tabName}'!A${dataStartRow}:${lastCol}5000`;

  const sheetRes = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
  const rows = sheetRes.data.values || [];

  // 3. Build Thread Map
  // threadId -> { rowIndex, sentAtMs, currentStatus }
  const threadMap = new Map();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const status = norm(row[statusIdx]);
    const tid = norm(row[threadIdx]);
    const cid = campaignIdx !== -1 ? norm(row[campaignIdx]) : null;
    const sentAtStr = norm(row[sentAtIdx]);

    if (campaignId && cid !== campaignId) continue;

    // Check eligible statuses: SENT or FOLLOWUP_SENT
    if ((status === "SENT" || status === "FOLLOWUP_SENT") && tid && sentAtStr) {
      const sentAtMs = new Date(sentAtStr).getTime();
      if (!isNaN(sentAtMs)) {
        threadMap.set(tid, { rowIndex: dataStartRow + i, sentAtMs });
      }
    }
  }

  console.log(`   Monitoring ${threadMap.size} active threads for replies.`);
  if (threadMap.size === 0) {
    return { scanned: 0, matched: 0, updated: 0 };
  }

  // 4. Search Gmail Inbox
  const query = `in:inbox -from:me newer_than:${maxLookbackDays}d`;

  let messages = [];
  try {
    const searchRes = await gmail.users.messages.list({
      userId: "me",
      q: query,
      maxResults: 100
    });
    messages = searchRes.data.messages || [];
  } catch (e) {
    console.error("   Gmail Search Failed:", e.message);
    return { error: e.message };
  }

  console.log(`   Found ${messages.length} potential reply messages.`);

  // 5. Process Messages
  let stats = { scanned: messages.length, matched: 0, updated: 0 };
  const updates = [];
  const processedThreads = new Set();

  for (const msg of messages) {
    const tid = msg.threadId;

    if (!threadMap.has(tid)) continue;
    if (processedThreads.has(tid)) continue; // Already handled this thread

    stats.matched++;

    // Get message details for timestamp
    const msgDetails = await gmail.users.messages.get({
      userId: "me",
      id: msg.id,
      format: "metadata"
    });

    const internalDate = parseInt(msgDetails.data.internalDate); // ms string
    const { rowIndex, sentAtMs } = threadMap.get(tid);

    // CRITICAL: Only count as reply if it came AFTER the email was sent
    if (internalDate > sentAtMs) {
      const timeNow = new Date().toISOString();
      processedThreads.add(tid);

      updates.push({
        range: `'${tabName}'!${colToA1(statusIdx)}${rowIndex}`,
        values: [["REPLIED"]]
      });
      updates.push({
        range: `'${tabName}'!${colToA1(replyDetectedIdx)}${rowIndex}`,
        values: [[timeNow]]
      });
      if (lastActionIdx !== -1) {
        updates.push({
          range: `'${tabName}'!${colToA1(lastActionIdx)}${rowIndex}`,
          values: [[timeNow]]
        });
      }

      stats.updated++;
    }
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
