import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";
import { GUIDES, RANGES } from "../src/data.ts";

const BASE = "https://trc-mcp.test";
let id = 1;
async function rpc(method: string, params: Record<string, unknown> = {}, accept = "application/json, text/event-stream") {
  const res = await worker.fetch(new Request(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: accept }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) }));
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  return { res, body: await res.json() as any };
}
const call = async (name: string, args: Record<string, unknown>) => (await rpc("tools/call", { name, arguments: args })).body.result;

test("initialize negotiates protocol and advertises capabilities", async () => {
  const { res, body } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(res.status, 200);
  assert.equal(body.result.protocolVersion, "2025-06-18");
  assert.equal(body.result.serverInfo.name, "texas-repair-costs");
  assert.ok(body.result.capabilities.tools && body.result.capabilities.resources && body.result.capabilities.prompts);
  const old = await rpc("initialize", { protocolVersion: "2024-11-05" });
  assert.equal(old.body.result.protocolVersion, "2024-11-05");
  const unknown = await rpc("initialize", { protocolVersion: "1999-01-01" });
  assert.equal(unknown.body.result.protocolVersion, "2025-06-18");
});

test("notifications get 202 with no body; ping works; unknown method errors", async () => {
  const r = await worker.fetch(new Request(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }));
  assert.equal(r.status, 202);
  assert.deepEqual((await rpc("ping")).body.result, {});
  assert.equal((await rpc("nope/x")).body.error.code, -32601);
  const bad = await worker.fetch(new Request(BASE + "/mcp", { method: "POST", body: "{not json" }));
  assert.equal((await bad.json() as any).error.code, -32700);
});

