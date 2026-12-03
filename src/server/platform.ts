import type Anthropic from "@anthropic-ai/sdk";
import type { IntegrationInfo } from "../shared/api.ts";

/**
 * What differs between the two places Budget Buddy runs: Node on this computer
 * (platform-node.ts) and the browser on GitHub Pages with an account
 * (src/web/browser/platform.ts). The app, the budget service and every Claude
 * feature are shared.
 */
export interface Platform {
  mode: "local" | "cloud";
  /** Hosts the HTTP server answers to (DNS-rebinding guard); null when there is no network server. */
  allowedHosts: string[] | null;
  /** Where an Anthropic API key pasted in Settings is kept: data/secrets.json, or encrypted in the account. */
  keys: { get(): string | null; set(key: string): void | Promise<void>; clear(): void | Promise<void> };
  /** A credential supplied outside the app (ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN on Node). */
  readonly envCredential: boolean;
  /** A client using apiKey, or the environment's credential when apiKey is left out. */
  anthropic(apiKey?: string): Anthropic;
  /** Claude Desktop / Claude Code setup; null where it does not apply (the cloud copy). */
  integrations: {
    info(): IntegrationInfo;
    install(): { ok: true; configPath: string; backupPath: string | null };
  } | null;
}
