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

function buildTemplate({ firstName, region = "UAE/KSA" }) {
  const subject = `[MAIKR Outreach] Capturing more ${region} market share`;

  const body = `Hi ${firstName || "there"},

Right now, many companies in ${region} miss out on revenue because they cannot engage and qualify every potential customer at scale.

MAIKR Studio builds the production-grade AI infrastructure needed to bridge this gap. Instead of basic tools, we build systems that:

• Instantly qualify high-value leads from thousands of global inquiries.
• Bridge the language gap by engaging prospects in perfect Arabic or English.
• Automate the "Hand-off" so your top team only speaks to verified, ready-to-buy customers.

We help you reach a wider audience without the usual overhead of a massive expansion.

Do you have 10 minutes next week to discuss how we can scale your customer reach?

Best,
Omar
MAIKR Studio
`;

  return { subject, body };
}

function toBase64Url(str) {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function buildRawEmail({ to, from, subject, body }) {
  const msg =
    `From: ${from}\r\n` +
    `To: ${to}\r\n` +
    `Subject: ${subject}\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: text/plain; charset="UTF-8"\r\n\r\n` +
    body;

  return toBase64Url(msg);
}

export async function draftForCampaign({
  spreadsheetId,
  tabName,
  campaignId,
  maxDrafts = 5,
  fromEmail = "omar@maikr.ai",
  maxRows = 5000,
}) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });
  const gmail = google.gmail({ version: "v1", auth });

  const info = await inspectSheet({ spreadsheetId, tabName });
  const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

  const emailIdx = info.detected.email?.index;
  const firstNameIdx = info.detected.first_name?.index;

  const statusIdx = headersLower.indexOf("status");
  const campaignIdx = headersLower.indexOf("campaign_id");
  const draftIdIdx = headersLower.indexOf("draft_id");
  const lastActionIdx = headersLower.indexOf("last_action_at");

  if (emailIdx == null) throw new Error("Email column not detected.");
  if (statusIdx === -1) throw new Error("status column missing.");
  if (campaignIdx === -1) throw new Error("campaign_id column missing.");
  if (draftIdIdx === -1) throw new Error("draft_id column missing.");
  if (lastActionIdx === -1) throw new Error("last_action_at column missing.");

  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
  const headerRow = info.headerRowNumber;
  const dataStartRow = headerRow + 1;

  const lastCol = colToA1(info.headers.length - 1);
  const readRange = `'${safeTab}'!A${dataStartRow}:${lastCol}${dataStartRow + maxRows - 1}`;

  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
  const rows = res.data.values || [];

  let drafted = 0;

  const statusUpdates = [];
  const draftIdUpdates = [];
  const lastActionUpdates = [];

  for (let i = 0; i < rows.length && drafted < maxDrafts; i++) {
    const r = rows[i] || [];
    const rowNumber = dataStartRow + i;

    const email = norm(r[emailIdx]);
    const firstName = firstNameIdx != null ? norm(r[firstNameIdx]) : "";

    const status = norm(r[statusIdx]);
    const campaign = norm(r[campaignIdx]);

    if (status === "NEW" && campaign === campaignId) {
      const { subject, body } = buildTemplate({ firstName });

      const raw = buildRawEmail({
        to: email,
        from: fromEmail,
        subject,
        body,
      });

      const draftRes = await gmail.users.drafts.create({
        userId: "me",
        requestBody: { message: { raw } },
      });

      const draftId = draftRes.data.id;

      statusUpdates.push({
        range: `'${safeTab}'!${colToA1(statusIdx)}${rowNumber}`,
        values: [["DRAFTED"]],
      });

      draftIdUpdates.push({
        range: `'${safeTab}'!${colToA1(draftIdIdx)}${rowNumber}`,
        values: [[draftId]],
      });

      lastActionUpdates.push({
        range: `'${safeTab}'!${colToA1(lastActionIdx)}${rowNumber}`,
        values: [[nowISO()]],
      });

      drafted++;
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
  await batchUpdate(draftIdUpdates);
  await batchUpdate(lastActionUpdates);

  return { drafted, headerRowNumber: headerRow, dataStartRow };
}