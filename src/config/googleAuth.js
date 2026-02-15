import fs from "fs";
import path from "path";
import readline from "readline";
import { google } from "googleapis";

const CREDENTIALS_PATH = path.join(process.cwd(), "credentials.json");
const TOKEN_PATH = path.join(process.cwd(), "token.json");

// Minimal scopes for our plan:
// - read Google Sheets
// - create Gmail drafts and send 
const SCOPES = [
  // Sheets: read + write (so we can update status/campaign columns)
  "https://www.googleapis.com/auth/spreadsheets",

  // Gmail: create drafts + send
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.send",

  // Gmail: read messages (to detect bounces + replies)
  "https://www.googleapis.com/auth/gmail.readonly",

  // Optional but useful later (labels). Keep it now so we don't re-auth again.
  "https://www.googleapis.com/auth/gmail.modify",
];

export async function getGoogleClient() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error("credentials.json not found in project folder.");
  }

  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));
  const { client_secret, client_id, redirect_uris } = credentials.installed;

  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0]
  );

  // Load saved token if exists
  if (fs.existsSync(TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));
    oAuth2Client.setCredentials(token);
    return oAuth2Client;
  }

  // No token yet → do interactive login
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });

  console.log("\n✅ Authorize this app by visiting this url:\n");
  console.log(authUrl);
  console.log("\nThen paste the code here:\n");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const code = await new Promise((resolve) =>
    rl.question("Authorization code: ", (answer) => resolve(answer.trim()))
  );
  rl.close();

  const { tokens } = await oAuth2Client.getToken(code);
  oAuth2Client.setCredentials(tokens);
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2), "utf8");

  console.log("\n✅ token.json saved. Google auth is ready.\n");
  return oAuth2Client;
}

