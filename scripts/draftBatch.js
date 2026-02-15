import "dotenv/config";
import { draftForCampaign } from "../src/services/draftEngine.js";

async function run() {
    const campaign = process.argv[2];
    const count = parseInt(process.argv[3] || "20");

    if (!campaign) {
        console.error("Usage: node scripts/draftBatch.js CAMPAIGN_ID [COUNT]");
        process.exit(1);
    }

    console.log(`Drafting ${count} emails for campaign: ${campaign}...`);

    try {
        const res = await draftForCampaign({
            spreadsheetId: process.env.GOOGLE_SHEET_ID,
            tabName: process.env.GOOGLE_SHEET_TAB,
            campaignId: campaign,
            maxDrafts: count
        });

        console.log(`✅ Drafted: ${res.drafted}`);
        console.log(`   Header Row: ${res.headerRowNumber}`);

        if (res.drafted === 0) {
            console.log("⚠️ No emails drafted. Check if status is NEW and campaign matches.");
        }
    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
