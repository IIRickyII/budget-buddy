import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The dev server's root is the project folder, which also holds the budget and the saved API key (data/).
// Never serve those, and don't let other local sites read anything from the dev server.
const dataDir = path.resolve(process.env.BUDGET_BUDDY_DATA_DIR ?? path.join(fileURLToPath(new URL(".", import.meta.url)), "data"));
const DENY = [".env", ".env.*", "*.{crt,pem}", "**/.git/**", `${dataDir.replaceAll("\\", "/")}/**`, "*.db", "*.db-wal", "*.db-shm", "secrets.json"];

// Built pages carry their security policy in meta tags, because GitHub Pages
// can't send headers: scripts only from the site itself (plus the SQLite
// WebAssembly), and network calls only to the places the build talks to.
function securityPolicy(): Plugin {
  const env = process.env;
  const connect = ["'self'"];
  if (env.VITE_RUNTIME === "browser") {
    connect.push("https://api.anthropic.com");
    if (env.VITE_FIREBASE_EMULATOR === "1") connect.push("http://127.0.0.1:9099", "http://127.0.0.1:8080");
    else connect.push("https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com", "https://firestore.googleapis.com");
    if (env.VITE_ANTHROPIC_BASE_URL) connect.push(new URL(env.VITE_ANTHROPIC_BASE_URL).origin);
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    // Vite inlines the smallest font files as data: URLs.
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "security-policy",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
      { tag: "meta", attrs: { name: "referrer", content: "no-referrer" }, injectTo: "head-prepend" },
    ],
  };
}

export default defineConfig({
  plugins: [react(), securityPolicy()],
  server: { fs: { deny: DENY }, cors: false },
  build: { outDir: "dist", emptyOutDir: true },
});
