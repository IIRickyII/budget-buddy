import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { getRequestListener } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { DB_PATH, HOST, PORT, ROOT } from "./config.ts";
import { openDb } from "./db.ts";
import { Budget } from "./budget.ts";
import { createApp } from "./app.ts";
import { nodePlatform } from "./platform-node.ts";

// `npm run dev`: API plus Vite with hot reload, one port.
// `npm start`:   builds the web app, then serves dist/ and the API.

const dev = process.argv.includes("--dev");
const budget = new Budget(openDb(DB_PATH));
const app = createApp(budget, nodePlatform(PORT));
const server = http.createServer();

if (dev) {
  const { createServer } = await import("vite");
  // "native" imports vite.config.ts directly. The default bundler writes a temp
  // file under node_modules/.vite-temp, which node --watch sees as a change and
  // restarts on, forever.
  const vite = await createServer({ root: ROOT, appType: "spa", configLoader: "native", server: { middlewareMode: { server } } });
  const api = getRequestListener(app.fetch);
  server.on("request", (req, res) => {
    if (req.url?.startsWith("/api/")) void api(req, res);
    else vite.middlewares(req, res);
  });
} else {
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.error("No web build found in dist/. Run `npm start` (it builds first) or `npm run dev`.");
    process.exit(1);
  }
  app.use("/*", serveStatic({ root: dist }));
  app.get("/*", serveStatic({ root: dist, path: "index.html" }));
  server.on("request", getRequestListener(app.fetch));
}

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") console.error(`Port ${PORT} is busy. Is Budget Buddy already running? Start on another port with PORT=4478 npm start.`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Budget Buddy is running at http://localhost:${PORT}${dev ? " (dev mode, hot reload on)" : ""}`);
  console.log(`Data: ${DB_PATH}`);
});
