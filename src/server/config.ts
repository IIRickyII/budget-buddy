import path from "node:path";
import { fileURLToPath } from "node:url";

/** Project root, resolved from this file so it works whatever the working directory (Claude Desktop starts MCP servers elsewhere). */
export const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

export const DATA_DIR = path.resolve(process.env.BUDGET_BUDDY_DATA_DIR ?? path.join(ROOT, "data"));
export const DB_PATH = path.resolve(process.env.BUDGET_BUDDY_DB ?? path.join(DATA_DIR, "budget.db"));

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.PORT ?? 4477);

export { MODELS } from "../shared/models.ts";
