import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";
import { inspectSheet } from "../utils/sheetStructure.js";
import { OpenAI } from "openai";

// Helper to normalize strings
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

// Encode email body for Gmail API
function createVideoPitchFollowup(to, from, subject, bodyText, messageId, references) {
    const boundary = "foo_bar_baz";

    // Clean headers
    // The 'messageId' argument is the RFC ID of the previous message
    const rfcDetails = [
        `In-Reply-To: ${messageId}`,
        `References: ${references ? references + " " + messageId : messageId}`
    ].join("\r\n");

    const str = [
        `To: ${to}`,
        `From: ${from}`,
        `Subject: ${subject}`, // usually same subject or "Re: ..."
        rfcDetails,
        "MIME-Version: 1.0",
        `Content-Type: text/plain; charset="UTF-8"`,
        "",
        bodyText
    ].join("\r\n");

    return Buffer.from(str).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sendFollowups({ spreadsheetId, tabName, campaignId, maxFollowups = 5, templateBody }) {
    console.log(`\n🚀 Sending Follow-ups (Max: ${maxFollowups})...`);

    const auth = await getGoogleClient();
    const sheets = google.sheets({ version: "v4", auth });
    const gmail = google.gmail({ version: "v1", auth });

    // 1. Inspect
    const info = await inspectSheet({ spreadsheetId, tabName });
    const {
        status: statusCol,
        email: emailCol,
        message_id: msgIdCol,
        thread_id: threadIdCol,
        first_name: nameCol,
        last_action_at: lastActionCol,
        followup_sent_at: followupDateCol,
        error_reason: errorCol,
        campaign_id: campaignCol
    } = info.detected;

    if (!statusCol || !emailCol || !msgIdCol || !threadIdCol || !followupDateCol) {
        throw new Error("Missing required columns for follow-up (need status, email, message_id, thread_id, followup_sent_at).");
    }

    // 2. Read
    const headerRow = info.headerRowNumber;
    const dataStartRow = headerRow + 1;
    const lastCol = colToA1(info.headers.length - 1);
    const readRange = `'${tabName}'!A${dataStartRow}:${lastCol}5000`;

    const sheetRes = await sheets.spreadsheets.values.get({ spreadsheetId, range: readRange });
    const rows = sheetRes.data.values || [];

    // 3. Filter Eligible
    const eligible = [];
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const status = norm(row[statusCol.index]);
        const cid = campaignCol ? norm(row[campaignCol.index]) : null;

        if (campaignId && cid !== campaignId) continue;

        // Strict Eligibility State
        if (status === "NO_REPLY_PENDING") {
            const email = norm(row[emailCol.index]);
            const gMsgId = norm(row[msgIdCol.index]); // Gmail ID
            const gThreadId = norm(row[threadIdCol.index]); // Gmail Thread ID
            const name = nameCol ? norm(row[nameCol.index]) : "there";

            if (email && gMsgId && gThreadId) {
                eligible.push({
                    rowIndex: dataStartRow + i,
                    email,
                    gMsgId,
                    gThreadId,
                    name
                });
            }
        }
    }

    console.log(`   Found ${eligible.length} eligible for follow-up.`);

    // Limit
    const toProcess = eligible.slice(0, maxFollowups);
    let sentCount = 0;
    const updates = [];

    // 4. Send Loop
    for (const item of toProcess) {
        try {
            // A. Get Metadata for RFC Headers
            const meta = await gmail.users.messages.get({
                userId: "me",
                id: item.gMsgId,
                format: "metadata",
                metadataHeaders: ["Message-ID", "References", "Subject"]
            });

            const headers = meta.data.payload.headers || [];
            const rfcMessageId = headers.find(h => h.name === "Message-ID")?.value;
            const existingRefs = headers.find(h => h.name === "References")?.value || "";
            let subject = headers.find(h => h.name === "Subject")?.value || "Follow up";

            if (!rfcMessageId) {
                throw new Error("Could not find original RFC Message-ID");
            }

            // Ensure Re: in subject
            if (!subject.toLowerCase().startsWith("re:")) {
                subject = `Re: ${subject}`;
            }

            // Default template if not provided
            const body = templateBody
                ? templateBody.replace("{{name}}", item.name)
                : `Hi ${item.name},\n\nJust floating this to the top of your inbox.\n\nBest,\nAntigravity`;

            // B. Construct Raw
            const raw = createVideoPitchFollowup(
                item.email,
                "me", // authenticated user
                subject,
                body,
                rfcMessageId,
                existingRefs
            );

            // C. Send
            await gmail.users.messages.send({
                userId: "me",
                requestBody: {
                    raw,
                    threadId: item.gThreadId // Force thread grouping
                }
            });

            // Delay for rate limit (5-10s requirement)
            await new Promise(r => setTimeout(r, 5000));

            // D. Queue Update
            const now = new Date().toISOString();
            updates.push({
                range: `'${tabName}'!${statusCol.col}${item.rowIndex}`,
                values: [["FOLLOWUP_SENT"]]
            });
            updates.push({
                range: `'${tabName}'!${followupDateCol.col}${item.rowIndex}`,
                values: [[now]]
            });
            updates.push({
                range: `'${tabName}'!${lastActionCol.col}${item.rowIndex}`,
                values: [[now]]
            });

            sentCount++;
            // console.log(`      Sent follow-up to ${item.email}`);

        } catch (e) {
            console.error(`      Failed to follow-up ${item.email}: ${e.message}`);
            updates.push({
                range: `'${tabName}'!${errorCol.col.replace(/([0-9]+)/, "")}${item.rowIndex}`,
                values: [[`Followup Error: ${e.message}`]]
            });
        }
    }

    // 5. Batch Update
    if (updates.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
            spreadsheetId,
            requestBody: {
                valueInputOption: "USER_ENTERED",
                data: updates
            }
        });
    }

    console.log(`   Sent: ${sentCount} follow-ups.`);
    return { eligible: eligible.length, sent: sentCount };
}
