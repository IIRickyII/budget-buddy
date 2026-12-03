# Budget Buddy

Budget Buddy is a monthly budget planner with Claude built in. It plans your month (every unit of income gets a job), tracks what you spend against the plan, and remembers what you tell it. It runs in two ways:

- **Online, free, on GitHub Pages:** https://iirickyii.github.io/budget-buddy/ . Each person signs in to their own account. The app runs inside the browser, and your budget and your Anthropic API key are encrypted on your device before they are saved to your account, so they sync between your devices but nobody else can read them, including whoever runs the site. Buddy calls Claude straight from the page with your own key.
- **On your computer:** `npm start`. Your budget is one SQLite file in the project's `data/` folder, and Claude Desktop and Claude Code can use it through Budget Buddy's MCP server (no API key needed there).

## Use it online

Open https://iirickyii.github.io/budget-buddy/ and create an account with your email and a password of at least 12 characters. Then:

- **Save your recovery code.** Right after sign-up you get a 25-character recovery code. Your budget is encrypted with a key that only your password or this code can open. If you forget your password, "Forgot your password?" emails a reset link, and after the reset the app asks for the recovery code. Without it the old budget can't be opened and the only way on is to start over with an empty one. Account → "Get a new recovery code" replaces it (the old one stops working).
- **Your budget follows you.** Sign in on another device with the same email and password and your budget is there. Changes save to your account a moment after you make them (the sidebar says "Saved to your account"), and other devices pick them up when you return to them and every two minutes while they are open. Offline changes stay on the device and upload when you are back online.
- **If two devices change the budget at once,** the second one to save asks which version to keep: its own, or the other device's. The version you don't keep is replaced.
- **Claude:** paste your Anthropic API key in Settings. It is encrypted with your budget's key and saved to your account, so it works on every device you sign in on. It is sent only to Anthropic.
- **One tab at a time:** a second tab waits until the first is closed, so two tabs never overwrite each other.
- **Account page:** change your name, password and recovery code, sign out (this removes your budget and key from the device; your account keeps them) or delete your account and everything in it.
- **Backups still work:** Settings → "Back up" saves the whole budget as one `.db` file, which also opens in the copy on your computer as `data/budget.db`. "Restore from a backup" replaces the budget in your account with the file.
- **Used the site before accounts?** When you create your account in the same browser, it offers to bring that budget in. Paste your API key again in Settings: the old copy, which was stored unencrypted, is deleted.

Every push to `main` redeploys the site through GitHub Actions (`.github/workflows/pages.yml`): it type-checks, runs the tests (including the account code against the Firebase emulators), builds the browser version and publishes it.

## Set up accounts for your own copy of the site

The online version keeps accounts in a Firebase project (the free Spark plan is enough). To run your own copy:

