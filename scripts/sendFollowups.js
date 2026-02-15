import "dotenv/config";
import { sendFollowups } from "../src/services/followupEngine.js";

async function run() {
    const campaign = process.argv[2];
    const count = parseInt(process.argv[3] || "0");
    const confirm = process.argv[4];

    if (!campaign || !count) {
        console.error("Usage: node scripts/sendFollowups.js CAMPAIGN_ID COUNT --confirm");
        process.exit(1);
    }

    if (confirm !== "--confirm") {
        console.error("❌ You must pass --confirm to actually send.");
        process.exit(1);
    }

    console.log(`Attempting to send ${count} follow-ups for ${campaign}...`);

    try {
        const res = await sendFollowups({
            spreadsheetId: process.env.GOOGLE_SHEET_ID,
            tabName: process.env.GOOGLE_SHEET_TAB,
            campaignId: campaign,
            maxFollowups: count
        });
        console.log(`✅ Result:`, res);
    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
