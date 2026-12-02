# CLAUDE.md

Budget Buddy is a monthly budget planner with Claude built in. The same app runs two ways: a Node server on the user's computer (data in `data/budget.db`, MCP server for Claude Desktop and Claude Code) and a static GitHub Pages build that runs the API inside the browser (sql.js database saved to IndexedDB, Claude called from the page with the user's key).

## Commands

- `npm run dev`: API plus Vite with hot reload (`node --watch src/server/index.ts --dev`).
- `npm start`: builds `dist/` with Vite, then serves the built app and the API.
- `npm run serve`: serves the API and `dist/` without building.
- `npm test`: `node --test --test-concurrency=1 "test/**/*.test.ts"`.
- `npm run typecheck`: `tsc --noEmit`.
- `npm run mcp`: runs the MCP server on stdio. Logs go to stderr only; stdout is the protocol.
- `npm run build:pages`: the GitHub Pages build (`VITE_RUNTIME=browser`, base `/budget-buddy/`). `.github/workflows/pages.yml` runs typecheck, tests and this build on every push to `main`, then deploys.

## Architecture

- `src/shared/`: the contract used by server and web. `api.ts` is the HTTP contract (route list and response types). Also `types.ts`, `money.ts`, `dates.ts`.
- `src/server/` core, in dependency order:
  - `db.ts`: schema, migrations (`PRAGMA user_version`), WAL mode, `inTransaction`.
  - `budget.ts`: the `Budget` class, the only place that reads and writes budget data. `UserError` lives here.
  - `tools.ts`: the single registry of operations (zod schemas, descriptions, `runTool`).
  - `app.ts`: Hono HTTP app. `index.ts`: startup, static files, dev mode.
  - `planner.ts`: pure built-in planner, cents in and out.
  - `importer.ts`: CSV reader, pure. `integrations.ts`: Claude Desktop and Claude Code setup. `secrets.ts`: saved API key.
  - `ai/`: Claude features. `client.ts` (client, key checks, error messages), `chat.ts` (Buddy), `plan.ts`, `research.ts`, `categorize.ts`, `conversations.ts`, `summaries.ts`, `routes.ts` (mounted under `/api`).
- `src/mcp/server.ts`: MCP server built on `tools.ts`.
- `src/web/`: React web app. It calls only the HTTP routes in `src/shared/api.ts`.
- `test/`: `test/helpers/mockAnthropic.ts` is a mock Anthropic server.

Dependency direction: schema -> budget -> tools -> app / ai / mcp. Keep `budget.ts` free of HTTP and Claude code.

Two runtimes, one codebase:
- `src/server/schema.ts` is runtime-neutral: `SqlDatabase` (the slice of node:sqlite the app uses), schema, migrations (`PRAGMA user_version`, now 2), `inTransaction`. `db.ts` opens it with node:sqlite; `src/web/browser/sqljs-db.ts` adapts sql.js to it.
- `src/server/platform.ts` lists what differs (key storage, Claude client factory, host guard, Claude Desktop setup). `platform-node.ts` is the computer's; `src/web/browser/platform.ts` the browser's. `createApp(budget, platform)` and `aiRoutes(budget, platform)` take it.
- `src/web/browser/server.ts` runs `createApp` in the page and adds `/api/backup` and `/api/restore`; `src/web/api.ts` `send()` routes requests there when `VITE_RUNTIME=browser`. Saves are debounced `export()`s to IndexedDB; a Web Lock keeps one tab in charge.
- Anything the browser build imports (app, budget, tools, schema, ai/*, shared/*) must not import Node built-ins. Node-only: `db.ts`, `config.ts`, `secrets.ts`, `integrations.ts`, `platform-node.ts`, `index.ts`, `src/mcp/`.

## Invariants

- Money is stored as integer cents in the database (`*_cents` columns). It is passed as major units (numbers like 12.5) at every boundary: tool inputs and outputs, HTTP JSON, MCP, and the planner's callers. Convert with `toCents` and `fromCents` in `src/shared/money.ts`.
- `src/server/tools.ts` is the single registry. Add an operation there and it appears in the web API (`POST /api/tools/:name`), the in-app assistant, and the MCP server. Do not register tools anywhere else.
- `src/shared/api.ts` is the HTTP contract. Change the route list there when a route changes, and keep the web app in step.
- `UserError` messages are for the user and for Claude to read and act on. Throw `UserError` for bad input or bad references; other errors become a 500.
- Buddy's system prompt and tool list must stay byte-stable so prompt caching works. Volatile facts (today's date, the month being viewed, currency) go at the start of the user's turn (`withContext` in `conversations.ts`).
- Conversation history is stored verbatim (thinking, advisor and server-tool blocks included). Never edit past messages. Only save a turn when it succeeds.
- Only one chat turn runs at a time (`busy` flag in `routes.ts`).
- The server answers only on 127.0.0.1 and loopback hosts, and rejects cross-origin writes. Keep these checks in `app.ts`.
- The API key is never sent to the browser. `ClaudeStatus` carries only the source and model names.
- Model IDs live only in `MODELS` in `src/shared/models.ts`.
- Buddy's memory: the `memories` table and the `remember` / `forget` / `list_memories` tools. `withContext` puts them in a `[Memory: ...]` line at the start of every user turn (after `[Context: ...]`); `toTurns` strips both.

## Code rules

- Node runs the TypeScript directly (type stripping). Use `.ts` extensions in relative imports.
- Use `import type` for type-only imports.
- No enums, no namespaces, no parameter properties (they are not erasable syntax).

## Tests

- Use `:memory:` databases (`openDb(":memory:")`) or temp directories. Never use the real `data/` folder.
- Use the mock Anthropic server in `test/helpers/mockAnthropic.ts`. Never call the real API and never use a real key, in tests or in fixtures.
- Test files: `test/api.test.ts`, `budget.test.ts`, `planner.test.ts`, `importer.test.ts`, `ai.test.ts`, `mcp.test.ts`.

## Data and secrets

- `data/` is git-ignored and holds `budget.db` and `secrets.json`. Do not print or commit their contents.
- `BUDGET_BUDDY_DATA_DIR` and `BUDGET_BUDDY_DB` override the locations (see `src/server/config.ts`).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
