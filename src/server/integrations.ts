import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IntegrationInfo } from "../shared/api.ts";
import { UserError } from "./budget.ts";
import { DB_PATH, ROOT } from "./config.ts";

const NAME = "budget-buddy";

function configPath(): string {
  if (process.env.CLAUDE_DESKTOP_CONFIG) return path.resolve(process.env.CLAUDE_DESKTOP_CONFIG);
  const file = "claude_desktop_config.json";
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "Claude", file);
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "Claude", file);
  return path.join(os.homedir(), ".config", "Claude", file);
}

const shellQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * The node to put in Claude's config. process.execPath is the resolved binary
 * (e.g. Homebrew's /opt/homebrew/Cellar/node/26.11.1/bin/node), which an upgrade
 * deletes; the PATH entry for the same binary (/opt/homebrew/bin/node) survives it.
 */
function nodeCommand(): string {
  const real = fs.realpathSync(process.execPath);
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, process.platform === "win32" ? "node.exe" : "node");
    try {
      if (fs.realpathSync(candidate) === real) return candidate;
    } catch {
      // no node in this PATH entry
    }
  }
  return process.execPath;
}

function mcpEntry() {
  return { command: nodeCommand(), args: [path.join(ROOT, "src", "mcp", "server.ts")], env: { BUDGET_BUDDY_DB: DB_PATH } };
}

/** Parsed config file, {} if it doesn't exist; null if it exists but isn't a JSON object. */
function readConfig(file: string): Record<string, any> | null {
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function integrationInfo(): IntegrationInfo {
  const mcp = mcpEntry();
  const file = configPath();
  return {
    mcp,
    desktop: {
      configPath: file,
      appFound: fs.existsSync(path.dirname(file)),
      installed: Boolean(readConfig(file)?.mcpServers?.[NAME]),
      snippet: JSON.stringify({ mcpServers: { [NAME]: mcp } }, null, 2),
    },
    claudeCodeCommand: `claude mcp add --scope user ${NAME} -e BUDGET_BUDDY_DB=${shellQuote(DB_PATH)} -- ${shellQuote(mcp.command)} ${shellQuote(mcp.args[0])}`,
  };
}

export function installInClaudeDesktop(): { ok: true; configPath: string; backupPath: string | null } {
  const file = configPath();
  if (!fs.existsSync(path.dirname(file))) throw new UserError(`Claude Desktop isn't installed here: no folder at ${path.dirname(file)}.`);
  const config = readConfig(file);
  if (!config) throw new UserError(`${file} isn't valid JSON, so Budget Buddy left it alone. Fix or remove the file, then try again.`);
  let backupPath: string | null = null;
  if (fs.existsSync(file)) {
    backupPath = `${file}.budget-buddy.bak`;
    fs.copyFileSync(file, backupPath);
  }
  config.mcpServers = { ...(config.mcpServers ?? {}), [NAME]: mcpEntry() };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return { ok: true, configPath: file, backupPath };
}
