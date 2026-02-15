import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";

function norm(s) {
  return String(s || "").trim();
}

// tries to detect a header row by scoring candidates
function scoreHeaderRow(row) {
  if (!row || row.length === 0) return 0;

  const cells = row.map(c => norm(c).toLowerCase());

  // Weights
  // Email is mandatory for our purposes, so it gets a huge weight.
  // We match "email", "e-mail", "email address"
  const hasEmail = cells.some(c => c === "email" || c === "e-mail" || c === "email address");

  // Name is good to have
  const hasName = cells.some(c => c === "name" || c === "first name" || c === "firstname");

  // Typical system columns
  const hasStatus = cells.includes("status");
  const hasThreadId = cells.includes("thread_id");

  let score = 0;
  if (hasEmail) score += 10;
  if (hasName) score += 5;
  if (hasStatus) score += 3;
  if (hasThreadId) score += 3;

  // Penalize title banner rows that might contain "data" or "issues" but aren't headers
  const joined = cells.join(" ");
  if (joined.includes("remaining data quality issues")) score -= 10;
  if (joined.length > 200 && !hasEmail) score -= 5; // likely a text paragraph

  return score;
}

function findHeaderRowIndex(values) {
  // values is an array of rows (arrays)
  let bestIdx = -1;
  let bestScore = 0;

  for (let i = 0; i < values.length; i++) {
    const s = scoreHeaderRow(values[i]);
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  }

  // Require at least finding "Email" (score >= 10)
  if (bestScore < 10) return -1;
  return bestIdx; // 0-based within the sampled range
}

function detectColumns(headers) {
  const h = headers.map(x => String(x || "").trim());
  const lower = h.map(x => x.toLowerCase());

  // 1. Email (flexible)
  const emailIndex = lower.findIndex(x =>
    x === "email" || x === "e-mail" || x === "email address"
  );

  // 2. First Name (flexible, fallback to "Name")
  let firstNameIndex = lower.findIndex(x => x === "first name" || x === "firstname");
  if (firstNameIndex === -1) {
    firstNameIndex = lower.findIndex(x => x === "name");
  }

  // 3. Bounce Type (STRICT: "bounce type" or "bounce_type" ONLY. Do NOT match "bounce_detected_at")
  // The user explicitly said: "bounce_type" must ONLY match headers exactly: "Bounce type" or "bounce_type".
  const bounceTypeIndex = lower.findIndex(x => x === "bounce type" || x === "bounce_type");

  // Standard columns
  const sentAtIndex = lower.indexOf("sent_at");
  const followupSentAtIndex = lower.indexOf("followup_sent_at");
  const statusIndex = lower.indexOf("status");
  const campaignIndex = lower.indexOf("campaign_id");
  const draftIndex = lower.indexOf("draft_id");
  const messageIndex = lower.indexOf("message_id");
  const threadIndex = lower.indexOf("thread_id");
  const lastActionIndex = lower.indexOf("last_action_at");
  const errorIndex = lower.indexOf("error_reason");
  const bounceDetectedIdx = lower.indexOf("bounce_detected_at");
  const replyDetectedIdx = lower.indexOf("reply_detected_at");

  const detected = {};
  if (emailIndex !== -1) detected.email = { name: h[emailIndex], index: emailIndex };
  if (firstNameIndex !== -1) detected.first_name = { name: h[firstNameIndex], index: firstNameIndex };
  if (bounceTypeIndex !== -1) detected.bounce_type = { name: h[bounceTypeIndex], index: bounceTypeIndex };
  if (sentAtIndex !== -1) detected.sent_at = { name: h[sentAtIndex], index: sentAtIndex };
  if (followupSentAtIndex !== -1) detected.followup_sent_at = { name: h[followupSentAtIndex], index: followupSentAtIndex };

  if (statusIndex !== -1) detected.status = { name: h[statusIndex], index: statusIndex };
  if (campaignIndex !== -1) detected.campaign_id = { name: h[campaignIndex], index: campaignIndex };
  if (draftIndex !== -1) detected.draft_id = { name: h[draftIndex], index: draftIndex };
  if (messageIndex !== -1) detected.message_id = { name: h[messageIndex], index: messageIndex };
  if (threadIndex !== -1) detected.thread_id = { name: h[threadIndex], index: threadIndex };
  if (lastActionIndex !== -1) detected.last_action_at = { name: h[lastActionIndex], index: lastActionIndex };
  if (errorIndex !== -1) detected.error_reason = { name: h[errorIndex], index: errorIndex };
  if (bounceDetectedIdx !== -1) detected.bounce_detected_at = { name: h[bounceDetectedIdx], index: bounceDetectedIdx };
  if (replyDetectedIdx !== -1) detected.reply_detected_at = { name: h[replyDetectedIdx], index: replyDetectedIdx };

  return detected;
}

export async function inspectSheet({ spreadsheetId, tabName }) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");

  // Read first 50 rows (increased from 20) to find header even with extra title/blank rows
  const sampleRange = `'${safeTab}'!A1:ZZ50`;
  const sample = await sheets.spreadsheets.values.get({ spreadsheetId, range: sampleRange });
  const sampleValues = sample.data.values || [];

  const headerIdxInSample = findHeaderRowIndex(sampleValues);
  if (headerIdxInSample === -1) {
    throw new Error(
      `Could not auto-detect header row in first 50 rows. ` +
      `Make sure the header row contains at least 'Email' or 'E-mail'.`
    );
  }

  const headerRowNumber = headerIdxInSample + 1; // convert 0-based to sheet row number
  const headers = sampleValues[headerIdxInSample];

  const detected = detectColumns(headers);

  const requiredColumns = [
    "status",
    "campaign_id",
    "draft_id",
    "message_id",
    "thread_id",
    "last_action_at",
    "error_reason",
    "bounce_detected_at",
    "reply_detected_at",
    "sent_at",
    "followup_sent_at",
    "notes",
  ];

  const existingLower = headers.map(h => norm(h).toLowerCase());
  const missing = requiredColumns.filter(c => !existingLower.includes(c));

  return {
    headers,
    detected,
    missing,
    headerRowNumber, // The detected header row number (1-based)
  };
}