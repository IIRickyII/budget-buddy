import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config.ts";

// The Anthropic API key the user pasted in Settings. Kept in data/secrets.json,
// readable by the owner only, and never sent back to the browser.

const FILE = path.join(DATA_DIR, "secrets.json");

export function savedApiKey(): string | null {
  let text: string;
  try {
    text = fs.readFileSync(FILE, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const key = (JSON.parse(text) as { anthropicApiKey?: unknown }).anthropicApiKey;
  return typeof key === "string" && key.length > 0 ? key : null;
}

export function saveApiKey(key: string): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ anthropicApiKey: key }), { mode: 0o600 });
  fs.chmodSync(FILE, 0o600);
}

export function clearApiKey(): void {
  fs.rmSync(FILE, { force: true });
}
