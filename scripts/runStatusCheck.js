import "dotenv/config";
import { checkBouncesThreadBased } from "../src/services/bounceEngine.js";
import { checkRepliesThreadBased } from "../src/services/replyEngine.js";
import { runStatusEvaluation } from "../src/services/statusEngine.js";
import { inspectSheet } from "../src/utils/sheetStructure.js";

async function run() {
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    const tabName = process.env.GOOGLE_SHEET_TAB;
    const campaignId = process.argv[2]; // optional

    console.log("🔍 Running Status Check...");

    try {
        // 1. Diagnostics
        const info = await inspectSheet({ spreadsheetId, tabName });
        console.log(`\nSheet Info: Row ${info.headerRowNumber}, ${info.headers.length} columns.`);
        console.log(`Detected: ${Object.keys(info.detected).join(", ")}`);

        // 2. Bounces
        const bounces = await checkBouncesThreadBased({ spreadsheetId, tabName, campaignId });

        // 3. Replies
        const replies = await checkRepliesThreadBased({ spreadsheetId, tabName, campaignId });

        // 4. Status Evaluation
        const status = await runStatusEvaluation({ spreadsheetId, tabName, campaignId, waitDays: 3 });

        console.log("\n✅ Cycle Complete.");
        console.log({ bounces, replies, status });

    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
