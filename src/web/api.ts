import type { ToolInput, ToolName, ToolOutput } from "../server/tools.ts";

export class ApiError extends Error {}

type Transport = (request: Request) => Promise<Response>;
let transport: Transport | null = null;

/** The GitHub Pages build runs the server inside the page (src/web/browser/server.ts) and plugs it in here. */
export function setTransport(local: Transport): void {
  transport = local;
}

/** fetch for /api: the network when a Node server is running, the in-page server on GitHub Pages. */
export function send(url: string, init?: RequestInit): Promise<Response> {
  return transport ? transport(new Request(new URL(url, location.href), init)) : fetch(url, init);
}

/** Turn a failed response into an error carrying the server's message. */
export async function failure(res: Response): Promise<Error> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) return new ApiError(data.error);
  } catch {
    // not JSON: fall through to the status
  }
  return new ApiError(`The server answered ${res.status}.`);
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const write = method !== "GET";
  const res = await send(url, {
    method,
    headers: write ? { "Content-Type": "application/json" } : undefined,
    body: write ? JSON.stringify(body ?? {}) : undefined,
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

export async function tool<N extends ToolName>(name: N, input: ToolInput<N>): Promise<ToolOutput<N>> {
  const { result } = await api<{ result: ToolOutput<N> }>("POST", `/api/tools/${name}`, input);
  return result;
}

/** Save a response body as a file the user downloads. */
export async function download(url: string, fallbackName: string): Promise<void> {
  const res = await send(url);
  if (!res.ok) throw await failure(res);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const href = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}
