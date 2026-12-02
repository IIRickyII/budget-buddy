import Anthropic from "@anthropic-ai/sdk";
import type { Platform } from "./platform.ts";
import { installInClaudeDesktop, integrationInfo } from "./integrations.ts";
import { clearApiKey, saveApiKey, savedApiKey } from "./secrets.ts";

/** Budget Buddy on this computer: key in data/secrets.json, loopback-only server, Claude Desktop setup available. */
export function nodePlatform(port: number): Platform {
  return {
    mode: "local",
    allowedHosts: [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`],
    keys: { get: savedApiKey, set: saveApiKey, clear: clearApiKey },
    get envCredential() {
      return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
    },
    anthropic: (apiKey) => (apiKey ? new Anthropic({ apiKey }) : new Anthropic()),
    integrations: { info: integrationInfo, install: installInClaudeDesktop },
  };
}
