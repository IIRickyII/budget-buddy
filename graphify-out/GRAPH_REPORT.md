# Graph Report - Budget buddy  (2026-12-03)

## Corpus Check
- 93 files · ~59,012 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .rules 1, .css 1)

## Summary
- 890 nodes · 2674 edges · 42 communities (32 shown, 10 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 113 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a0e5ebdf`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Web UI Pages and State
- budget.ts
- mcp/server.ts
- tools.ts
- package.json
- CSV Import
- Product Docs and Concepts
- steps
- routes.ts
- TypeScript Config
- browser/server.ts
- dependencies
- ErrorNote
- scripts
- AccountService
- package.json
- Favicon Design
- Privacy and Local-Only Rules
- Project MCP Config
- Chat Safety Invariants
- CSS Module Types
- Mock API Test Concept
- vite-env.d.ts
- account.ts
- AuthBackend
- firebase.ts
- Budget
- cloud-emulator.test.ts
- BudgetSync
- ai.test.ts
- chat.ts
- FakeAuth
- The online version (GitHub Pages)
- conversations.ts
- RemoteStore
- server/platform.ts
- createApp
- shared/api.ts
- .getOverview
- budget.test.ts
- firebase

## God Nodes (most connected - your core abstractions)
1. `AccountService` - 66 edges
2. `Budget` - 64 edges
3. `ErrorNote()` - 52 edges
4. `useApp()` - 41 edges
5. `UserError` - 35 edges
6. `Field()` - 30 edges
7. `react` - 28 edges
8. `errorText()` - 26 edges
9. `tool()` - 26 edges
10. `AccountError` - 25 edges

## Surprising Connections (you probably didn't know these)
- `device()` --calls--> `AccountService`  [EXTRACTED]
  test/cloud-account.test.ts → src/web/cloud/account.ts
- `sameDevice()` --calls--> `AccountService`  [EXTRACTED]
  test/cloud-account.test.ts → src/web/cloud/account.ts
- `device()` --calls--> `AccountService`  [EXTRACTED]
  test/cloud-emulator.test.ts → src/web/cloud/account.ts
- `bytes()` --calls--> `toBytes()`  [EXTRACTED]
  test/cloud-account.test.ts → src/web/cloud/crypto.ts
- `device()` --calls--> `connectFirebase()`  [EXTRACTED]
  test/cloud-emulator.test.ts → src/web/cloud/firebase.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Buddy chat turn safeguards** — readme_buddy_assistant, claude_prompt_cache_stability, claude_verbatim_history, claude_busy_flag [INFERRED 0.75]
- **Local-first privacy boundary** — readme_privacy_local_first, readme_secrets_file, claude_api_key_never_to_browser, claude_loopback_guard [INFERRED 0.75]
- **Favicon icon composition** — public_favicon_dark_background, public_favicon_white_glyph, public_favicon_blue_accent_square [INFERRED 0.85]
- **MCP integration surface** — readme_mcp_server, readme_claude_desktop_integration, readme_claude_code_integration, readme_mcp_tools, claude_tool_registry [INFERRED 0.85]

## Communities (42 total, 10 thin omitted)

### Community 0 - "Web UI Pages and State"
Cohesion: 0.08
Nodes (90): addMonths(), daysInMonth(), isoDate(), isRealDate(), monthLabel(), monthOfDate(), pad(), parts() (+82 more)

### Community 1 - "budget.ts"
Cohesion: 0.08
Nodes (31): draftPlan(), BillRow, CategoryRef, CategoryRow, GOAL_SQL(), GoalRow, IncomeRow, MonthRow (+23 more)

### Community 2 - "mcp/server.ts"
Cohesion: 0.06
Nodes (42): DATA_DIR, DB_PATH, HOST, PORT, ROOT, app, budget, dev (+34 more)

### Community 3 - "tools.ts"
Cohesion: 0.08
Nodes (22): budget, db, monthArg, server, { version }, amount, categoryRef, date (+14 more)

### Community 4 - "package.json"
Cohesion: 0.13
Nodes (15): devDependencies, firebase-tools@^15.37.0, @types/node@^26.6.11, @types/react@^19.3.3, @types/react-dom@^19.3.0, @types/sql.js@^1.16.1, vite@^8.4.1, @vitejs/plugin-react@^6.3.1 (+7 more)

### Community 5 - "CSV Import"
Cohesion: 0.17
Nodes (20): clean(), Columns, decideDayFirst(), detectDelimiter(), find(), MAX_CSV_BYTES, MAX_CSV_ROWS, monthFirstLocale() (+12 more)

### Community 6 - "Product Docs and Concepts"
Cohesion: 0.11
Nodes (14): MODELS config, Budget Buddy web entry page, SVG favicon, React root mount point, Buddy in-app assistant, Budget Buddy, Claude Code integration, Claude Desktop integration (+6 more)

### Community 7 - "steps"
Cohesion: 0.05
Nodes (43): needs, runs-on, steps, concurrency, cancel-in-progress, group, environment, needs (+35 more)

### Community 8 - "routes.ts"
Cohesion: 0.14
Nodes (20): hono, zod, Answer, categorizeByRules(), categorizeWithClaude(), KEYWORDS, Row, claudeStatus() (+12 more)

### Community 9 - "TypeScript Config"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, isolatedModules, jsx, lib, module, moduleResolution (+8 more)

### Community 10 - "browser/server.ts"
Cohesion: 0.12
Nodes (13): sql.js, migrate(), SqlDatabase, SqlStatement, SqlValue, checkBackup(), BudgetStorage, json() (+5 more)

### Community 11 - "dependencies"
Cohesion: 0.12
Nodes (16): dependencies, @anthropic-ai/sdk@^1.16.0, @fontsource-variable/jetbrains-mono@^5.3.0, @fontsource-variable/schibsted-grotesk@^5.3.0, hono@^4.13.23, @hono/node-server@^2.1.11, @modelcontextprotocol/sdk@^1.32.2, react@^19.3.1 (+8 more)

### Community 12 - "ErrorNote"
Cohesion: 0.09
Nodes (50): react, AccountGate(), Notice(), Signed, AccountPage(), ChangePassword(), DeleteSection(), Profile() (+42 more)

### Community 13 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, build:pages, dev, dev:cloud, emulators, mcp, preview:cloud (+5 more)

### Community 14 - "AccountService"
Cohesion: 0.16
Nodes (6): AccountService, hex(), LegacyBudget, strong(), importDataKey(), purpose()

### Community 15 - "package.json"
Cohesion: 0.17
Nodes (11): description, typescript@^7.0.2, engines, node, name, overrides, @grpc/grpc-js, private (+3 more)

### Community 16 - "Favicon Design"
Cohesion: 0.67
Nodes (3): Blue accent square (#1a4be0), Dark background square (#111111), White glyph path (#ffffff, 32x32 viewBox)

### Community 24 - "account.ts"
Cohesion: 0.14
Nodes (28): DeviceKey, Phase, UnsyncedChanges, decodeText(), encoder, encodeText(), gunzip(), gzip() (+20 more)

### Community 26 - "firebase.ts"
Cohesion: 0.16
Nodes (22): Sealed, sha256(), WrappedKey, authBackend(), firestoreStore(), readOnce(), friendly(), MESSAGES (+14 more)

### Community 27 - "Budget"
Cohesion: 0.24
Nodes (7): Budget, cents(), cleanName(), flag(), UserError, Memory, Transaction

### Community 28 - "cloud-emulator.test.ts"
Cohesion: 0.12
Nodes (14): FirebaseSettings, bytes(), device(), [firestoreHost, firestorePort], phase(), randomBytes(), rawClient(), resetByEmail() (+6 more)

### Community 29 - "BudgetSync"
Cohesion: 0.25
Nodes (4): Bytes, BudgetSync, LocalCopy, messageOf()

### Community 30 - "ai.test.ts"
Cohesion: 0.15
Nodes (12): ImportPreview, dataDir, platform, Block, errorReply(), jsonReply(), RecordedRequest, Reply (+4 more)

### Community 31 - "chat.ts"
Cohesion: 0.24
Nodes (13): @anthropic-ai/sdk, BETAS, buildTools(), ChatOptions, runChat(), asUserError(), claudeErrorMessage(), verifyKey() (+5 more)

### Community 33 - "The online version (GitHub Pages)"
Cohesion: 0.13
Nodes (14): Accounts and encryption, Backups, Buddy (Claude in the app), Dependencies, Deployment, Limits, On the device, Reporting a problem (+6 more)

### Community 34 - "conversations.ts"
Cohesion: 0.22
Nodes (12): Block, blocks(), Conversation, MAX_CONVERSATION_CHARS, resultText(), toTurns(), monthName(), num() (+4 more)

### Community 35 - "RemoteStore"
Cohesion: 0.17
Nodes (3): LocalCache, RemoteStore, FakeServer

### Community 36 - "server/platform.ts"
Cohesion: 0.22
Nodes (3): anthropicClient(), Platform, IntegrationInfo

### Community 37 - "createApp"
Cohesion: 0.33
Nodes (3): withContext(), createApp(), inTransaction()

### Community 38 - "shared/api.ts"
Cohesion: 0.33
Nodes (7): PlanSchema, AiPlan, AppState, ClaudeStatus, PlanLine, Settings, Ctx

### Community 39 - ".getOverview"
Cohesion: 0.46
Nodes (3): assertMonth(), MonthOverview, PlanSource

### Community 40 - "budget.test.ts"
Cohesion: 0.43
Nodes (4): openDb(), app(), fresh(), setUp()

## Knowledge Gaps
- **11 isolated node(s):** `sh`, `Dark background square (#111111)`, `BUDGET_BUDDY_DATA_DIR and BUDGET_BUDDY_DB`, `Single chat turn lock`, `Mock Anthropic test server` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 251 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AccountService` connect `AccountService` to `FakeAuth`, `RemoteStore`, `server/platform.ts`, `ErrorNote`, `account.ts`, `AuthBackend`, `firebase.ts`, `cloud-emulator.test.ts`, `BudgetSync`?**
  _High betweenness centrality (0.113) - this node is a cross-community bridge._
- **What connects `sh`, `Dark background square (#111111)`, `BUDGET_BUDDY_DATA_DIR and BUDGET_BUDDY_DB` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Web UI Pages and State` be split into smaller, more focused modules?**
  _Cohesion score 0.07939949958298582 - nodes in this community are weakly interconnected._
- **Why does `Budget` connect `Budget` to `budget.ts`, `conversations.ts`, `tools.ts`, `mcp/server.ts`, `createApp`, `shared/api.ts`, `.getOverview`, `routes.ts`, `budget.test.ts`, `browser/server.ts`, `chat.ts`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `budget.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08350951374207188 - nodes in this community are weakly interconnected._
- **Why does `react` connect `ErrorNote` to `Web UI Pages and State`, `dependencies`, `package.json`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `mcp/server.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.056051587301587304 - nodes in this community are weakly interconnected._