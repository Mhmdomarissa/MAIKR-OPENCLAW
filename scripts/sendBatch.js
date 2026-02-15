import "dotenv/config";
import { sendDraftsForCampaign } from "../src/services/sendEngine.js";

async function run() {
    const campaign = process.argv[2];
    const count = parseInt(process.argv[3] || "5");

    if (!campaign) {
        console.error("Usage: node scripts/sendBatch.js CAMPAIGN_ID [COUNT]");
        process.exit(1);
    }

    console.log(`Sending ${count} emails for campaign: ${campaign}...`);
    console.log("⚠️  Make sure you are ready to send real emails!");

    try {
        const res = await sendDraftsForCampaign({
            spreadsheetId: process.env.GOOGLE_SHEET_ID,
            tabName: process.env.GOOGLE_SHEET_TAB,
            campaignId: campaign,
            maxSends: count
        });

        console.log(`🚀 Sent: ${res.sent}`);

        if (res.sent === 0) {
            console.log("ℹ️  No emails sent. Check if status is DRAFTED and campaign matches.");
        }
    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
