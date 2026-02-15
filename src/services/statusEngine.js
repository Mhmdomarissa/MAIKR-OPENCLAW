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

export async function runStatusEvaluation({ spreadsheetId, tabName, campaignId, waitDays = 3 }) {
    console.log(`\n⏳ Running Status Evaluation (Wait: ${waitDays} days)...`);

    const auth = await getGoogleClient();
    const sheets = google.sheets({ version: "v4", auth });

    // 1. Inspect
    const info = await inspectSheet({ spreadsheetId, tabName });
    const {
        status: statusCol,
        sent_at: sentAtCol,
        last_action_at: lastActionCol,
        bounce_detected_at: bounceCol,
        reply_detected_at: replyCol,
        campaign_id: campaignCol
    } = info.detected;

    if (!statusCol || !sentAtCol || !lastActionCol) {
        throw new Error("Missing required columns: status, sent_at, last_action_at");
    }

    // 2. Read
    const headerRow = info.headerRowNumber;
    const dataStartRow = headerRow + 1;
    const lastCol = colToA1(info.headers.length - 1);
    const readRange = `'${tabName}'!A${dataStartRow}:${lastCol}5000`;

    const sheetRes = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
    const rows = sheetRes.data.values || [];

    // 3. Evaluate
    const now = new Date();
    const updates = [];
    let evaluated = 0;
    let updated = 0;

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const status = norm(row[statusCol.index]);
        const cid = campaignCol ? norm(row[campaignCol.index]) : null;

        if (campaignId && cid !== campaignId) continue;

        // Only look at SENT
        if (status !== "SENT") continue;

        const sentAtStr = norm(row[sentAtCol.index]);
        const bounceStr = bounceCol ? norm(row[bounceCol.index]) : "";
        const replyStr = replyCol ? norm(row[replyCol.index]) : "";

        // Skip if already bounced or replied (should have changed status, but safety check)
        if (bounceStr || replyStr) continue;

        if (!sentAtStr) continue;

        const sentDate = new Date(sentAtStr);
        if (isNaN(sentDate.getTime())) continue;

        evaluated++;

        // Diff in days
        const diffMs = now - sentDate;
        const diffDays = diffMs / (1000 * 60 * 60 * 24);

        if (diffDays >= waitDays) {
            const rowIndex = dataStartRow + i;
            const timeNow = now.toISOString();

            updates.push({
                range: `'${tabName}'!${statusCol.col}${rowIndex}`,
                values: [["NO_REPLY_PENDING"]]
            });
            updates.push({
                range: `'${tabName}'!${lastActionCol.col}${rowIndex}`,
                values: [[timeNow]]
            });

            updated++;
        }
    }

    // 4. Update
    if (updates.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
                valueInputOption: "USER_ENTERED",
                data: updates
            }
        });
    }

    console.log(`   Evaluated: ${evaluated} SENT rows.`);
    console.log(`   Updated: ${updated} rows to NO_REPLY_PENDING.`);

    return { evaluated, updated };
}
