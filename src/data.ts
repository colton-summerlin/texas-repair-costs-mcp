// Verified Texas Repair Costs data, extracted from the live published guides at
// https://texasrepaircosts.com (see extract.py). Nothing here is invented: every
// figure is copied from a published page and keeps its [n] citation.
import dataset from "./data/trc-dataset.json" with { type: "json" };
import ranges from "./data/quote-check-ranges.json" with { type: "json" };
import questions from "./data/quote-questions.json" with { type: "json" };
import checklist from "./data/contractor-checklist.json" with { type: "json" };

export const SITE = "https://texasrepaircosts.com";

export interface Source { n: number; title: string; url: string }
export interface Row { item: string; cost: string; range: [number, number] | null }
export interface Guide {
  slug: string; url: string; trade: string; city: string; city_slug: string; lang: string;
  title: string; summary: string; date_modified: string | null;
  headline: { label: string; value: string; note: string; typical: number | null; range: [number, number] | null } | null;
  price_table: Row[]; permit: { heading: string; text: string } | null; sources: Source[];
}
export interface QRange { lo: number; hi: number; top: number; pg: string; note: string; tx?: number }
interface QJob { name: string; svc: string; any: QRange; [city: string]: QRange | string }

export const GUIDES = (dataset as { guides: Guide[] }).guides.filter((g) => g.lang === "en");
export const DATASET_META = { name: dataset.name, source: dataset.source, extracted: dataset.extracted, method: dataset.method };
export const RANGES = ranges as unknown as Record<string, QJob>;
export const QUESTIONS = questions as Record<string, string[]>;
export const CHECKLIST = {
  ...checklist,
  sections: checklist.sections.filter((s) => !/^Related/i.test(s.heading)),
};

/** Quote-check job keys used by texasrepaircosts.com/quote-check, mapped to guide trades. */
export const QUOTE_JOBS: Record<string, string> = {
  "ac-repair": "acr", "ac-replacement": "acx", "roof-repair": "rfr", "roof-replacement": "rfx", "foundation-repair": "fdn",
};

export const STATEWIDE = "Texas (statewide)";
export const TRADES = [...new Set(GUIDES.map((g) => g.trade))].sort();
export const CITIES = [...new Set(GUIDES.map((g) => g.city).filter((c) => c !== STATEWIDE))].sort();

const TRADE_ALIASES: Record<string, string> = {
  roof: "roof-repair", roofing: "roof-repair", "roof-leak": "roof-repair", "new-roof": "roof-replacement", reroof: "roof-replacement",
  ac: "ac-repair", hvac: "ac-repair", "air-conditioning": "ac-repair", "air-conditioner": "ac-repair", "ac-unit": "ac-repair",
  "new-ac": "ac-replacement", "hvac-replacement": "ac-replacement", "ac-system-replacement": "ac-replacement",
  foundation: "foundation-repair", slab: "foundation-repair", "water-heater": "water-heater-replacement",
  "slab-leak": "slab-leak-repair", "burst-pipe": "burst-pipe-repair", repipe: "whole-house-repipe",
  "sewer-line": "sewer-line-replacement", sewer: "sewer-line-replacement", heating: "heating-repair", furnace: "heating-repair",
  "electrical-panel": "electrical-panel-upgrade", "panel-upgrade": "electrical-panel-upgrade", generator: "standby-generator-installation",
  "mini-split": "mini-split-installation", gutters: "gutter-installation", gutter: "gutter-installation", fence: "fence-replacement",
  termites: "termite-treatment", termite: "termite-treatment", septic: "septic-system", sprinklers: "sprinkler-system",
  "garage-door": "garage-door-spring-opener-repair", "gas-line": "gas-line-repair", "water-softener": "water-softener",
  hail: "hail-damage-roof-repair", "flat-roof": "flat-roof-repair", "emergency-roof": "emergency-roof-repair",
};

const slugify = (s: string) => s.toLowerCase().trim().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function resolveTrade(input: string): string | null {
  const s = slugify(input).replace(/-(cost|costs|price|prices)$/, "");
  if (TRADES.includes(s)) return s;
  if (TRADE_ALIASES[s]) return TRADE_ALIASES[s];
  if (TRADES.includes(s + "-repair")) return s + "-repair";
  const hit = TRADES.find((t) => t.startsWith(s)) ?? TRADES.find((t) => t.includes(s));
  return hit ?? null;
}

const cityKey = (s: string) => s.toLowerCase().replace(/\/\s*rgv/, "").replace(/[^a-z]/g, "");
const CITY_ALIASES: Record<string, string> = {
  dfw: "Dallas", spi: "South Padre Island", rgv: "South Padre Island", riograndevalley: "South Padre Island",
  midland: "Midland–Odessa", odessa: "Midland–Odessa", sa: "San Antonio", satx: "San Antonio", htown: "Houston",
  ep: "El Paso", ftworth: "Fort Worth", corpus: "Corpus Christi",
};
export function resolveCity(input?: string | null): string | null {
  if (!input) return null;
  const k = cityKey(input.replace(/,?\s*(tx|texas)$/i, ""));
  if (!k || k === "texas" || k === "statewide" || k === "tx") return STATEWIDE;
  if (CITY_ALIASES[k]) return CITY_ALIASES[k];
  return CITIES.find((c) => cityKey(c) === k) ?? CITIES.find((c) => cityKey(c).startsWith(k)) ?? null;
}

export function findGuide(trade: string, city: string | null): { guide: Guide | null; fallback: boolean } {
  if (city && city !== STATEWIDE) {
    const g = GUIDES.find((x) => x.trade === trade && x.city === city);
    if (g) return { guide: g, fallback: false };
  }
  const sw = GUIDES.find((x) => x.trade === trade && x.city === STATEWIDE) ?? null;
  return { guide: sw, fallback: !!city && city !== STATEWIDE };
}

/** The quote-check range for a trade + city, exactly as used on texasrepaircosts.com/quote-check. */
export function quoteRange(trade: string, city: string | null): { range: QRange; cityLevel: boolean } | null {
  const job = QUOTE_JOBS[trade];
  if (!job) return null;
  const j = RANGES[job];
  if (city && city !== STATEWIDE) {
    const key = Object.keys(j).find((k) => !["name", "svc", "any"].includes(k) && cityKey(k) === cityKey(city));
    if (key) return { range: j[key] as QRange, cityLevel: true };
  }
  return { range: j.any, cityLevel: false };
}

export function matchRows(rows: Row[], scope?: string): Row[] {
  if (!scope) return rows;
  const words = scope.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["the", "and", "for", "repair", "cost", "replace"].includes(w));
  if (!words.length) return rows;
  const scored = rows.map((r) => {
    const hay = (r.item + " " + r.cost).toLowerCase();
    return { r, s: words.reduce((n, w) => n + (r.item.toLowerCase().includes(w) ? 2 : hay.includes(w.replace(/s$/, "")) ? 1 : 0), 0) };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  return scored.map((x) => x.r);
}

export const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
