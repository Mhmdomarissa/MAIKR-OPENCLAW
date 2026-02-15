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

export async function assignCampaignToNewRows({ spreadsheetId, tabName, campaignId, maxRows = 5000 }) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });

  const info = await inspectSheet({ spreadsheetId, tabName });
  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const statusIdx = headersLower.indexOf("status");
  const campaignIdx = headersLower.indexOf("campaign_id");
  const lastActionIdx = headersLower.indexOf("last_action_at");

  if (statusIdx === -1) throw new Error("status column missing.");
  if (campaignIdx === -1) throw new Error("campaign_id column missing.");
  if (lastActionIdx === -1) throw new Error("last_action_at column missing.");

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;

  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${safeTab}'!A${dataStartRow}:${lastCol}${dataStartRow + maxRows - 1}`;

  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
  const rows = res.data.values || [];

  const campaignUpdates = [];
  const lastActionUpdates = [];

  let tagged = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const rowNumber = dataStartRow + i;

    const status = norm(r[statusIdx]);
    const existingCampaign = norm(r[campaignIdx]);

    if (status === "NEW" && !existingCampaign) {
      campaignUpdates.push({
        range: `'${safeTab}'!${colToA1(campaignIdx)}${rowNumber}`,
        values: [[campaignId]],
      });

      lastActionUpdates.push({
        range: `'${safeTab}'!${colToA1(lastActionIdx)}${rowNumber}`,
        values: [[nowISO()]],
      });

      tagged++;
    }
  }

  async function batchUpdate(data) {
    if (!data.length) return;
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "RAW", data },
    });
  }

  await batchUpdate(campaignUpdates);
  await batchUpdate(lastActionUpdates);

  return { tagged, headerRowNumber: headerRow, dataStartRow };
}