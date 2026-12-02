import type Anthropic from "@anthropic-ai/sdk";
import { MODELS } from "../../shared/models.ts";

const SYSTEM = `You research current facts for a budgeting assistant (interest rates, prices, fees, rules). Search the web, then answer in at most 120 words, plainly, with the date or period each figure applies to. Do not give personal financial advice. If you cannot find a reliable answer, say so.`;

type Block = { type: string; text?: string; citations?: { url?: string; title?: string }[] | null; content?: unknown };

/** Haiku with web search: a short answer plus the source URLs. */
export async function researchWeb(client: Anthropic, question: string, signal?: AbortSignal | null): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  const text: string[] = [];
  const sources = new Set<string>();
  for (let turn = 0; turn < 4; turn++) {
    const res = await client.messages.create(
      {
        model: MODELS.quick,
        max_tokens: 2000,
        system: SYSTEM,
        messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
        output_config: { effort: "low" },
      },
      { signal },
    );
    for (const b of res.content as Block[]) {
      if (b.type === "text" && b.text) {
        text.push(b.text);
        for (const c of b.citations ?? []) if (c.url) sources.add(c.url);
      } else if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
        // An error arrives as an object, not a list; those are skipped.
        for (const r of b.content as { url?: string }[]) if (r.url) sources.add(r.url);
      }
    }
    if (res.stop_reason === "refusal") return "The search was declined, so there is no answer to report.";
    if (res.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
  }
  const answer = text.join("").trim();
  if (!answer) return "The web search returned nothing usable.";
  return sources.size ? `${answer}\n\nSources:\n${[...sources].slice(0, 5).map((u) => `- ${u}`).join("\n")}` : answer;
}
