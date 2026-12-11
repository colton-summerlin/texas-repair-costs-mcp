# lablab.ai Agent Stack 48: submission kit

**Deadline:** Sun Dec 13, 2026, 17:00 CET = **9:00 AM MT**. Submit on the event page → Submit (logged-in lablab account).
**Track:** Tools & Toolkits for AI Agents. Optional extra track: Human+Tech Week ("Future of Work & Human Agency").
**Judging (25% each):** Application of technology · Presentation · Business value · Originality.

## Form fields (from the lablab submission schema)
| Field | Required | Value |
|---|---|---|
| Submission Title | yes | Texas Repair Costs MCP: Cited Repair Prices for AI Agents |
| Short Description | yes | see below |
| Long Description | yes | see below |
| Categories | yes | AI Agents / Tools / MCP (pick the closest options) |
| Event Tracks | no | Tools & Toolkits for AI Agents |
| Technologies Used | yes | Model Context Protocol (MCP), Cloudflare Workers, TypeScript, JSON-RPC 2.0, Streamable HTTP |
| Cover Image | no | docs/playground-desktop.png (or a 16:9 render) |
| **Video Presentation** | **yes** | NOT MADE YET. Script below |
| **Slide Presentation** | **yes** | NOT MADE YET. Outline below |
| GitHub Repository | yes | https://github.com/colton-summerlin/texas-repair-costs-mcp |
| Demo Application Platform | yes | Cloudflare Workers (web playground + MCP endpoint) |
| Demo Application URL | yes | https://trc-mcp.colton-984.workers.dev |
| Additional Information | no | MCP endpoint: https://trc-mcp.colton-984.workers.dev/mcp, no auth. Connect it from Cursor, Claude (mcp-remote) or MCP Inspector. |

## Title
Texas Repair Costs MCP: Cited Repair Prices for AI Agents

## Short description
An MCP server that gives any AI agent real, cited 2026 Texas home-repair prices. It can estimate a job, compare 23 cities, check whether a contractor quote is low, typical or high, and pull permit rules and red flags. It's live on Cloudflare Workers with a one-click playground.

## Long description
Homeowners now ask AI assistants "is $2,400 fair for a roof repair in Dallas?" Most models answer with confident, made-up numbers. Texas Repair Costs MCP fixes that by giving agents a grounded tool layer built on the verified data behind texasrepaircosts.com, a live consumer site with 90+ sourced cost guides.

**What agents get (6 read-only MCP tools):**
- `estimate_repair_cost`: the published average and range for a trade in a Texas city, plus line items ("compressor", "pipe boot", "piers"), the permit note and numbered sources.
- `compare_texas_cities`: ranks 23 Texas cities from cheapest to priciest for one trade.
- `check_contractor_quote`: a LOW / TYPICAL / HIGH verdict against the local range. It flags quotes above the highest published price and returns the questions to ask before signing. It uses the same rules as the site's public quote checker.
- `check_permit_and_contractor_checklist`: the city permit rule (e.g. Dallas re-roofing over $500 needs a permit) plus a Texas checklist: who licenses which trade, illegal deductible-waiver offers, what a fair written quote includes.
- `search_guides` and `list_supported_trades_and_cities` for discovery.
- 93 MCP resources (`trc://guide/{slug}`) and a `review_contractor_quote` prompt.

**Grounded by design:** every figure is parsed from a published guide and keeps its [n] citation and source URL. When a city has no local guide, the server falls back to the statewide figure and says so. It never guesses. Coverage: 28 trades, 23 cities, 91 guides.

**How it works:** a stateless MCP Streamable HTTP server (JSON-RPC 2.0, protocol versions 2024-11-05 through 2025-06-18, batch requests, SSE framing, open CORS) in one dependency-free TypeScript Cloudflare Worker with the dataset inlined. Responses take milliseconds on the free tier. The root URL is an interactive playground: judges can run every tool in the browser, see the raw JSON-RPC request and response, and copy a config for Cursor or Claude. A 15-test suite covers the protocol, every tool, resources, prompts and dataset integrity. It was also verified against the official MCP TypeScript SDK client.

**Business value:** Texas homeowners spend billions on roof, HVAC and foundation work every year, and storm season brings out bad quotes. Any home-services agent, insurer chatbot, real-estate assistant or contractor CRM can plug this in and give answers people can trust. The same pipeline extends to more states and trades, and to a paid API tier for high-volume agent traffic.

## 90-second demo video narration (no sound effects; quiet, modern music bed)
Shots are screen captures of https://trc-mcp.colton-984.workers.dev and Cursor/Claude.

1. **0:00–0:10 (hook, the playground hero).** "Ask an AI if twenty-four hundred dollars is fair for a roof repair in Dallas, and it'll give you a confident number. Usually a made-up one."
2. **0:10–0:22 (stats row, endpoint).** "Texas Repair Costs MCP gives any agent real, cited 2026 Texas repair prices: ninety-one sourced guides, twenty-three cities, twenty-eight trades. It's one MCP endpoint on Cloudflare Workers."
3. **0:22–0:40 (click preset "Is $2,400 fair…", HIGH verdict).** "Here's the quote check. Dallas roof repairs usually run two hundred sixty-two to about eleven hundred dollars, so this quote is high. The agent gets the reason, the questions to ask before signing, and the source."
4. **0:40–0:52 (compare cities preset).** "Compare cities: foundation repair ranked across seventeen Texas cities, cheapest to priciest."
5. **0:52–1:05 (permit preset, then the JSON-RPC panes).** "Permit rules and Texas red flags, like contractors offering to waive your insurance deductible, which is illegal here. Every response is plain JSON-RPC you can see right on the page."
6. **1:05–1:20 (Cursor or Claude with the server connected, asking the Dallas question in chat).** "Paste one line of config into Cursor or Claude, and your agent answers with cited local numbers instead of guesses."
7. **1:20–1:30 (GitHub README, URL card).** "Open source, tested, and live now. Texas Repair Costs MCP: grounded answers for the biggest checks homeowners write."

## Slide outline (6 slides)
1. Title: Texas Repair Costs MCP, plus the live URL
2. Problem: AI makes up repair prices, and homeowners overpay or get scammed after storms
3. Solution: 6 tools, a quote verdict example (Dallas $2,400 → HIGH), cited sources
4. Architecture: agent → /mcp (Streamable HTTP) → tools/resources → verified dataset ← texasrepaircosts.com
5. Proof: 15 tests passing, official SDK client verified, 91 guides / 23 cities / 28 trades, ms latency on the free tier
6. Business value and next steps: home-services agents, insurers, real estate; more states; API tier

## Verification (Dec 11, 2026, ~9:07 AM MT)
- `npm test`: 15/15 pass. `tsc --noEmit`: clean. Live smoke test: pass.
- The official `@modelcontextprotocol/sdk` StreamableHTTPClientTransport connected, listed 6 tools and 93 resources, and called `check_contractor_quote`.
