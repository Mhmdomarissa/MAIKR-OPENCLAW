import "dotenv/config";
import { applyMissingColumns } from "../src/utils/applyColumns.js";

async function run() {
    const spreadsheetId = process.env.GOOGLE_SHEET_ID;
    const tabName = process.env.GOOGLE_SHEET_TAB;

    console.log("🛠 Applying missing columns...");

    try {
        const res = await applyMissingColumns({ spreadsheetId, tabName });
        console.log(res.message);
        if (res.added) {
            console.log("Added:", res.added);
        }
    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
