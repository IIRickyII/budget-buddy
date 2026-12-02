import http from "node:http";
import type { AddressInfo } from "node:net";

// A local stand-in for the Anthropic API. Tests queue one reply per /v1/messages
// call and read back what the real SDK sent.

export interface RecordedRequest {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}

export type Reply = { status: number; json: unknown } | { sse: string };
export type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };

const sseEvent = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const usage = { input_tokens: 10, output_tokens: 5 };

/** A streamed assistant message: the exact event sequence the API sends. */
export function streamReply(content: Block[], stopReason: "end_turn" | "tool_use" | "refusal" | "max_tokens"): Reply {
  let sse = sseEvent("message_start", {
    message: { id: "msg_mock", type: "message", role: "assistant", model: "mock", content: [], stop_reason: null, stop_sequence: null, usage },
  });
  content.forEach((b, index) => {
    if (b.type === "text") {
      sse += sseEvent("content_block_start", { index, content_block: { type: "text", text: "" } });
      sse += sseEvent("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
    } else {
      sse += sseEvent("content_block_start", { index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
      const json = JSON.stringify(b.input);
      const cut = Math.floor(json.length / 2);
      for (const partial_json of [json.slice(0, cut), json.slice(cut)]) sse += sseEvent("content_block_delta", { index, delta: { type: "input_json_delta", partial_json } });
    }
    sse += sseEvent("content_block_stop", { index });
  });
  sse += sseEvent("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 5 } });
  sse += sseEvent("message_stop", {});
  return { sse };
}

/** A non-streamed message whose only content is the given text (used for structured output). */
export function jsonReply(text: string, stopReason = "end_turn"): Reply {
  return {
    status: 200,
    json: { id: "msg_mock", type: "message", role: "assistant", model: "mock", content: [{ type: "text", text }], stop_reason: stopReason, stop_sequence: null, usage },
  };
}

export function errorReply(status: number, type: string, message: string): Reply {
  return { status, json: { type: "error", error: { type, message } } };
}

export async function startMock() {
  const requests: RecordedRequest[] = [];
  const queue: Reply[] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      requests.push({ path, headers: req.headers, body: raw ? JSON.parse(raw) : null });
      let reply: Reply | undefined;
      if (path === "/v1/models") {
        reply = (req.headers["x-api-key"] ?? req.headers.authorization) === "sk-good" || req.headers.authorization === "Bearer sk-good" ? { status: 200, json: { data: [], has_more: false, first_id: null, last_id: null } } : errorReply(401, "authentication_error", "invalid x-api-key");
      } else reply = queue.shift() ?? errorReply(500, "api_error", "mock has no reply queued");
      if ("sse" in reply) {
        res.writeHead(200, { "content-type": "text/event-stream" }).end(reply.sse);
      } else res.writeHead(reply.status, { "content-type": "application/json" }).end(JSON.stringify(reply.json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    /** Queue replies for the next /v1/messages calls, in order. */
    reply: (...replies: Reply[]) => void queue.push(...replies),
    messageCalls: () => requests.filter((r) => r.path === "/v1/messages"),
    close: () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))),
  };
}
