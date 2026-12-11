import { handleBody, SERVER_INFO, PROTOCOL_VERSIONS } from "./mcp.ts";
import { TOOLS } from "./tools.ts";
import { GUIDES, CITIES, TRADES, DATASET_META } from "./data.ts";
import { renderPage } from "./page.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...extra } });

async function mcp(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET" || req.method === "DELETE") {
    // Stateless Streamable HTTP server: no server-initiated SSE stream and no sessions to delete.
    return json({ error: "Use POST with a JSON-RPC 2.0 body (MCP Streamable HTTP).", server: SERVER_INFO, protocolVersions: PROTOCOL_VERSIONS }, 405, { Allow: "POST, OPTIONS" });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
  const text = await req.text();
  if (text.length > 1_000_000) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, 413);
  const out = handleBody(text);
  if (out === null) return new Response(null, { status: 202, headers: CORS }); // only notifications
  const accept = req.headers.get("Accept") ?? "";
  if (accept.includes("text/event-stream") && !accept.includes("application/json")) {
    const msgs = Array.isArray(out) ? out : [out];
    const sse = msgs.map((m) => `event: message\ndata: ${JSON.stringify(m)}\n\n`).join("");
    return new Response(sse, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...CORS } });
  }
  return json(out);
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    if (p === "/mcp" || p === "/sse") return mcp(req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (p === "/") return new Response(renderPage(url.origin), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
    if (p === "/health") return json({ ok: true, server: SERVER_INFO, tools: TOOLS.length, guides: GUIDES.length, cities: CITIES.length, trades: TRADES.length });
    if (p === "/.well-known/mcp.json" || p === "/server.json")
      return json({ ...SERVER_INFO, description: "Cited Texas home-repair cost data for AI agents.", transport: { type: "streamable-http", url: url.origin + "/mcp" }, tools: TOOLS.map((t) => ({ name: t.name, description: t.description })), dataset: DATASET_META });
    return json({ error: "Not found", try: ["/", "/mcp", "/health", "/.well-known/mcp.json"] }, 404);
  },
};
