import "dotenv/config";
import { inspectSheet } from "../src/utils/sheetStructure.js";
import { assignCampaignToNewRows } from "../src/services/campaign.js";

async function run() {
    console.log("🔍 Running Self Test...");

    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    const tabName = process.env.GOOGLE_SHEET_TAB;

    if (!spreadsheetId || !tabName) {
        console.error("❌ Missing GOOGLE_SHEET_ID or GOOGLE_SHEET_TAB in .env");
        process.exit(1);
    }

    try {
        const auth = await import("../src/config/googleAuth.js").then(m => m.getGoogleClient());
        const { google } = await import("googleapis");
        const sheets = google.sheets({ version: "v4", auth });

        // Get spreadsheet title
        const meta = await sheets.spreadsheets.get({ spreadsheetId });
        console.log(`\n📄 Spreadsheet Title: "${meta.data.properties.title}"`);
        console.log(`📑 Tab Name: "${tabName}"`);

        const info = await inspectSheet({ spreadsheetId, tabName });
        console.log("\n✅ Header Detected!");
        console.log(`   Header Row Index: ${info.headerRowNumber}`);
        console.log(`   Columns Found: ${info.headers.length}`);
        console.log("   Detected Keys:", Object.keys(info.detected).join(", "));

        if (info.missing.length > 0) {
            console.warn("⚠️  Missing Columns:", info.missing.join(", "));
        } else {
            console.log("✅ All required columns matched.");
        }

        // Status counts
        console.log("\n📊 Status Counts:");
        const safeTab = String(tabName || "").trim().replace(/'/g, "''");
        const dataStartRow = info.headerRowNumber + 1;

        const headersLower = info.headers.map(h => String(h || "").trim().toLowerCase());
        const statusIdx = headersLower.indexOf("status");

        if (statusIdx !== -1) {
            const res = await sheets.spreadsheets.values.get({
                spreadsheetId,
                range: `'${safeTab}'!A${dataStartRow}:ZZ5000`
            });
            const rows = res.data.values || [];
            const stats = {};
            for (const r of rows) {
                const s = (r[statusIdx] || "EMPTY").trim();
                stats[s] = (stats[s] || 0) + 1;
            }
            console.table(stats);
        } else {
            console.warn("   Skipping stats: 'status' column not found.");
        }

        console.log("\n(Use separate script or manual command to draft test emails)");

    } catch (e) {
        console.error("\n❌ Test Failed:", e.message);
        if (e.response) {
            console.error("   API Error:", e.response.data);
        }
    }
}

run();
