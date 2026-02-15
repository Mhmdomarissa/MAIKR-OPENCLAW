import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";

function norm(s) {
  return String(s || "").trim();
}

function findColIndex(headers, candidates) {
  const lower = headers.map((h) => norm(h).toLowerCase());
  for (const c of candidates) {
    const idx = lower.indexOf(c.toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

export async function loadRecipientsFromSheet({ spreadsheetId, tabName, limit = 5000 }) {
  const auth = await getGoogleClient();
  const sheets = google.sheets({ version: "v4", auth });

  // Read a big range; if you have more than 5000 rows, we can increase later.
  const safeTab = String(tabName || "").trim().replace(/'/g, "''");
const range = `'${safeTab}'!A:Z`;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
  });

  const values = res.data.values || [];
  if (values.length < 2) {
    return { headers: [], rows: [], recipients: [], stats: { total: 0 } };
  }

  const headers = values[0].map(norm);
  const rows = values.slice(1, limit + 1);

  // Column detection (based on your screenshot)
  const emailIdx = findColIndex(headers, ["email", "e-mail"]);
  const firstNameIdx = findColIndex(headers, ["first name", "firstname", "name"]);
  const bounceTypeIdx = findColIndex(headers, ["bounce type", "bouncetype"]);

  if (emailIdx === -1) {
    throw new Error(`Could not find 'Email' column. Found headers: ${headers.join(", ")}`);
  }

  const recipients = [];
  let invalidEmail = 0;
  let hardSkipped = 0;

  for (const r of rows) {
    const email = norm(r[emailIdx]);
    const firstName = firstNameIdx !== -1 ? norm(r[firstNameIdx]) : "";
    const bounceType = bounceTypeIdx !== -1 ? norm(r[bounceTypeIdx]).toLowerCase() : "";

    if (!email || !email.includes("@")) {
      invalidEmail++;
      continue;
    }

    // Skip hard bounces
    if (bounceType === "hard") {
      hardSkipped++;
      continue;
    }

    recipients.push({
      email,
      firstName: firstName || "there",
      bounceType: bounceType || "unknown",
    });
  }

  return {
    headers,
    rowsCount: rows.length,
    recipients,
    stats: {
      totalRowsRead: rows.length,
      validRecipients: recipients.length,
      invalidEmail,
      hardSkipped,
    },
  };
}