1. In the [Firebase console](https://console.firebase.google.com/), create a project. Google Analytics is not needed.
2. **Authentication → Sign-in method:** enable **Email/Password**. Under **Settings**, keep **Email enumeration protection** on, and set a password policy with a minimum length of 12 if your console offers one. Under **Authorized domains**, add your Pages domain (for example `iirickyii.github.io`).
3. **Firestore Database:** create a database in **production mode**.
4. **Project settings → Your apps:** add a **Web** app and copy its `apiKey`, `authDomain`, `projectId` and `appId`.
5. In the GitHub repository, **Settings → Secrets and variables → Actions → Variables**, add `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID` and `FIREBASE_APP_ID` with those values. They identify the project and are public by design (they end up in the page); what protects the data is the next step.
6. Publish the security rules from this folder (replace the project id):

   ```bash
   npx firebase login
   ```

   ```bash
   npx firebase deploy --only firestore:rules --project your-project-id
   ```

7. Re-run the "Deploy to GitHub Pages" workflow (or push to `main`).

Recommended: in the Google Cloud console (**APIs & Services → Credentials**), restrict the browser API key to your site's address under **Website restrictions**. [SECURITY.md](SECURITY.md) explains what the setup protects and what it doesn't.

## Run it on your computer

### Requirements

- Node.js 22.18 or newer (`"engines": { "node": ">=22.18" }` in `package.json`). The server runs TypeScript directly and uses the built-in `node:sqlite` module.
- npm, to install dependencies.

### Quick start

Install the dependencies once, from the project folder:

```bash
npm install
```

Build the web app and start the server. It listens on http://localhost:4477:

```bash
npm start
```

For development with hot reload (API and web app on one port):

```bash
npm run dev
```

To use another port, set `PORT` before the command:

```bash
PORT=4478 npm start
```

The server only listens on 127.0.0.1.

## What it does

- **Set up.** Four steps on first run: currency and number format with your income sources; recurring bills (quick-add buttons for rent, electricity, internet, phone, insurance, streaming and loan EMIs); savings goals with an optional target month; then a first plan to review and accept.
- **This month.** Income, planned, spent, money left per day for flexible spending, and unassigned income at the top. Below: every category's spending against its plan, grouped as needs, wants, savings and debt with each group's share of income against the 50/30/20 guide, a marker for how far through the month you are, plus insights (overspending, categories spending too fast, goals behind schedule), bills due in the next 7 days, goal progress and a quick "Add a transaction" form.
- **Plan.** Edit any category's amount directly. "Draft with the planner" and "Plan with Claude" (with an optional note) show a draft next to your current plan, with a reason for each amount, before anything is saved. "Copy last month" reuses last month's amounts. A 50/30/20 bar shows the split, and "Income for this month" overrides expected income for one month.
- **Transactions.** Filter by month, category, type or text; change a category inline; edit or delete; add by hand or "Import CSV" (see below).
- **Income, bills and goals.** Add, change or delete income sources, bills and goals, and rename, regroup or archive categories (archiving keeps their history).
- **Settings.** Currency and locale; your Anthropic API key; "Add to Claude Desktop" and the Claude Code command; "Export data" (JSON) and "Erase all data".
- **Memory.** Tell Buddy lasting things ("I get paid on the 1st", "keep dining out under 5,000") and it saves them; every later chat starts with them. Settings → "What Buddy remembers" lists them, and you can add or forget any.
- **Ask Buddy.** The chat drawer, on every page. Ask how the month is going, tell it what you spent, or ask it to plan next month. Each tool it uses shows as a line in the chat ("Added 450.00 at Big Bazaar to Groceries"), and the page behind it updates.

## How the built-in planner works

From the header of `src/server/planner.ts`. The planner works in cents and is zero-based, so every unit of income is assigned.

1. Bills are fixed and never trimmed.
2. Savings goals get what keeps them on schedule.
3. Flexible categories get the user's recent average spending over the previous three months, or a starter share of the 50/30/20 guide when there is no history yet.
4. If the total is more than income, the planner trims wants first, then up to half of flexible needs, then extra debt payments, then goals. Any leftover goes to savings.

A goal with no deadline is spread over 12 months.

## Claude integration

### The in-app assistant (Buddy)

Buddy uses three models, set in `MODELS` in `src/shared/models.ts`:

- **Chat**: `claude-sonnet-5-5` runs the conversation and calls the budget tools. It can consult `claude-opus-5-5` as an advisor on trade-offs.
- **Plans**: `claude-opus-5-5` drafts monthly plans.
- **Quick jobs**: `claude-haiku-5-5` categorises imported transactions and runs web research for `research_web`, which the chat can use for current facts such as rates and fees.

To connect Buddy, use one of these:

- Paste an Anthropic API key in Settings. On your computer the key is saved to `data/secrets.json`, a file that only your user account can read, and it is never sent back to the browser. Online it is encrypted and saved to your account (see [Use it online](#use-it-online)). Either way the key is checked with Anthropic before it is saved.
- Or set `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) in the environment before you start the server. An environment variable takes precedence over the saved key.

### Claude Desktop

In Settings, "Add to Claude Desktop" writes Budget Buddy into `claude_desktop_config.json` in Claude Desktop's config folder. If that file already exists it is first copied to `claude_desktop_config.json.budget-buddy.bak`, and other servers and settings in it are kept. The install is refused if Claude Desktop's folder is missing or the file isn't valid JSON. Restart Claude Desktop afterwards. To edit the file yourself, copy the JSON snippet shown under the button.

Claude Desktop then works on the same database as the app, with no API key: ask it "how am I doing this month?" or "plan January for me". An open Budget Buddy page picks up changes Claude makes within a few seconds.

### Claude Code

Opening the project folder in Claude Code offers the project server from `.mcp.json`. To add the server for all projects instead, run the `claude mcp add` command shown in Settings. It sets `BUDGET_BUDDY_DB` to the database file and starts `src/mcp/server.ts` with Node.

### MCP tools

The MCP server exposes these tools, defined in `src/server/tools.ts`:

| Tool | What it does |
| --- | --- |
| `get_budget_overview` | Income, planned and spent for the month |
| `get_insights` | Warnings and findings for a month |
| `get_setup` | Income, bills, goals and categories |
| `list_transactions` | Transactions filtered by month, category or text |
| `add_transaction` | Record spending or income |
| `update_transaction` | Change fields of one transaction |
| `delete_transaction` | Delete one transaction by id |
| `plan_month` | Draft a zero-based plan; optionally save it |
| `set_budgets` | Set planned amounts for categories in a month |
| `set_month_income` | Override one month's expected income |
| `save_income` | Add or change an income source |
| `save_bill` | Add or change a recurring bill |
| `save_goal` | Add or change a savings goal |
| `save_category` | Add, rename, regroup or archive a category |
| `delete_setup_item` | Delete an income source, bill or goal |
| `list_memories` | What Buddy has been asked to remember |
| `remember` | Save a lasting fact or preference |
| `forget` | Delete a saved memory |

Buddy, the in-app chat, gets every tool except `delete_transaction` and `delete_setup_item`. Nobody approves each of Buddy's tool calls, and text it reads (web results, imported payees and notes) could ask it to delete things, so deleting records stays a button in the app. Claude Desktop and Claude Code get all the tools, and they ask your permission before running a tool unless you have allowed it already.

The MCP server also has two prompts:

- `plan_my_month`: draft a monthly budget, explain it, and save it once you agree.
- `monthly_review`: review a month against its plan and suggest three changes.

## Importing a bank CSV

The import routes (`POST /api/import/preview` and `POST /api/import/commit`) take a bank's CSV export as text. The importer (`src/server/importer.ts`) reads the file without a library and works with:

- Comma, semicolon or tab delimiters, detected from the file. Quoted fields, embedded line breaks and CRLF line endings are supported.
- A header row within the first 10 lines, with a date column and either an amount column or separate debit and credit columns. Payee, description, memo or reference columns are used for the payee. Category and note columns are read when present.
- Dates as `YYYY-MM-DD`, `DD/MM/YYYY` or `MM/DD/YYYY` (with `-` or `.` separators), `DD MMM YYYY`, and `MMM D, YYYY`. Day-first or month-first is decided from the data, then from your locale.
- Amounts such as `$1,234.50`, `1.234,56`, `(45.00)`, `45.00-`, `2,500 DR`, or `-12`. With one amount column, negative amounts are expenses, unless every amount is positive.

The limits are 2 MB per file and 5000 data rows. A larger file is refused with a message to split it.

Nothing is saved when you choose a file. The server first returns a preview with each row's date, amount, type, payee and category, and a count of lines it could not read. Rows are saved only when you confirm the preview. Expense categories come from a category the file already names, then from Claude (Haiku) if a key is connected, otherwise from the last category used for the same payee and a small keyword list. The preview shows which method was used.

## Your data and privacy

- **Online (GitHub Pages):** your budget, chats and memories are one SQLite file. On each device you're signed in on, it is kept in the browser's storage (IndexedDB) while you use it. Before it goes to your account in Firebase, it is compressed and encrypted (AES-256-GCM) with a random key that only your password or your recovery code can unlock, and your Anthropic API key is encrypted the same way. Firebase and whoever runs the site see your email address, your name if you give one, and the encrypted data's size and save times, but not its contents. Signing out removes the budget and key from the device, and deleting your account removes everything from Firebase. Details are in [SECURITY.md](SECURITY.md).
- **On your computer:** everything is in the project's `data/` folder: `budget.db` (all records, chats and memories) and `secrets.json` (the saved API key, owner-only permissions). `BUDGET_BUDDY_DATA_DIR` moves the folder and `BUDGET_BUDDY_DB` the database file. The server only listens on 127.0.0.1, refuses requests addressed to any other host (DNS rebinding) and refuses writes from other websites.
- **Claude** gets budget data only when you use a Claude feature: Buddy sends what its tools read, plan drafting sends the month's setup, overview, insights and the last three months, categorising sends each unclear row's payee, amount and note, and web research sends the question.
- Settings can export everything as JSON and erase everything.

## Development

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build:pages
```

`build:pages` builds the GitHub Pages version into `dist/` (base path `/budget-buddy/`, or `PAGES_BASE`). It reads the Firebase settings from `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID`; without them the page says it isn't connected to an account service.

The account code has tests against the Firebase emulators, which need Java 21 or newer:

```bash
npm run test:cloud
```

To try the online version locally with throwaway accounts, start the emulators in one terminal and the app in another:

```bash
npm run emulators
```

```bash
npm run dev:cloud
```

`npm run preview:cloud` builds the online version for the emulators instead and serves it on http://127.0.0.1:4173, with the same security policy as the published site.

Other scripts: `npm run build` builds the web app into `dist/`, `npm run serve` runs the server without building, and `npm run mcp` runs the MCP server on stdio.

Project layout:

- `src/shared/`: the contract shared by server and web app. `api.ts` lists the HTTP routes and types, `types.ts` the budget types, `money.ts` the cent and currency helpers, `dates.ts` the date helpers.
- `src/shared/models.ts`: the model IDs.
- `src/server/schema.ts`: the SQLite schema, migrations and default categories, for any SQLite (Node's or the browser's).
- `src/server/db.ts` and `src/server/config.ts`: opening the database file and the paths and port, on your computer.
- `src/server/budget.ts`: the `Budget` class with every budget operation.
- `src/server/tools.ts`: the list of budget operations. The web API, Buddy and the MCP server all use this one list.
- `src/server/planner.ts`: the built-in monthly planner.
- `src/server/importer.ts`: the CSV reader.
- `src/server/app.ts`: the HTTP API, shared by both versions. `src/server/platform.ts` names what differs between them; `platform-node.ts` is the computer's version, and `index.ts` starts the server.
- `src/server/ai/`: the Claude features. `client.ts` creates the client and maps API errors, `chat.ts` runs Buddy, `plan.ts` drafts plans, `research.ts` runs web research, `categorize.ts` categorises imports, `conversations.ts` stores the chat and adds the context and memories to each message, `summaries.ts` writes the tool lines shown in the chat, and `routes.ts` holds the Claude and import routes.
- `src/server/integrations.ts` and `src/server/secrets.ts`: Claude Desktop / Claude Code setup and the saved API key, on your computer.
- `src/mcp/server.ts`: the MCP server.
- `src/web/`: the web app (React, built with Vite). `src/web/browser/` runs the API inside the page for GitHub Pages: SQLite as WebAssembly (sql.js), saved to IndexedDB, with backup, restore and the one-tab lock.
- `src/web/cloud/`: accounts for the online version. `crypto.ts` has the encryption, `account.ts` the account steps (sign-up, unlock, recovery, password and recovery code changes, sign-out, deletion), `sync.ts` keeps the device's copy and the account's in step, `firebase.ts` talks to Firebase, and `session.ts` wires them into the page. `src/web/account/` has the account screens.
- `firestore.rules`: who may read and write what in Firestore (each person only their own documents, in the shapes the app writes). `firebase.json` configures the emulators.
- `test/`: the tests. `test/helpers/mockAnthropic.ts` is a mock Anthropic server for the tests.

## Troubleshooting

- **"Port 4477 is busy. Is Budget Buddy already running?"** Another copy is running, or another program uses the port. Stop it, or start on another port with `PORT=4478 npm start`.
- **"No web build found in dist/. Run `npm start` (it builds first) or `npm run dev`."** The web app has not been built. Run `npm start`, which builds it first.
- **"Connect Claude in Settings first."** The assistant and plan drafting need an API key. Add one in Settings or set `ANTHROPIC_API_KEY`.
- **"Anthropic did not accept the API key. Check it in Settings."** Paste the key again, or check it in the Anthropic Console.
- **"This API key is not allowed to use that model."** Check the key's permissions in the Anthropic Console.
- **"Claude is rate limited right now."** Wait a minute and try again.
- **"Could not reach Anthropic."** Check your internet connection and try again.
- **"Claude returned an error (...)."** Try again in a moment. Details are in the terminal that runs the server.
- **"Something went wrong on the server."** The terminal running Budget Buddy has the details.
- **Online: "Enter your recovery code" after a password reset.** Your budget's key can only be opened with your old password or your recovery code. Enter the code (dashes and capitals don't matter). Without it, "I don't have my recovery code" starts over with an empty budget.
- **Online: "Your budget changed on another device".** Two devices saved different changes. Pick which version to keep.
- **Online: "This copy of Budget Buddy isn't connected to an account service yet."** The site was built without Firebase settings. See [Set up accounts for your own copy of the site](#set-up-accounts-for-your-own-copy-of-the-site).
- **Online: "Budget Buddy is open in another tab."** Close the other tab; this one then opens your budget.
