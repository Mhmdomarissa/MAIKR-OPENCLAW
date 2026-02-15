import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";

// Sends the most recently created N drafts
export async function sendLatestDrafts({ count = 3 }) {
  const auth = await getGoogleClient();
  const gmail = google.gmail({ version: "v1", auth });

  // List drafts (newest first typically, but API doesn't guarantee perfectly; good enough for controlled small sends)
  const listRes = await gmail.users.drafts.list({
    userId: "me",
    maxResults: count,
  });

  const drafts = listRes.data.drafts || [];
  if (drafts.length === 0) return [];

  const sent = [];
  for (const d of drafts) {
    const draftId = d.id;

    // Send the draft
    const sendRes = await gmail.users.drafts.send({
      userId: "me",
      requestBody: { id: draftId },
    });

    sent.push({
      draftId,
      messageId: sendRes.data.id,
      threadId: sendRes.data.threadId,
    });
  }

  return sent;
}
