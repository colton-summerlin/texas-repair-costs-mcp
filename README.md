# Texas Repair Costs MCP

**Cited Texas home-repair prices, as tools for any AI agent.**

A live [Model Context Protocol](https://modelcontextprotocol.io) server (Streamable HTTP, on Cloudflare Workers) built on the verified data behind [texasrepaircosts.com](https://texasrepaircosts.com). An agent can estimate a repair, compare Texas cities, tell a homeowner whether a contractor quote is **LOW / TYPICAL / HIGH**, and pull permit rules and Texas contractor red flags. Every number comes from a published guide and keeps its source link.

- **Live playground:** https://trc-mcp.colton-984.workers.dev
- **MCP endpoint:** `https://trc-mcp.colton-984.workers.dev/mcp`
- Built for lablab.ai **Agent Stack 48**, track *Tools & Toolkits for AI Agents*

![Playground](docs/playground-desktop.png)

## Why

Homeowners ask chatbots "is $2,400 fair for a roof repair in Dallas?" and get made-up numbers. This server gives agents a grounded answer instead: published 2026 Texas ranges, the city's permit rule, the questions to ask before signing, and links to the sources, so the agent can cite them.

## Tools

| Tool | What it does |
|---|---|
| `list_supported_trades_and_cities` | Catalog of 28 trades × 23 Texas cities (91 cited guides), with guide URLs |
| `estimate_repair_cost` | Headline average + range, line-item price table (filter by `scope`, e.g. "compressor"), permit note, sources. Falls back to the statewide guide and says so |
| `compare_texas_cities` | Ranks cities cheapest → priciest for one trade |
| `check_contractor_quote` | LOW / TYPICAL / HIGH verdict vs. the local range (same rules as texasrepaircosts.com/quote-check), flags quotes above the highest published price, returns questions to ask |
| `check_permit_and_contractor_checklist` | City permit rule when published + Texas checklist (who licenses which trade, red flags such as illegal deductible waivers, what a fair written quote includes) |
| `search_guides` | Keyword search over all guides |

All tools are read-only (`readOnlyHint: true`) and return both human-readable text and `structuredContent`.

**Resources:** `trc://catalog`, `trc://checklist/texas-contractor`, and `trc://guide/{slug}` for each of the 91 guides. **Prompt:** `review_contractor_quote`.

## Connect

Cursor (or any Streamable HTTP client):
```json
{ "mcpServers": { "texas-repair-costs": { "url": "https://trc-mcp.colton-984.workers.dev/mcp" } } }
```
Claude Desktop:
```json
{ "mcpServers": { "texas-repair-costs": { "command": "npx", "args": ["-y", "mcp-remote", "https://trc-mcp.colton-984.workers.dev/mcp"] } } }
```
MCP Inspector: `npx @modelcontextprotocol/inspector` → Transport *Streamable HTTP* → URL above.

curl:
```bash
curl -s https://trc-mcp.colton-984.workers.dev/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_contractor_quote","arguments":{"trade":"roof repair","city":"Dallas","quote_amount":2400}}}'
```

## Architecture

```mermaid
flowchart LR
  A[AI agent<br/>Claude · Cursor · custom · playground] -- JSON-RPC 2.0 over HTTPS POST --> B[/mcp<br/>Cloudflare Worker/]
  B --> C{MCP dispatcher<br/>initialize · tools · resources · prompts}
  C --> D[6 read-only tools]
  C --> E[93 resources]
  D --> F[(Verified dataset<br/>91 cited guides<br/>quote-check ranges<br/>Texas checklist)]
  E --> F
  G[texasrepaircosts.com<br/>published guides] -. extract.py .-> F
```

- **Transport:** MCP Streamable HTTP, stateless. `POST /mcp` takes one message or a batch; JSON response by default, SSE framing if the client only accepts `text/event-stream`; notifications get `202`. `GET /mcp` returns `405` (no server-initiated stream), as the spec allows. CORS is open so browser inspectors work.
- **Protocol versions:** `2025-06-18`, `2025-03-26`, `2024-11-05` (negotiated).
- **No dependencies at runtime.** One ~400 KB Worker bundle with the dataset inlined, so a call never touches a database. It runs on the Workers free tier.
- **Data pipeline:** `extract.py` parses the live published guides (headline average, price table, permit section, numbered sources) into `src/data/trc-dataset.json`. Quote ranges and questions are copied from the site's own quote checker. No numbers are added by hand.

```
src/index.ts      routes: /, /mcp, /health, /.well-known/mcp.json
src/mcp.ts        JSON-RPC + MCP dispatcher
src/tools.ts      tool schemas and handlers
src/data.ts       dataset loading, trade/city resolution, matching
src/data/*.json   verified dataset
web/page.html     live playground (built into src/page.generated.ts)
test/             node:test suite + live smoke test
```

## Develop

```bash
npm install
npm test            # 15 tests: protocol, every tool, resources, prompts, dataset integrity
npm run typecheck
npm run build       # dist/worker.js
npx wrangler deploy # or any Workers deploy
MCP_URL=https://trc-mcp.colton-984.workers.dev/mcp npm run test:live
```

Requires Node 22.6+ (tests run TypeScript directly with type stripping).

## Data and disclaimer

Data extracted Dec 11, 2026 from [texasrepaircosts.com](https://texasrepaircosts.com). Figures are estimates from the cited sources, not quotes or professional, legal or insurance advice. The license covers the code. The dataset is © Texas Repair Costs and the cited publishers.

MIT License © 2026 Colton Summerlin
