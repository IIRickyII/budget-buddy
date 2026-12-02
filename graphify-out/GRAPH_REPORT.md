# Graph Report - Budget buddy  (2026-12-02)

## Corpus Check
- 69 files · ~37,948 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 1, .css 1)

## Summary
- 583 nodes · 1687 edges · 24 communities (16 shown, 8 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 55 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Web UI Pages and State
- Budget Service Core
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
- main.tsx
- scripts
- vite
- engines
- Favicon Design
- Privacy and Local-Only Rules
- Project MCP Config
- Chat Safety Invariants
- CSS Module Types
- Mock API Test Concept
- vite-env.d.ts

## God Nodes (most connected - your core abstractions)
1. `Budget` - 64 edges
2. `useApp()` - 38 edges
3. `UserError` - 35 edges
4. `tool()` - 26 edges
5. `errorText()` - 26 edges
6. `ErrorNote()` - 26 edges
7. `useMoney()` - 21 edges
8. `aiRoutes()` - 19 edges
9. `useData()` - 19 edges
10. `createApp()` - 18 edges

## Surprising Connections (you probably didn't know these)
- `open()` --calls--> `Budget`  [EXTRACTED]
  test/browser-db.test.ts → src/server/budget.ts
- `fresh()` --calls--> `Budget`  [EXTRACTED]
  test/budget.test.ts → src/server/budget.ts
- `app()` --calls--> `openDb()`  [EXTRACTED]
  test/api.test.ts → src/server/db.ts
- `app()` --calls--> `nodePlatform()`  [EXTRACTED]
  test/api.test.ts → src/server/platform-node.ts
- `dates()` --calls--> `parseCsv()`  [EXTRACTED]
  test/importer.test.ts → src/server/importer.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Buddy chat turn safeguards** — readme_buddy_assistant, claude_prompt_cache_stability, claude_verbatim_history, claude_busy_flag [INFERRED 0.75]
- **Local-first privacy boundary** — readme_privacy_local_first, readme_secrets_file, claude_api_key_never_to_browser, claude_loopback_guard [INFERRED 0.75]
- **Favicon icon composition** — public_favicon_dark_background, public_favicon_white_glyph, public_favicon_blue_accent_square [INFERRED 0.85]
- **MCP integration surface** — readme_mcp_server, readme_claude_desktop_integration, readme_claude_code_integration, readme_mcp_tools, claude_tool_registry [INFERRED 0.85]

## Communities (24 total, 8 thin omitted)

### Community 0 - "Web UI Pages and State"
Cohesion: 0.10
Nodes (82): react, AppState, monthLabel(), GROUPS, api(), ApiError, download(), errorText() (+74 more)

### Community 1 - "Budget Service Core"
Cohesion: 0.06
Nodes (59): withContext(), draftPlan(), createApp(), assertMonth(), BillRow, Budget, CategoryRef, CategoryRow (+51 more)

### Community 2 - "mcp/server.ts"
Cohesion: 0.06
Nodes (41): @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, budget, db, monthArg, server, { version }, DATA_DIR (+33 more)

### Community 3 - "tools.ts"
Cohesion: 0.11
Nodes (22): amount, categoryRef, date, group, id, month, optionalMonth, positive (+14 more)

### Community 4 - "package.json"
Cohesion: 0.15
Nodes (16): description, devDependencies, @types/node@^26.6.11, @types/react@^19.3.3, @types/react-dom@^19.3.0, @types/sql.js@^1.16.1, typescript@^7.0.2, name (+8 more)

### Community 5 - "CSV Import"
Cohesion: 0.13
Nodes (25): NewTransaction, clean(), Columns, decideDayFirst(), detectDelimiter(), find(), MAX_CSV_BYTES, MAX_CSV_ROWS (+17 more)

### Community 6 - "Product Docs and Concepts"
Cohesion: 0.11
Nodes (14): MODELS config, Budget Buddy web entry page, SVG favicon, React root mount point, Buddy in-app assistant, Budget Buddy, Claude Code integration, Claude Desktop integration (+6 more)

### Community 7 - "steps"
Cohesion: 0.06
Nodes (32): runs-on, steps, concurrency, cancel-in-progress, group, environment, needs, runs-on (+24 more)

### Community 8 - "routes.ts"
Cohesion: 0.05
Nodes (61): @anthropic-ai/sdk, hono, zod, Answer, categorizeByRules(), categorizeWithClaude(), KEYWORDS, Row (+53 more)

### Community 9 - "TypeScript Config"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, isolatedModules, jsx, lib, module, moduleResolution (+8 more)

### Community 10 - "browser/server.ts"
Cohesion: 0.12
Nodes (17): sql.js, DEFAULT_CATEGORIES, migrate(), SqlDatabase, SqlStatement, checkBackup(), browserPlatform, holdTab() (+9 more)

### Community 11 - "dependencies"
Cohesion: 0.20
Nodes (10): dependencies, @anthropic-ai/sdk@^1.16.0, hono@^4.13.23, @hono/node-server@^2.1.11, react@^19.3.1, react-dom@^19.3.1, sql.js@^1.17.0, zod@^4.6.7 (+2 more)

### Community 12 - "main.tsx"
Cohesion: 0.22
Nodes (6): @fontsource-variable/jetbrains-mono@^5.3.0, @fontsource-variable/schibsted-grotesk@^5.3.0, @fontsource-variable/jetbrains-mono, @fontsource-variable/schibsted-grotesk, setTransport(), root

### Community 13 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, build:pages, dev, mcp, serve, start, test (+1 more)

### Community 14 - "vite"
Cohesion: 0.40
Nodes (4): vite@^8.4.1, @vitejs/plugin-react@^6.3.1, vite, @vitejs/plugin-react

### Community 16 - "Favicon Design"
Cohesion: 0.67
Nodes (3): Blue accent square (#1a4be0), Dark background square (#111111), White glyph path (#ffffff, 32x32 viewBox)

## Knowledge Gaps
- **11 isolated node(s):** `sh`, `Dark background square (#111111)`, `BUDGET_BUDDY_DATA_DIR and BUDGET_BUDDY_DB`, `Single chat turn lock`, `Mock Anthropic test server` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 177 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Budget` connect `Budget Service Core` to `routes.ts`, `tools.ts`, `mcp/server.ts`, `browser/server.ts`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **What connects `sh`, `Dark background square (#111111)`, `BUDGET_BUDDY_DATA_DIR and BUDGET_BUDDY_DB` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Web UI Pages and State` be split into smaller, more focused modules?**
  _Cohesion score 0.09555555555555556 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Web UI Pages and State` to `dependencies`, `package.json`, `main.tsx`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Should `Budget Service Core` be split into smaller, more focused modules?**
  _Cohesion score 0.05768194070080863 - nodes in this community are weakly interconnected._
- **Why does `zod` connect `routes.ts` to `tools.ts`, `mcp/server.ts`, `dependencies`, `package.json`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `mcp/server.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05874125874125874 - nodes in this community are weakly interconnected._