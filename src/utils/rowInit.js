import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "./sheetStructure.js";

function norm(s) {
  return String(s || "").trim();
}

function isValidEmail(email) {
  const e = norm(email).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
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

export async function initializeStatuses({ spreadsheetId, tabName, maxRows = 5000 }) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });

  const info = await inspectSheet({ spreadsheetId, tabName });

  const emailIdx = info.detected.email?.index;
  const bounceIdx = info.detected.bounce_type?.index; // might be undefined

  if (emailIdx == null) throw new Error("Email column not detected.");

  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const statusIdx = headersLower.indexOf("status");
  const lastActionIdx = headersLower.indexOf("last_action_at");
  const errorIdx = headersLower.indexOf("error_reason");

  if (statusIdx === -1) throw new Error("status column missing.");
  if (lastActionIdx === -1) throw new Error("last_action_at column missing.");
  if (errorIdx === -1) throw new Error("error_reason column missing.");

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;

  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${safeTab}'!A${dataStartRow}:${lastCol}${dataStartRow + maxRows - 1}`;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: readRange,
  });

  const rows = res.data.values || [];

  const statusUpdates = [];
  const lastActionUpdates = [];
  const errorUpdates = [];

  let updates = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const rowNumber = dataStartRow + i;

    const currentStatus = norm(r[statusIdx]);
    if (currentStatus) continue; // idempotent

    const email = norm(r[emailIdx]);
    const bounceType = bounceIdx != null ? norm(r[bounceIdx]).toLowerCase() : "";

    let status = "NEW";
    let errorReason = "";

    if (!email) {
      status = "INVALID_FORMAT";
      errorReason = "Missing email";
    } else if (!isValidEmail(email)) {
      status = "INVALID_FORMAT";
      errorReason = "Invalid email format";
    } else if (bounceIdx != null && bounceType === "hard") {
      status = "HARD_BOUNCE_NEEDS_ACTION";
      errorReason = "Sheet bounce_type=hard";
    }

    statusUpdates.push({
      range: `'${safeTab}'!${colToA1(statusIdx)}${rowNumber}`,
      values: [[status]],
    });

    lastActionUpdates.push({
      range: `'${safeTab}'!${colToA1(lastActionIdx)}${rowNumber}`,
      values: [[nowISO()]],
    });

    errorUpdates.push({
      range: `'${safeTab}'!${colToA1(errorIdx)}${rowNumber}`,
      values: [[errorReason]],
    });

    updates++;
  }

  async function batchUpdate(data) {
    if (!data.length) return;
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data,
      },
    });
  }

  await batchUpdate(statusUpdates);
  await batchUpdate(lastActionUpdates);
  await batchUpdate(errorUpdates);

  return { updates, headerRowNumber: headerRow, dataStartRow };
}