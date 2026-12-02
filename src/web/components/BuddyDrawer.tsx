import { useEffect, useRef, useState } from "react";
import type { ChatEvent, ChatTurn } from "../../shared/api.ts";
import { api, errorText, failure, send as sendApi } from "../api.ts";
import { useApp } from "../app-state.tsx";
import { RichText } from "./ui.tsx";

interface Chip {
  id: string;
  name: string;
  summary: string;
  status: "running" | "done" | "error";
}
interface Msg {
  role: "user" | "assistant";
  text: string;
  tools: Chip[];
  error?: string;
}

const SUGGESTIONS = ["How am I doing this month?", "Plan next month for me", "Where can I cut back?", "I spent 450 on groceries today"];

const fromTurn = (t: ChatTurn, i: number): Msg => ({
  role: t.role,
  text: t.text,
  tools: t.tools.map((x, j) => ({ id: `${i}-${j}`, name: x.name, summary: x.summary, status: x.ok ? "done" : "error" })),
});

export function BuddyDrawer() {
  const { buddyOpen, setBuddyOpen, state, month, bump } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const connected = state?.claude.connected ?? false;

  // On open: remember who opened it, load the conversation, move focus in. On close: give focus back.
  useEffect(() => {
    if (!buddyOpen) return;
    opener.current = document.activeElement;
    api<{ turns: ChatTurn[] }>("GET", "/api/chat").then(
      (r) => setMsgs((cur) => (cur.length ? cur : r.turns.map(fromTurn))),
      () => undefined,
    );
    const t = setTimeout(() => (input.current ?? panel.current)?.focus(), 0);
    // Escape closes the drawer wherever focus is (a clicked suggestion leaves focus on the page).
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBuddyOpen(false);
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("keydown", onEscape);
      clearTimeout(t);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [buddyOpen]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [msgs]);

  const patchLast = (fn: (m: Msg) => Msg) => setMsgs((cur) => cur.map((m, i) => (i === cur.length - 1 ? fn(m) : m)));

  const onEvent = (ev: ChatEvent) => {
    if (ev.type === "text") patchLast((m) => ({ ...m, text: m.text + ev.text }));
    else if (ev.type === "tool") {
      patchLast((m) => {
        const chip: Chip = { id: ev.id, name: ev.name, summary: ev.summary, status: ev.status };
        return { ...m, tools: m.tools.some((c) => c.id === ev.id) ? m.tools.map((c) => (c.id === ev.id ? chip : c)) : [...m.tools, chip] };
      });
      if (ev.status !== "running") bump();
    } else if (ev.type === "error") patchLast((m) => ({ ...m, error: ev.message }));
    else bump();
  };

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || streaming) return;
    setDraft("");
    setStreaming(true);
    setMsgs((cur) => [...cur, { role: "user", text: message, tools: [] }, { role: "assistant", text: "", tools: [] }]);
    try {
      const res = await sendApi("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, month }),
      });
      if (!res.ok) throw await failure(res);
      if (!res.body) throw new Error(`The server answered ${res.status}.`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          const data = block
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (!data) continue;
          try {
            onEvent(JSON.parse(data) as ChatEvent);
          } catch {
            // ignore a malformed event
          }
        }
      }
    } catch (e) {
      patchLast((m) => ({ ...m, error: errorText(e) }));
    } finally {
      setStreaming(false);
      bump();
    }
  };

  const newChat = async () => {
    try {
      await api("DELETE", "/api/chat");
      setMsgs([]);
    } catch (e) {
      patchLast((m) => ({ ...m, error: errorText(e) }));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], textarea:not([disabled])")];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!buddyOpen) return null;
  return (
    <div className="drawer-wrap" onKeyDown={onKeyDown}>
      <button className="scrim" aria-label="Close Buddy" onClick={() => setBuddyOpen(false)} tabIndex={-1} />
      <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="buddy-title" ref={panel} tabIndex={-1}>
        <div className="drawer-head">
          <h2 id="buddy-title">Buddy</h2>
          <button type="button" className="btn btn-secondary" onClick={newChat} disabled={streaming || !msgs.length}>New chat</button>
          <button type="button" className="btn btn-secondary" onClick={() => setBuddyOpen(false)}>Close</button>
        </div>
        {!connected ? (
          <div className="drawer-body">
            <p>Buddy needs Claude. There are two ways in.</p>
            <ul className="plain-list">
              <li>Add an API key in <a href="#/settings" onClick={() => setBuddyOpen(false)}>Settings</a> and chat here.</li>
              <li>Or use Budget Buddy from Claude Desktop through MCP. That needs no API key. <a href="#/settings" onClick={() => setBuddyOpen(false)}>Settings</a> has the setup.</li>
            </ul>
          </div>
        ) : (
          <>
            <div className="drawer-body" ref={log} role="log" aria-live="polite" aria-label="Conversation">
              {msgs.length === 0 ? (
                <div className="suggestions">
                  <p>Ask about your budget, or tell Buddy what you spent.</p>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="btn btn-secondary" onClick={() => void send(s)}>{s}</button>
                  ))}
                </div>
              ) : (
                msgs.map((m, i) => (
                  <div key={i} className={m.role === "user" ? "msg msg-user" : "msg msg-bot"}>
                    <p className="msg-who">{m.role === "user" ? "You" : "Buddy"}</p>
                    {m.tools.length ? (
                      <ul className="chips">
                        {m.tools.map((c) => (
                          <li key={c.id} className={`chip chip-${c.status}`}>
                            <span className="chip-state">{c.status === "running" ? "Running" : c.status === "done" ? "Done" : "Failed"}</span> {c.summary || c.name}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {m.text ? <RichText text={m.text} /> : m.role === "assistant" && streaming && i === msgs.length - 1 && !m.error ? <p className="muted">Thinking</p> : null}
                    {m.error ? <p className="notice notice-warn" role="alert">{m.error}</p> : null}
                  </div>
                ))
              )}
            </div>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send(draft);
              }}
            >
              <label htmlFor="buddy-input" className="sr-only">Message to Buddy</label>
              <textarea
                id="buddy-input"
                ref={input}
                rows={2}
                value={draft}
                placeholder="Ask Buddy"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
              />
              <button className="btn btn-primary" disabled={streaming || !draft.trim()}>Send message</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
