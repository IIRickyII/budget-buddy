import Anthropic from "@anthropic-ai/sdk";
import type { Platform } from "../../server/platform.ts";
import type { AccountService } from "../cloud/account.ts";

/**
 * Budget Buddy on GitHub Pages, signed in: the person's own Anthropic API key
 * is encrypted and saved in their account (so it follows them across devices),
 * and Claude is called straight from the page.
 */
export function cloudPlatform(account: AccountService): Platform {
  return {
    mode: "cloud",
    allowedHosts: null,
    keys: {
      get: () => account.getApiKey(),
      set: (key) => account.setApiKey(key),
      clear: () => account.clearApiKey(),
    },
    envCredential: false,
    // The key is the user's own, typed into their own browser; it is sent only to Anthropic.
    anthropic: (apiKey) =>
      new Anthropic({ apiKey, dangerouslyAllowBrowser: true, baseURL: import.meta.env.VITE_ANTHROPIC_BASE_URL || undefined }),
    integrations: null,
  };
}
