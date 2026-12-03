// The HTTP contract between the web app and its server.
//
// The same server code runs in two places: as a Node process on this computer
// (npm start), and inside the browser on GitHub Pages (signed in to an account),
// where the web app calls it in-process instead of over the network. Every route is JSON. Errors come
// back as { error: string } with a 4xx/5xx status. Writes (POST/PUT/DELETE)
// must send Content-Type: application/json, even with an empty body ({}).
//
//   GET    /api/state                     -> AppState
//   PUT    /api/settings                  body Partial<Settings>      -> AppState
//   POST   /api/tools/:name               body = the tool's input     -> { result: ToolOutput }
//          (every budget operation; see src/server/tools.ts for names and inputs)
//   GET    /api/changes                   -> { version: string }  (changes when any process writes the DB)
//   GET    /api/export                    -> BudgetExport (download)
//   POST   /api/reset                     body { confirm: "ERASE" }   -> { ok: true }
//
//   PUT    /api/claude/key                body { apiKey: string }     -> ClaudeStatus  (400 if the key is rejected)
//   DELETE /api/claude/key                -> ClaudeStatus
//   POST   /api/claude/plan               body { month: string; note?: string } -> AiPlan  (preview only)
//   GET    /api/chat                      -> { turns: ChatTurn[] }
//   POST   /api/chat                      body { message: string; month?: string } -> text/event-stream of ChatEvent
//   DELETE /api/chat                      -> { ok: true }  (starts a new conversation)
//   POST   /api/import/preview            body { csv: string }        -> ImportPreview
//   POST   /api/import/commit             body { rows: ImportRow[] }  -> { added: number }
//
//   GET    /api/integrations              -> IntegrationInfo                (local mode only)
//   POST   /api/integrations/claude-desktop  body {}                -> { ok: true; configPath: string; backupPath: string | null }  (local only)
//
// Cloud mode only (served by src/web/browser/server.ts, around the app):
//   GET    /api/backup                    -> the SQLite database file (application/vnd.sqlite3)
//   POST   /api/restore                   body: a database file (application/vnd.sqlite3) -> { ok: true }  (swapped in and synced)

import type { PlanLine, Settings, TxType } from "./types.ts";

export interface ClaudeStatus {
  /** A credential is available (env var or saved key). */
  connected: boolean;
  source: "env" | "saved" | "none";
  models: { chat: string; advisor: string; planner: string; quick: string };
}

export interface AppState {
  settings: Settings;
  /** Today (YYYY-MM-DD) and the current month (YYYY-MM) where the server runs. */
  today: string;
  month: string;
  claude: ClaudeStatus;
  /**
   * local: a Node server on this computer; data in data/budget.db, Claude Desktop / Claude Code can connect over MCP.
   * cloud: the GitHub Pages build; each person signs in, and their budget is encrypted on the device and synced to their account.
   */
  mode: "local" | "cloud";
}

/** A plan drafted by Claude. The UI shows it as a diff and applies it with the set_budgets tool. */
export interface AiPlan {
  month: string;
  income: number;
  lines: PlanLine[];
  /** Two to four sentences: the thinking behind the plan. */
  rationale: string;
  tips: string[];
  warnings: string[];
}

/** One event on the POST /api/chat stream (SSE `data:` lines carry this JSON). */
export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; status: "running" | "done" | "error"; summary: string }
  | { type: "done" }
  | { type: "error"; message: string };

/** A conversation turn shaped for display (tool calls folded into the assistant turn). */
export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  tools: { name: string; summary: string; ok: boolean }[];
}

export interface ImportRow {
  date: string;
  amount: number;
  type: TxType;
  payee: string;
  /** Category name, or null to leave it uncategorised. */
  category: string | null;
  note: string;
}

export interface ImportPreview {
  rows: ImportRow[];
  /** Lines that could not be read (no date or amount). */
  skipped: number;
  categorizedBy: "claude" | "rules";
  /** How dates were read, e.g. "DD/MM/YYYY". */
  dateFormat: string;
}

export interface IntegrationInfo {
  /** How Claude starts the MCP server: absolute node path, args and env. */
  mcp: { command: string; args: string[]; env: Record<string, string> };
  desktop: {
    configPath: string;
    /** Claude Desktop's config folder exists on this machine. */
    appFound: boolean;
    /** budget-buddy is already in claude_desktop_config.json. */
    installed: boolean;
    /** The JSON to paste into claude_desktop_config.json by hand. */
    snippet: string;
  };
  /** One command that registers the server with Claude Code. */
  claudeCodeCommand: string;
}
