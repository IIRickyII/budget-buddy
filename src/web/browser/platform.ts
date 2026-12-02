import Anthropic from "@anthropic-ai/sdk";
import type { Platform } from "../../server/platform.ts";

const KEY = "budget-buddy.anthropic-api-key";

/**
 * Budget Buddy on GitHub Pages: no server, so the API key the user pastes in
 * Settings is kept in this browser and Claude is called straight from the page.
 */
export const browserPlatform: Platform = {
  mode: "browser",
  allowedHosts: null,
  keys: {
    get: () => localStorage.getItem(KEY),
    set: (key) => localStorage.setItem(KEY, key),
    clear: () => localStorage.removeItem(KEY),
  },
  envCredential: false,
  // The key is the user's own, typed into their own browser; it is sent only to Anthropic.
  anthropic: (apiKey) =>
    new Anthropic({ apiKey, dangerouslyAllowBrowser: true, baseURL: import.meta.env.VITE_ANTHROPIC_BASE_URL || undefined }),
  integrations: null,
};
