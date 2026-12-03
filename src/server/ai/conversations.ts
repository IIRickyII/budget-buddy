import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { ChatTurn } from "../../shared/api.ts";
import type { Budget } from "../budget.ts";
import { summarizeTool } from "./summaries.ts";

// One running conversation, stored verbatim (thinking, advisor and server-tool
// blocks included) so Claude sees exactly what it produced.

export interface Conversation {
  id: number;
  messages: BetaMessageParam[];
  /** Characters of stored JSON. */
  size: number;
}

/**
 * Past this size Buddy asks for a new chat: every turn sends the whole conversation to Claude, and the
 * budget file that syncs between devices carries it.
 */
export const MAX_CONVERSATION_CHARS = 1_000_000;

/** Starts a new chat. Earlier chats can't be opened again, so they are deleted instead of piling up in the budget file. */
export function newConversation(budget: Budget): number {
  budget.run("DELETE FROM conversations");
  return Number(budget.run("INSERT INTO conversations (messages) VALUES ('[]')").lastInsertRowid);
}

export function loadConversation(budget: Budget): Conversation {
  const row = budget.get<{ id: number; messages: string }>("SELECT id, messages FROM conversations ORDER BY id DESC LIMIT 1");
  if (!row) return { id: newConversation(budget), messages: [], size: 2 };
  return { id: row.id, messages: JSON.parse(row.messages) as BetaMessageParam[], size: row.messages.length };
}

export function saveConversation(budget: Budget, id: number, messages: BetaMessageParam[]): void {
  budget.run("UPDATE conversations SET messages = ?, updated_at = datetime('now') WHERE id = ?", JSON.stringify(messages), id);
}

const CONTEXT_PREFIX = /^\[Context:[^\]]*\]\n(?:\[Memory:[^\]]*\]\n)?\n/;

/**
 * Volatile facts go at the start of the user's turn so the system prompt and tools stay cacheable:
 * the date, the month on screen, the currency, and everything the user asked Buddy to remember.
 */
export function withContext(budget: Budget, message: string, month?: string): string {
  const { currency, locale } = budget.getSettings();
  const memories = budget.listMemories();
  // Brackets and line breaks would end the block early, so they are swapped out.
  const memory = memories.length ? memories.map((m) => `#${m.id} ${m.text.replace(/[\[\]\n]/g, " ")}`).join(" | ") : "nothing saved yet";
  return `[Context: today is ${budget.today()}; the user is viewing ${month ?? budget.currentMonth()}; currency ${currency}, locale ${locale}]\n[Memory: ${memory}]\n\n${message}`;
}

type Block = { type: string; [key: string]: unknown };
const blocks = (m: BetaMessageParam): Block[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as unknown as Block[]));

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map((b) => (b as Block).text ?? "").join("") : "";
}

/** The conversation as display turns: context prefix removed, tool calls folded into the assistant turn, tool results hidden. */
export function toTurns(messages: BetaMessageParam[]): ChatTurn[] {
  const results = new Map<string, { text: string; ok: boolean }>();
  for (const m of messages) {
    if (m.role !== "user") continue;
    for (const b of blocks(m)) if (b.type === "tool_result") results.set(String(b.tool_use_id), { text: resultText(b.content), ok: !b.is_error });
  }
  const turns: ChatTurn[] = [];
  for (const m of messages) {
    const bs = blocks(m);
    if (m.role === "user") {
      const text = bs.filter((b) => b.type === "text").map((b) => String(b.text)).join("\n").replace(CONTEXT_PREFIX, "");
      if (text) turns.push({ role: "user", text, tools: [] });
      continue;
    }
    let turn = turns.at(-1);
    if (turn?.role !== "assistant") turns.push((turn = { role: "assistant", text: "", tools: [] }));
    for (const b of bs) {
      if (b.type === "text" && b.text) turn.text += (turn.text ? "\n\n" : "") + String(b.text);
      else if (b.type === "tool_use") {
        const r = results.get(String(b.id));
        let output: unknown = r?.text;
        try {
          output = r && r.ok ? JSON.parse(r.text) : r?.text;
        } catch {
          // plain text result (research_web)
        }
        const ok = r?.ok ?? false;
        turn.tools.push({ name: String(b.name), summary: summarizeTool(String(b.name), b.input, output, ok), ok });
      }
    }
  }
  return turns.filter((t) => t.text || t.tools.length);
}
