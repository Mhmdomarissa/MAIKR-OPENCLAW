import "dotenv/config";
import { draftForCampaign } from "../src/services/draftEngine.js";

async function run() {
    const campaign = process.argv[2];
    if (!campaign) {
        console.error("Usage: node scripts/draftOne.js CAMPAIGN_ID");
        process.exit(1);
    }

    console.log(`Drafting 1 email for campaign: ${campaign}...`);

    try {
        const res = await draftForCampaign({
            spreadsheetId: process.env.GOOGLE_SHEET_ID,
            tabName: process.env.GOOGLE_SHEET_TAB,
            campaignId: campaign,
            maxDrafts: 1
        });

        console.log(`✅ Drafted: ${res.drafted}`);
        console.log(`   Header Row: ${res.headerRowNumber}`);
    } catch (e) {
        console.error("❌ Failed:", e.message);
    }
}

run();
