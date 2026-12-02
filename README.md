# Budget Buddy

Budget Buddy is a monthly budget planner with Claude built in. It plans your month (every unit of income gets a job), tracks what you spend against the plan, and remembers what you tell it. It runs in two ways:

- **Online, free, on GitHub Pages:** https://iirickyii.github.io/budget-buddy/ . The whole app runs inside your browser: your budget is a SQLite database stored in that browser, and Buddy calls Claude straight from the page with your own API key. Nothing about your budget is stored on GitHub, and everyone who opens the link gets their own empty, private copy.
- **On your computer:** `npm start`. Your budget is one SQLite file in the project's `data/` folder, and Claude Desktop and Claude Code can use it through Budget Buddy's MCP server (no API key needed there).

## Use it online

Open https://iirickyii.github.io/budget-buddy/ and follow the setup. Then:

- **Your data stays in this browser.** It survives closing the tab and restarting the computer, but each browser and device has its own copy. Settings → "Back up" saves the whole budget as one `.db` file; "Restore from a backup" loads it in another browser (or on your phone). The same file opens in the copy on your computer as `data/budget.db`.
- **Claude:** paste your Anthropic API key in Settings. It is kept in this browser and sent only to Anthropic.
- **One tab at a time:** a second tab waits until the first is closed, so two tabs never overwrite each other.
- Clearing this site's data in the browser deletes the budget, so keep a recent backup.

Every push to `main` redeploys the site through GitHub Actions (`.github/workflows/pages.yml`): it type-checks, runs the tests, builds the browser version and publishes it.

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

Buddy uses three models, set in `MODELS` in `src/server/config.ts`:

- **Chat**: `claude-sonnet-5-5` runs the conversation and calls the budget tools. It can consult `claude-opus-5-5` as an advisor on trade-offs.
- **Plans**: `claude-opus-5-5` drafts monthly plans.
- **Quick jobs**: `claude-haiku-5-5` categorises imported transactions and runs web research for `research_web`, which the chat can use for current facts such as rates and fees.

To connect Buddy, use one of these:

- Paste an Anthropic API key in Settings. The key is saved to `data/secrets.json`, a file that only your user account can read. The key is never sent back to the browser. The server checks the key with Anthropic before saving it.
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

- **Online (GitHub Pages):** your budget, chats and memories are in this browser's storage (IndexedDB) and your API key in its local storage. The site is static: there is no Budget Buddy server, so none of it reaches GitHub. Back up from Settings.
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

`build:pages` builds the GitHub Pages version into `dist/` (base path `/budget-buddy/`, or `PAGES_BASE`).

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
