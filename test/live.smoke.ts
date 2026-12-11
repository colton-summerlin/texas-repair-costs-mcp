// Smoke test against the deployed Worker: MCP_URL=https://.../mcp node --test test/live.smoke.ts
import { test } from "node:test";
import assert from "node:assert/strict";
const URL_ = process.env.MCP_URL ?? "https://trc-mcp.colton-984.workers.dev/mcp";
const rpc = async (method: string, params = {}) => (await (await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as any;
test("live initialize + tools/list + tools/call", async () => {
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "texas-repair-costs");
  assert.equal((await rpc("tools/list")).result.tools.length, 6);
  for (const [name, args] of [["list_supported_trades_and_cities", {}], ["estimate_repair_cost", { trade: "roof repair", city: "Houston" }], ["compare_texas_cities", { trade: "ac repair" }], ["check_contractor_quote", { trade: "foundation repair", city: "Dallas", quote_amount: 6000 }], ["check_permit_and_contractor_checklist", { trade: "roof repair", city: "Dallas" }], ["search_guides", { query: "slab leak" }]] as const) {
    const r = await rpc("tools/call", { name, arguments: args });
    assert.equal(r.result.isError, false, name);
  }
});
