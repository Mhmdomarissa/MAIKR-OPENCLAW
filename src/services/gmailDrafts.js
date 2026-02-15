import { google } from "googleapis";
import { getGoogleClient } from "../config/googleAuth.js";

function buildTemplate({ firstName, region = "UAE/KSA" }) {
  const subject = `Capturing more ${region} market share`;

  const body = `Hi ${firstName},

Right now, many companies in ${region} miss out on revenue because they cannot engage and qualify every potential customer at scale.

MAIKR Studio builds the production-grade AI infrastructure needed to bridge this gap. Instead of basic tools, we build systems that:

• Instantly qualify high-value leads from thousands of global inquiries.
• Bridge the language gap by engaging prospects in perfect Arabic or English.
• Automate the "Hand-off" so your top team only speaks to verified, ready-to-buy customers.

We help you reach a wider audience without the usual overhead of a massive expansion.

Do you have 10 minutes next week to discuss how we can scale your customer reach?

Best,
Omar
MAIKR Studio
`;

  return { subject, body };
}

// Gmail API expects raw RFC822 base64url
function toBase64Url(str) {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function buildRawEmail({ to, from, subject, body }) {
  // Simple plain text email
  const msg =
    `From: ${from}\r\n` +
    `To: ${to}\r\n` +
    `Subject: ${subject}\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: text/plain; charset="UTF-8"\r\n` +
    `Content-Transfer-Encoding: 7bit\r\n\r\n` +
    body;

  return toBase64Url(msg);
}

export async function createDrafts({ fromEmail, recipients, maxDrafts = 3 }) {
  const auth = await getGoogleClient();
  const gmail = google.gmail({ version: "v1", auth });

  const created = [];

  const batch = recipients.slice(0, maxDrafts);
  for (const r of batch) {
    const { subject, body } = buildTemplate({
      firstName: r.firstName || "there",
      region: "UAE/KSA",
    });

    const raw = buildRawEmail({
      to: r.email,
      from: fromEmail,
      subject,
      body,
    });

    const draftRes = await gmail.users.drafts.create({
      userId: "me",
      requestBody: {
        message: { raw },
      },
    });

    created.push({
      email: r.email,
      draftId: draftRes.data.id,
      subject,
    });
  }

  return created;
}
