# Cold Outreach Agent with Post-Send Intelligence

A powerful Telegram-controlled email outreach system with automated bounce detection, reply tracking, and intelligent follow-up campaigns.

## Features

- 🤖 **Telegram Bot Control**: Manage campaigns via Telegram commands
- 📧 **Gmail Integration**: Draft and send emails via Gmail API
- 📊 **Google Sheets Database**: Track leads, statuses, and campaign metrics
- 🔍 **Bounce Detection**: Automatic hard/soft bounce classification
- 📬 **Reply Monitoring**: Thread-based reply detection with timestamp validation
- 🔄 **Smart Follow-ups**: Automated follow-up sequences with proper email threading
- 📈 **Status Intelligence**: Auto-transition leads based on engagement

## State Machine

```
NEW → DRAFTED → SENT
SENT → REPLIED (prospect responded)
SENT → BOUNCED_HARD (permanent failure)
SENT → BOUNCED_SOFT (temporary failure)
SENT → NO_REPLY_PENDING (after 3 days, no response)
NO_REPLY_PENDING → FOLLOWUP_SENT
FOLLOWUP_SENT → REPLIED or BOUNCED_*
```

## Setup

### 1. Prerequisites

- Node.js 18+
- Gmail account with API access
- Telegram account
- Google Sheet for lead tracking

### 2. Google Cloud Setup

1. Create a project in [Google Cloud Console](https://console.cloud.google.com)
2. Enable Gmail API and Google Sheets API
3. Create OAuth 2.0 credentials (Desktop app)
4. Download credentials as `credentials.json` in project root
5. Run authentication: `node src/config/googleAuth.js`

### 3. Telegram Bot Setup

1. Message [@BotFather](https://t.me/botfather) on Telegram
2. Create a new bot with `/newbot`
3. Copy the bot token

### 4. Environment Variables

Copy `.env.example` to `.env` and fill in:

```bash
TELEGRAM_BOT_TOKEN=your_bot_token
OPENAI_API_KEY=your_openai_key
GOOGLE_SHEET_ID=your_sheet_id
GOOGLE_SHEET_TAB=Sheet1
```

### 5. Install Dependencies

```bash
npm install
```

### 6. Start the Bot

```bash
npm start
```

## Usage

### Telegram Commands

| Command | Description |
|---------|-------------|
| `/campaign NAME` | Select campaign and assign to new rows |
| `/stats` | View campaign funnel metrics |
| `/draft N` | Draft N emails |
| `/send N` | Send N drafted emails (requires CONFIRM_SEND) |
| `/check_status` | Update bounces, replies, and transitions |
| `/followup N` | Send N follow-ups (requires CONFIRM_SEND) |

### CLI Scripts

```bash
# Check status (bounces, replies, transitions)
node scripts/runStatusCheck.js CAMPAIGN_ID

# Send follow-ups
node scripts/sendFollowups.js CAMPAIGN_ID COUNT --confirm

# Draft batch
node scripts/draftBatch.js CAMPAIGN_ID COUNT

# Send batch
node scripts/sendBatch.js CAMPAIGN_ID COUNT

# Reset stuck drafts
node scripts/resetDrafted.js CAMPAIGN_ID
```

## Daily Workflow

1. **Day 1**: Send initial emails
   ```
   /campaign MY_CAMPAIGN
   /draft 100
   /send 100
   ```

2. **Day 4**: Check status and send first follow-up
   ```
   /check_status
   /stats
   /followup 50
   ```

3. **Day 7**: Second follow-up
   ```
   /check_status
   /followup 30
   ```

## Google Sheet Structure

Required columns:
- `email`, `first_name`, `company`, `linkedin`, `website`, `role`
- `status`, `campaign_id`, `draft_id`, `message_id`, `thread_id`
- `sent_at`, `followup_sent_at`, `last_action_at`
- `bounce_detected_at`, `reply_detected_at`, `error_reason`
- `notes`

The system auto-detects headers and adds missing columns.

## Architecture

```
src/
├── config/
│   └── googleAuth.js       # Google OAuth setup
├── services/
│   ├── bounceEngine.js     # Bounce detection & classification
│   ├── replyEngine.js      # Reply detection with timestamps
│   ├── statusEngine.js     # Status transitions
│   ├── followupEngine.js   # Threaded follow-ups
│   ├── draftEngine.js      # Email drafting
│   ├── sendEngine.js       # Email sending
│   └── campaign.js         # Campaign management
├── utils/
│   ├── sheetStructure.js   # Dynamic header detection
│   └── applyColumns.js     # Auto-add missing columns
└── index.js                # Telegram bot entry point
```

## Safety Features

- ✅ Explicit confirmation required for sending
- ✅ No auto-deletion of emails
- ✅ Strict thread ID matching
- ✅ Timestamp validation for replies
- ✅ Rate limiting (5s delay between follow-ups)
- ✅ Bounce classification (no guessing)

## License

ISC

## Author

Built with ❤️ for cold outreach automation
