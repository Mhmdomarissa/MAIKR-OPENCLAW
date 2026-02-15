import "dotenv/config";
import { google } from "googleapis";
import { getGoogleClient } from "../src/config/googleAuth.js";
import { inspectSheet } from "../src/utils/sheetStructure.js";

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

async function resetDraftedRows() {
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    const tabName = process.env.GOOGLE_SHEET_TAB;
    const campaignId = process.argv[2];

    if (!campaignId) {
        console.error("Usage: node scripts/resetDrafted.js CAMPAIGN_ID");
        process.exit(1);
    }

    console.log(`🔄 Resetting DRAFTED rows for campaign: ${campaignId}...`);

    const auth = await getGoogleClient();
    const sheets = google.sheets({ version: "v4", auth });

    const info = await inspectSheet({ spreadsheetId, tabName });
    const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());

    const statusIdx = headersLower.indexOf("status");
    const campaignIdx = headersLower.indexOf("campaign_id");
    const draftIdIdx = headersLower.indexOf("draft_id");

    if (statusIdx === -1 || campaignIdx === -1 || draftIdIdx === -1) {
        throw new Error("Missing required columns");
    }

    const headerRow = info.headerRowNumber;
    const dataStartRow = headerRow + 1;
    const lastCol = colToA1(info.headers.length - 1);
    const readRange = `'${tabName}'!A${dataStartRow}:${lastCol}5000`;

    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
    const rows = res.data.values || [];

    const updates = [];
    let resetCount = 0;

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const status = (row[statusIdx] || "").trim();
        const cid = (row[campaignIdx] || "").trim();

        if (status === "DRAFTED" && cid === campaignId) {
            const rowNumber = dataStartRow + i;

            // Clear draft_id
            updates.push({
                range: `'${tabName}'!${colToA1(draftIdIdx)}${rowNumber}`,
                values: [[""]]
            });

            // Set status to NEW
            updates.push({
                range: `'${tabName}'!${colToA1(statusIdx)}${rowNumber}`,
                values: [["NEW"]]
            });

            resetCount++;
        }
    }

    if (updates.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
                valueInputOption: "RAW",
                data: updates
            }
        });
    }

    console.log(`✅ Reset ${resetCount} rows from DRAFTED to NEW`);
    console.log(`\nNext steps:`);
    console.log(`1. Run: /draft ${resetCount}`);
    console.log(`2. Run: /send ${resetCount} (in batches of 20-30)`);
}

resetDraftedRows().catch(e => {
    console.error("❌ Failed:", e.message);
    process.exit(1);
});
