import {
  GUIDES, CITIES, TRADES, STATEWIDE, SITE, QUOTE_JOBS, QUESTIONS, CHECKLIST, DATASET_META,
  resolveTrade, resolveCity, findGuide, quoteRange, matchRows, money, type Guide,
} from "./data.ts";

export class ToolInputError extends Error {}

const DISCLAIMER = "Estimates only, not quotes or professional advice. Ranges come from the cited sources on Texas Repair Costs guides.";
const cite = (g: Guide) => ({ guide: g.title, url: g.url, last_updated: g.date_modified, sources: g.sources });

function needTrade(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new ToolInputError("`trade` is required, e.g. \"roof repair\", \"ac repair\" or \"foundation repair\".");
  const t = resolveTrade(v);
  if (!t) throw new ToolInputError(`Unknown trade "${v}". Supported trades: ${TRADES.join(", ")}.`);
  return t;
}
function optCity(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string") throw new ToolInputError("`city` must be a string.");
  const c = resolveCity(v);
  if (!c) throw new ToolInputError(`No Texas Repair Costs data for "${v}". Covered cities: ${CITIES.join(", ")} (or "Texas" for statewide).`);
  return c;
}

export interface ToolDef {
  name: string; title: string; description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
  run: (args: Record<string, unknown>) => { summary: string; data: Record<string, unknown> };
}

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const tradeProp = { type: "string", description: "Home repair trade, e.g. \"roof repair\", \"ac repair\", \"foundation repair\", \"roof replacement\", \"water heater replacement\". Call list_supported_trades_and_cities for all of them." };
const cityProp = { type: "string", description: "Texas city, e.g. \"Dallas\", \"Houston\", \"San Antonio\", \"El Paso\". Omit or use \"Texas\" for statewide." };

