import "dotenv/config";
import { inspectSheet } from "../src/utils/sheetStructure.js";

async function run() {
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    const tabName = process.env.GOOGLE_SHEET_TAB;

    try {
        const info = await inspectSheet({ spreadsheetId, tabName });
        console.log("Headers:", info.headers);
        console.log("Detected Keys:", Object.keys(info.detected));

        const required = ["sent_at", "followup_sent_at"];
        const missing = required.filter(k => !info.detected[k]);

        if (missing.length > 0) {
            console.log("❌ Missing columns:", missing);
            console.log("Recommend adding them via logic.");
        } else {
            console.log("✅ All tracking columns present.");
        }

    } catch (e) {
        console.error(e);
    }
}
run();
