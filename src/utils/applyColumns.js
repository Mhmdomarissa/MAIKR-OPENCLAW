import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "./sheetStructure.js";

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

export async function applyMissingColumns({ spreadsheetId, tabName }) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });

  const info = await inspectSheet({ spreadsheetId, tabName });

  if (!info.missing.length) {
    return { applied: false, message: "No missing columns. Nothing to add.", info };
  }

  const startIndex = info.headers.length; // append after existing columns
  const startCol = colToA1(startIndex);
  const endCol = colToA1(startIndex + info.missing.length - 1);

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
  const headerRow = info.headerRowNumber;

  const range = `'${safeTab}'!${startCol}${headerRow}:${endCol}${headerRow}`;

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: "RAW",
    requestBody: { values: [info.missing] },
  });

  return {
    applied: true,
    message: `Added ${info.missing.length} columns at ${startCol}:${endCol} (row ${headerRow}).`,
    added: info.missing,
    range,
    headerRowNumber: headerRow,
  };
}