import { Hono } from "hono";
import { z } from "zod";
import type { AppState } from "../shared/api.ts";
import { Budget, UserError } from "./budget.ts";
import { findTool, runTool } from "./tools.ts";
import { aiRoutes } from "./ai/routes.ts";
import { claudeStatus } from "./ai/client.ts";
import type { Platform } from "./platform.ts";

const SettingsPatch = z.object({
  currency: z.string().optional(),
  locale: z.string().optional(),
  onboarded: z.boolean().optional(),
});

/** The JSON API. See src/shared/api.ts for the route list. Runs on Node and, in-process, in the browser. */
export function createApp(budget: Budget, platform: Platform): Hono {
  const app = new Hono();
  const allowedHosts = platform.allowedHosts;

  // This server holds financial records and an API key, so it only answers
  // requests addressed to it on loopback (blocks DNS rebinding) and only
  // accepts JSON writes from its own origin (blocks cross-site form posts).
  app.use("/api/*", async (c, next) => {
    if (allowedHosts && !allowedHosts.includes(new URL(c.req.url).host)) return c.json({ error: "This server only answers on localhost." }, 403);
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      if (!(c.req.header("content-type") ?? "").startsWith("application/json")) {
        return c.json({ error: "Send the request body as JSON (Content-Type: application/json)." }, 415);
      }
      const origin = c.req.header("origin");
      if (origin && allowedHosts && !allowedHosts.some((h) => origin === `http://${h}`)) return c.json({ error: "Cross-site requests are not allowed." }, 403);
    }
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, 400);
    if (err instanceof z.ZodError) return c.json({ error: z.prettifyError(err) }, 400);
    if (err instanceof SyntaxError) return c.json({ error: "The request body is not valid JSON." }, 400);
    console.error(err);
    return c.json({ error: "Something went wrong on the server. The terminal running Budget Buddy has the details." }, 500);
  });

  const state = (): AppState => ({
    settings: budget.getSettings(),
    today: budget.today(),
    month: budget.currentMonth(),
    claude: claudeStatus(platform),
    mode: platform.mode,
  });

  app.get("/api/state", (c) => c.json(state()));

  app.put("/api/settings", async (c) => {
    budget.updateSettings(SettingsPatch.parse(await c.req.json()));
    return c.json(state());
  });

  app.post("/api/tools/:name", async (c) => {
    const name = c.req.param("name");
    if (!findTool(name)) return c.json({ error: `There is no tool called "${name}".` }, 404);
    return c.json({ result: runTool(budget, name, await c.req.json()) });
  });

  // Changes whenever this process or another one (the MCP server) writes the database.
  app.get("/api/changes", (c) => {
    const { total } = budget.get<{ total: number }>("SELECT total_changes() AS total")!;
    const { data_version } = budget.get<{ data_version: number }>("PRAGMA data_version")!;
    return c.json({ version: `${total}:${data_version}` });
  });

  app.get("/api/export", (c) => {
    c.header("Content-Disposition", `attachment; filename="budget-buddy-${budget.today()}.json"`);
    return c.json(budget.exportAll());
  });

  app.post("/api/reset", async (c) => {
    const { confirm } = (await c.req.json()) as { confirm?: unknown };
    if (confirm !== "ERASE") throw new UserError('To erase everything, send { "confirm": "ERASE" }.');
    budget.eraseAll();
    return c.json({ ok: true });
  });

  const integrations = platform.integrations;
  if (integrations) {
    app.get("/api/integrations", (c) => c.json(integrations.info()));
    app.post("/api/integrations/claude-desktop", (c) => c.json(integrations.install()));
  }

  app.route("/api", aiRoutes(budget, platform));

  app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));
  return app;
}