export const TOOLS: ToolDef[] = [
  {
    name: "list_supported_trades_and_cities",
    title: "List trades & cities",
    description: "Catalog of every trade and Texas city covered by the verified Texas Repair Costs dataset, with the source guide URL for each combination. Call this first to see what the other tools can answer.",
    inputSchema: { type: "object", properties: { trade: { ...tradeProp, description: "Optional: only list cities for this trade." } }, additionalProperties: false },
    annotations: { title: "List trades & cities", ...RO },
    run(args) {
      const only = args.trade ? needTrade(args.trade) : null;
      const trades = (only ? [only] : TRADES).map((t) => {
        const gs = GUIDES.filter((g) => g.trade === t);
        return {
          trade: t,
          statewide_guide: gs.find((g) => g.city === STATEWIDE)?.url ?? null,
          cities: gs.filter((g) => g.city !== STATEWIDE).map((g) => ({ city: g.city, url: g.url })),
          quote_check_supported: !!QUOTE_JOBS[t],
        };
      });
      return {
        summary: `${trades.length} trade(s), ${CITIES.length} Texas cities, ${GUIDES.length} cited guides (data extracted ${DATASET_META.extracted} from ${SITE}).`,
        data: { dataset: DATASET_META, cities: CITIES, trades },
      };
    },
  },
  {
    name: "estimate_repair_cost",
    title: "Estimate a repair cost",
    description: "Typical published 2026 cost for a home repair in a Texas city: the headline average and range, the line-item price table (optionally filtered by scope, e.g. \"capacitor\", \"pipe boot\", \"piers\"), and the cited sources. Falls back to the Texas statewide guide when a city has no local guide and says so.",
    inputSchema: { type: "object", properties: { trade: tradeProp, city: cityProp, scope: { type: "string", description: "Optional job detail to match line items, e.g. \"compressor\", \"flashing\", \"crack repair\"." } }, required: ["trade"], additionalProperties: false },
    annotations: { title: "Estimate a repair cost", ...RO },
    run(args) {
      const trade = needTrade(args.trade); const city = optCity(args.city);
      const { guide, fallback } = findGuide(trade, city);
      if (!guide) {
        const have = GUIDES.filter((g) => g.trade === trade).map((g) => g.city);
        throw new ToolInputError(`No ${trade} guide for ${city}. Available for ${trade}: ${have.join(", ")}.`);
      }
      const scope = typeof args.scope === "string" ? args.scope : undefined;
      const matched = matchRows(guide.price_table, scope);
      const rows = matched.length ? matched : guide.price_table;
      const qr = quoteRange(trade, guide.city === STATEWIDE ? null : guide.city);
      const h = guide.headline;
      const head = h ? `${h.label}: ${h.value}. ${h.note.replace(/ Source:.*$/, "")}` : `${guide.title}.`;
      return {
        summary: `${fallback ? `No ${city} guide for ${trade}; using the Texas statewide guide. ` : ""}${head}${scope && matched.length ? ` Matching line items for "${scope}": ${matched.slice(0, 3).map((r) => `${r.item}: ${r.cost}`).join(" | ")}` : ""}`,
        data: {
          trade, city: guide.city, requested_city: city, fallback_to_statewide: fallback,
          headline: h, usual_range: qr ? { low: qr.range.lo, high: qr.range.hi, highest_published: qr.range.top, note: qr.range.note, city_level: qr.cityLevel } : null,
          scope: scope ?? null, scope_matched: !!(scope && matched.length), line_items: rows,
          permit: guide.permit, citation: cite(guide), disclaimer: DISCLAIMER,
        },
      };
    },
  },
  {
    name: "compare_texas_cities",
    title: "Compare Texas cities",
    description: "Rank Texas cities from cheapest to most expensive for one repair trade, using each city guide's published typical price and range. Optionally limit to a list of cities.",
    inputSchema: { type: "object", properties: { trade: tradeProp, cities: { type: "array", items: { type: "string" }, description: "Optional list of cities to compare, e.g. [\"Dallas\",\"Houston\",\"El Paso\"]. Omit to compare every covered city." } }, required: ["trade"], additionalProperties: false },
    annotations: { title: "Compare Texas cities", ...RO },
    run(args) {
      const trade = needTrade(args.trade);
      let wanted: string[] | null = null;
      if (Array.isArray(args.cities) && args.cities.length) wanted = args.cities.map((c) => optCity(c)).filter((c): c is string => !!c && c !== STATEWIDE);
      const rows = GUIDES.filter((g) => g.trade === trade && g.city !== STATEWIDE && (!wanted || wanted.includes(g.city))).map((g) => {
        const qr = quoteRange(trade, g.city);
        const lo = qr?.cityLevel ? qr.range.lo : g.headline?.range?.[0] ?? null;
        const hi = qr?.cityLevel ? qr.range.hi : g.headline?.range?.[1] ?? null;
        const typical = g.headline?.typical ?? (lo != null && hi != null ? null : null);
        return { city: g.city, typical, low: lo, high: hi, midpoint: lo != null && hi != null ? Math.round((lo + hi) / 2) : typical, headline: g.headline ? `${g.headline.value} — ${g.headline.note.replace(/ Source:.*$/, "")}` : null, url: g.url };
      }).filter((r) => r.midpoint != null).sort((a, b) => (a.midpoint as number) - (b.midpoint as number));
      if (!rows.length) throw new ToolInputError(`No city-level ${trade} prices to compare${wanted ? ` for ${wanted.join(", ")}` : ""}. Try list_supported_trades_and_cities.`);
      const missing = wanted ? wanted.filter((c) => !rows.some((r) => r.city === c)) : [];
      const cheap = rows[0], dear = rows[rows.length - 1];
      return {
        summary: rows.length > 1
          ? `${trade} across ${rows.length} Texas cities: cheapest ${cheap.city} (${money(cheap.low ?? cheap.midpoint!)}–${money(cheap.high ?? cheap.midpoint!)}), priciest ${dear.city} (${money(dear.low ?? dear.midpoint!)}–${money(dear.high ?? dear.midpoint!)}).`
          : `${trade} in ${cheap.city}: ${cheap.headline}`,
        data: { trade, ranked: rows, cheapest: cheap.city, most_expensive: dear.city, cities_without_data: missing, basis: "Usual range = the city range used by texasrepaircosts.com/quote-check where published, otherwise the guide's headline 'most pay' range. Midpoint is used only for ranking.", disclaimer: DISCLAIMER },
      };
    },
  },
  {
    name: "check_contractor_quote",
    title: "Check a contractor quote",
    description: "Homeowner quote sanity-check: is a contractor's price LOW, TYPICAL or HIGH versus the published range for that repair in that Texas city? Uses the same ranges and rules as texasrepaircosts.com/quote-check and returns the questions to ask before signing.",
    inputSchema: { type: "object", properties: { trade: tradeProp, city: cityProp, quote_amount: { type: "number", exclusiveMinimum: 0, description: "The quoted price in US dollars." }, scope: { type: "string", description: "Optional line item, e.g. \"capacitor\" or \"compressor\", to compare against that item's range instead of the overall range." } }, required: ["trade", "quote_amount"], additionalProperties: false },
    annotations: { title: "Check a contractor quote", ...RO },
    run(args) {
      const trade = needTrade(args.trade); const city = optCity(args.city);
      const amt = Number(args.quote_amount);
      if (!(amt > 0)) throw new ToolInputError("`quote_amount` must be a positive number of dollars.");
      const { guide, fallback } = findGuide(trade, city);
      const scope = typeof args.scope === "string" ? args.scope : undefined;
      let lo: number | null = null, hi: number | null = null, top: number | null = null, basis = "", note = "", url = guide?.url ?? SITE + "/quote-check";
      const item = scope && guide ? matchRows(guide.price_table, scope).find((r) => r.range) : undefined;
      if (item) { [lo, hi] = item.range!; basis = `Line item "${item.item}" on ${guide!.title}`; note = item.cost; }
      else {
        const qr = quoteRange(trade, city);
        if (qr) { ({ lo, hi, top } = qr.range); basis = qr.cityLevel ? `${city} usual range from texasrepaircosts.com/quote-check` : "Texas-wide usual range from texasrepaircosts.com/quote-check (no city range published; city prices vary)"; note = qr.range.note; url = SITE + qr.range.pg; }
        else if (guide?.headline?.range) { [lo, hi] = guide.headline.range; basis = `Headline range on ${guide.title}${fallback ? " (statewide fallback)" : ""}`; note = guide.headline.note; }
      }
      if (lo == null || hi == null) throw new ToolInputError(`No published price range to check a ${trade} quote against${city ? ` in ${city}` : ""}. Try estimate_repair_cost for the line items.`);
      const verdict = amt < lo ? "LOW" : amt <= hi ? "TYPICAL" : "HIGH";
      const wayAbove = top != null && amt > top;
      const advice = verdict === "LOW" ? "A low price can be a great deal, or it can mean something is left out. Make sure the scope is complete and in writing."
        : verdict === "TYPICAL" ? "That's inside the published range. Still check the questions below."
        : wayAbove ? `That's above even the high end we've seen published (${money(top!)}). Ask for a line-by-line breakdown and get another quote.`
        : "That's above the usual range, though bigger or harder jobs can cost more. Ask what's driving the price.";
      const job = QUOTE_JOBS[trade];
      const qs = [...(job ? QUESTIONS[job] : []), ...QUESTIONS.common];
      return {
        summary: `${money(amt)} looks ${verdict} vs. ${money(lo)}–${money(hi)} (${basis}). ${advice}`,
        data: { trade, city: city ?? STATEWIDE, quote_amount: amt, verdict, above_highest_published: wayAbove, range: { low: lo, high: hi, highest_published: top }, basis, range_note: note, advice, questions_to_ask: qs, source_url: url, citation: guide ? cite(guide) : null, disclaimer: DISCLAIMER },
      };
    },
  },
  {
    name: "check_permit_and_contractor_checklist",
    title: "Permit rules & contractor checklist",
    description: "Texas permit notes for a repair (city rule when the guide publishes one) plus the Texas contractor checklist: who licenses which trade, questions to ask, red flags (e.g. deductible waivers are illegal in Texas) and what a fair written quote must include. All items cite Texas state or city sources.",
    inputSchema: { type: "object", properties: { trade: { ...tradeProp, description: "Optional trade to pull permit notes for." }, city: cityProp }, additionalProperties: false },
    annotations: { title: "Permit rules & contractor checklist", ...RO },
    run(args) {
      const trade = args.trade ? needTrade(args.trade) : null; const city = optCity(args.city);
      let permit: Record<string, unknown> | null = null;
      if (trade) {
        const { guide, fallback } = findGuide(trade, city);
        if (guide?.permit) permit = { ...guide.permit, from_guide: guide.title, url: guide.url, statewide_fallback: fallback, sources: guide.sources };
        else if (guide) permit = { heading: null, text: `The ${guide.title} guide does not publish a permit rule. Ask the contractor who pulls the permit and check with your city.`, url: guide.url };
      }
      return {
        summary: (permit?.text ? `${permit.heading ?? "Permit"}: ${String(permit.text).slice(0, 280)}${String(permit.text).length > 280 ? "…" : ""} ` : "") + `Checklist: ${CHECKLIST.sections.map((s) => s.heading).join("; ")}.`,
        data: { trade, city, permit, contractor_checklist: CHECKLIST, disclaimer: "General information, not legal or insurance advice." },
      };
    },
  },
  {
    name: "search_guides",
    title: "Search cost guides",
    description: "Keyword search across all Texas Repair Costs cost guides (titles, summaries and line items). Returns matching guides with their headline price and URL.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "e.g. \"hail\", \"slab leak houston\", \"swamp cooler\"." }, limit: { type: "integer", minimum: 1, maximum: 20, default: 8 } }, required: ["query"], additionalProperties: false },
    annotations: { title: "Search cost guides", ...RO },
    run(args) {
      if (typeof args.query !== "string" || !args.query.trim()) throw new ToolInputError("`query` is required.");
      const words = args.query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
      const limit = Math.min(20, Math.max(1, Number(args.limit) || 8));
      const hits = GUIDES.map((g) => {
        const title = (g.title + " " + g.city + " " + g.trade).toLowerCase(), body = (g.summary + " " + g.price_table.map((r) => r.item).join(" ")).toLowerCase();
        const s = words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
        return { g, s };
      }).filter((x) => x.s > 0 && words.every((w) => (x.g.title + x.g.summary + x.g.city + x.g.trade + x.g.price_table.map((r) => r.item + r.cost).join(" ")).toLowerCase().includes(w)))
        .sort((a, b) => b.s - a.s).slice(0, limit)
        .map(({ g }) => ({ title: g.title, trade: g.trade, city: g.city, headline: g.headline ? `${g.headline.value} — ${g.headline.note.replace(/ Source:.*$/, "")}` : null, summary: g.summary, url: g.url }));
      return { summary: hits.length ? `${hits.length} guide(s): ${hits.map((h) => h.title).join("; ")}` : `No guides match "${args.query}".`, data: { query: args.query, results: hits } };
    },
  },
];