test("batch requests and SSE-only Accept are supported", async () => {
  const r = await worker.fetch(new Request(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]) }));
  const b = await r.json() as any[];
  assert.equal(b.length, 2);
  const sse = await worker.fetch(new Request(BASE + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping" }) }));
  assert.match(sse.headers.get("content-type")!, /text\/event-stream/);
  assert.match(await sse.text(), /^event: message\ndata: \{"jsonrpc":"2.0","id":9/);
});

test("CORS preflight and GET /mcp", async () => {
  const pre = await worker.fetch(new Request(BASE + "/mcp", { method: "OPTIONS" }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("access-control-allow-headers")!, /Mcp-Session-Id/);
  assert.equal((await worker.fetch(new Request(BASE + "/mcp"))).status, 405);
});

test("tools/list exposes 6 read-only tools with schemas", async () => {
  const { body } = await rpc("tools/list");
  const names = body.result.tools.map((t: any) => t.name).sort();
  assert.deepEqual(names, ["check_contractor_quote", "check_permit_and_contractor_checklist", "compare_texas_cities", "estimate_repair_cost", "list_supported_trades_and_cities", "search_guides"]);
  for (const t of body.result.tools) { assert.equal(t.inputSchema.type, "object"); assert.equal(t.annotations.readOnlyHint, true); assert.ok(t.description.length > 40); }
});

test("list_supported_trades_and_cities matches the dataset", async () => {
  const r = await call("list_supported_trades_and_cities", {});
  assert.equal(r.isError, false);
  const sc = r.structuredContent;
  assert.ok(sc.cities.includes("Dallas") && sc.cities.includes("El Paso"));
  const roof = sc.trades.find((t: any) => t.trade === "roof-repair");
  assert.ok(roof.cities.length >= 20 && roof.quote_check_supported);
  for (const t of sc.trades) for (const c of t.cities) assert.match(c.url, /^https:\/\/texasrepaircosts\.com\//);
});

test("estimate_repair_cost returns the published Dallas roof figures with sources", async () => {
  const r = await call("estimate_repair_cost", { trade: "roof", city: "Dallas, TX" });
  const sc = r.structuredContent;
  const g = GUIDES.find((x) => x.slug === "roof-repair-cost-dallas-tx")!;
  assert.equal(sc.city, "Dallas");
  assert.deepEqual(sc.headline, g.headline);
  assert.equal(sc.citation.url, "https://texasrepaircosts.com/roof-repair-cost-dallas-tx");
  assert.ok(sc.citation.sources.length >= 3 && sc.citation.sources.every((s: any) => /^https?:\/\//.test(s.url)));
  assert.equal(sc.usual_range.low, (RANGES.rfr.Dallas as any).lo);
});

test("estimate_repair_cost scope filter and statewide fallback", async () => {
  const r = await call("estimate_repair_cost", { trade: "ac repair", city: "Houston", scope: "compressor" });
  assert.ok(r.structuredContent.scope_matched);
  assert.match(r.structuredContent.line_items[0].item, /compressor/i);
  const f = await call("estimate_repair_cost", { trade: "termite treatment", city: "Dallas" });
  assert.equal(f.structuredContent.fallback_to_statewide, true);
  assert.equal(f.structuredContent.city, "Texas (statewide)");
});

test("compare_texas_cities ranks cheapest to priciest", async () => {
  const r = await call("compare_texas_cities", { trade: "foundation repair" });
  const ranked = r.structuredContent.ranked;
  assert.ok(ranked.length >= 10);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i].midpoint >= ranked[i - 1].midpoint);
  const some = await call("compare_texas_cities", { trade: "roof repair", cities: ["Dallas", "Houston", "Atlantis"] });
  assert.equal(some.isError, true); // unknown city is rejected, not guessed
  const two = await call("compare_texas_cities", { trade: "roof repair", cities: ["Dallas", "Houston"] });
  assert.deepEqual(two.structuredContent.ranked.map((x: any) => x.city).sort(), ["Dallas", "Houston"]);
});

test("check_contractor_quote mirrors texasrepaircosts.com/quote-check rules", async () => {
  const d = RANGES.rfr.Dallas as any; // lo 262, hi 1081, top 4000
  const v = async (amt: number) => (await call("check_contractor_quote", { trade: "roof repair", city: "Dallas", quote_amount: amt })).structuredContent;
  assert.equal((await v(d.lo - 1)).verdict, "LOW");
  assert.equal((await v(d.lo)).verdict, "TYPICAL");
  assert.equal((await v(d.hi)).verdict, "TYPICAL");
  const high = await v(d.hi + 1); assert.equal(high.verdict, "HIGH"); assert.equal(high.above_highest_published, false);
  const way = await v(d.top + 1); assert.equal(way.above_highest_published, true);
  assert.ok(high.questions_to_ask.length >= 8);
  const sw = await call("check_contractor_quote", { trade: "ac repair", city: "Tyler", quote_amount: 400 });
  assert.match(sw.structuredContent.basis, /Texas-wide/);
  const item = await call("check_contractor_quote", { trade: "foundation repair", city: "Houston", quote_amount: 900, scope: "crack repair" });
  assert.match(item.structuredContent.basis, /Crack repair/);
  assert.equal(item.structuredContent.verdict, "TYPICAL");
  const bad = await call("check_contractor_quote", { trade: "roof repair", quote_amount: -5 });
  assert.equal(bad.isError, true);
});

test("check_permit_and_contractor_checklist returns cited city rule and Texas checklist", async () => {
  const r = await call("check_permit_and_contractor_checklist", { trade: "roof repair", city: "Dallas" });
  const sc = r.structuredContent;
  assert.match(sc.permit.text, /\$500/);
  const heads = sc.contractor_checklist.sections.map((s: any) => s.heading);
  assert.ok(heads.includes("Texas red flags") && heads.includes("Questions to ask every contractor"));
  assert.ok(sc.contractor_checklist.sources.length >= 5);
});

test("search_guides finds hail guides; bad input is a tool error", async () => {
  const r = await call("search_guides", { query: "hail" });
  assert.ok(r.structuredContent.results.some((x: any) => /hail/i.test(x.title)));
  assert.equal((await call("estimate_repair_cost", { trade: "spaceship repair" })).isError, true);
  assert.equal((await rpc("tools/call", { name: "nope", arguments: {} })).body.error.code, -32602);
});

test("resources and prompts", async () => {
  const list = (await rpc("resources/list")).body.result.resources;
  assert.equal(list.length, GUIDES.length + 2);
  const read = (await rpc("resources/read", { uri: "trc://guide/foundation-repair-cost-houston-tx" })).body.result;
  assert.equal(JSON.parse(read.contents[0].text).city, "Houston");
  assert.equal((await rpc("resources/read", { uri: "trc://guide/nope" })).body.error.code, -32002);
  assert.ok((await rpc("resources/templates/list")).body.result.resourceTemplates.length);
  const p = (await rpc("prompts/get", { name: "review_contractor_quote", arguments: { trade: "roof repair", quote_amount: "2400", city: "Dallas" } })).body.result;
  assert.match(p.messages[0].content.text, /\$2400/);
});

test("landing page, health and server card", async () => {
  const page = await worker.fetch(new Request(BASE + "/"));
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.ok(html.includes(BASE + "/mcp") && !html.includes("__ORIGIN__"));
  const h = await (await worker.fetch(new Request(BASE + "/health"))).json() as any;
  assert.equal(h.ok, true); assert.equal(h.tools, 6);
  const card = await (await worker.fetch(new Request(BASE + "/.well-known/mcp.json"))).json() as any;
  assert.equal(card.transport.url, BASE + "/mcp");
});

test("dataset integrity: every guide is cited and every range is ordered", () => {
  assert.ok(GUIDES.length >= 80);
  for (const g of GUIDES) {
    assert.match(g.url, /^https:\/\/texasrepaircosts\.com\//);
    assert.ok(g.sources.length > 0, g.slug + " has sources");
    if (g.headline?.range) assert.ok(g.headline.range[0] <= g.headline.range[1], g.slug);
  }
  for (const job of Object.values(RANGES)) for (const [k, r] of Object.entries(job)) if (typeof r === "object") assert.ok(r.lo <= r.hi && r.hi <= r.top, k);
});
