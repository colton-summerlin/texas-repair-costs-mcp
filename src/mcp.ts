import { TOOLS, ToolInputError } from "./tools.ts";
import { GUIDES, CHECKLIST, DATASET_META, CITIES, TRADES, SITE } from "./data.ts";

export const SERVER_INFO = { name: "texas-repair-costs", title: "Texas Repair Costs MCP", version: "1.0.0", websiteUrl: SITE };
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Id = string | number | null;
interface Req { jsonrpc?: string; id?: Id; method?: unknown; params?: Record<string, unknown> }
export interface RpcResponse { jsonrpc: "2.0"; id: Id; result?: unknown; error?: { code: number; message: string; data?: unknown } }

class RpcError extends Error { code: number; constructor(code: number, msg: string) { super(msg); this.code = code; } }

const INSTRUCTIONS = "Grounded Texas home-repair pricing. Every number comes from a cited guide on texasrepaircosts.com. Start with list_supported_trades_and_cities, then estimate_repair_cost, compare_texas_cities, check_contractor_quote or check_permit_and_contractor_checklist. Always show the source URL to the user and say figures are estimates, not quotes.";

const RESOURCES = [
  { uri: "trc://catalog", name: "catalog", title: "Trades & cities catalog", description: "Every trade and Texas city covered, with guide URLs.", mimeType: "application/json" },
  { uri: "trc://checklist/texas-contractor", name: "texas-contractor-checklist", title: "Texas contractor checklist", description: "Licensing, questions, red flags and quote must-haves, with Texas sources.", mimeType: "application/json" },
  ...GUIDES.map((g) => ({ uri: `trc://guide/${g.slug}`, name: g.slug, title: g.title, description: g.summary, mimeType: "application/json" })),
];

const PROMPTS = [{
  name: "review_contractor_quote", title: "Review my contractor quote",
  description: "Walk a Texas homeowner through checking a repair quote with cited local prices.",
  arguments: [{ name: "trade", description: "e.g. roof repair", required: true }, { name: "city", description: "Texas city", required: false }, { name: "quote_amount", description: "Quoted price in USD", required: true }],
}];

function readResource(uri: string) {
  let body: unknown;
  if (uri === "trc://catalog") body = { dataset: DATASET_META, trades: TRADES, cities: CITIES, guides: GUIDES.map((g) => ({ slug: g.slug, trade: g.trade, city: g.city, url: g.url })) };
  else if (uri === "trc://checklist/texas-contractor") body = CHECKLIST;
  else if (uri.startsWith("trc://guide/")) body = GUIDES.find((g) => g.slug === uri.slice(12));
  if (!body) throw new RpcError(-32002, `Resource not found: ${uri}`);
  return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(body, null, 2) }] };
}

function callTool(params: Record<string, unknown>) {
  const tool = TOOLS.find((t) => t.name === params.name);
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(params.name)}`);
  const args = (params.arguments ?? {}) as Record<string, unknown>;
  if (typeof args !== "object" || Array.isArray(args)) throw new RpcError(-32602, "`arguments` must be an object");
  try {
    const { summary, data } = tool.run(args);
    return { content: [{ type: "text", text: summary }, { type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false };
  } catch (e) {
    if (e instanceof ToolInputError) return { content: [{ type: "text", text: e.message }], isError: true };
    throw e;
  }
}

function dispatch(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case "initialize": {
      const asked = String(params.protocolVersion ?? "");
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false }, prompts: { listChanged: false } },
        serverInfo: SERVER_INFO, instructions: INSTRUCTIONS,
      };
    }
    case "ping": return {};
    case "tools/list": return { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) };
    case "tools/call": return callTool(params);
    case "resources/list": return { resources: RESOURCES };
    case "resources/templates/list": return { resourceTemplates: [{ uriTemplate: "trc://guide/{slug}", name: "guide", title: "Cost guide by slug", description: "One cited guide, e.g. trc://guide/roof-repair-cost-dallas-tx", mimeType: "application/json" }] };
    case "resources/read": return readResource(String(params.uri ?? ""));
    case "prompts/list": return { prompts: PROMPTS };
    case "prompts/get": {
      if (params.name !== "review_contractor_quote") throw new RpcError(-32602, `Unknown prompt: ${String(params.name)}`);
      const a = (params.arguments ?? {}) as Record<string, string>;
      return { description: PROMPTS[0].description, messages: [{ role: "user", content: { type: "text", text: `I'm a Texas homeowner. I got a quote of $${a.quote_amount ?? "?"} for ${a.trade ?? "a repair"}${a.city ? ` in ${a.city}` : ""}. Use check_contractor_quote and estimate_repair_cost to tell me if it's low, typical or high, cite the sources, and give me the questions to ask before I sign.` } }] };
    }
    case "logging/setLevel": return {};
    default: throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

/** Handle one JSON-RPC message. Returns null for notifications. */
export function handleMessage(msg: Req): RpcResponse | null {
  const isNote = !msg || typeof msg !== "object" || !("id" in msg) || msg.id === undefined;
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNote && msg && typeof msg === "object" && "method" in msg ? null : { jsonrpc: "2.0", id: (msg as Req)?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (isNote) return null; // notifications/initialized, notifications/cancelled, ...
  try {
    const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;
    return { jsonrpc: "2.0", id: msg.id as Id, result: dispatch(msg.method, params) };
  } catch (e) {
    if (e instanceof RpcError) return { jsonrpc: "2.0", id: msg.id as Id, error: { code: e.code, message: e.message } };
    return { jsonrpc: "2.0", id: msg.id as Id, error: { code: -32603, message: "Internal error" } };
  }
}

/** Handle a raw request body (single message or batch). */
export function handleBody(text: string): RpcResponse | RpcResponse[] | null {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }; }
  if (Array.isArray(parsed)) {
    if (!parsed.length) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    const out = parsed.map((m) => handleMessage(m as Req)).filter((r): r is RpcResponse => r !== null);
    return out.length ? out : null;
  }
  return handleMessage(parsed as Req);
}
