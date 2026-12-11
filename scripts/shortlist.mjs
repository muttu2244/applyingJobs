#!/usr/bin/env node
/**
 * Rank the dashboard's harvested jobs (job-agent-ui/harvest.json) by the score
 * the server already computed, and print a shortlist for an apply run.
 *
 * Usage:
 *   node scripts/shortlist.mjs [n] [--board linkedin] [--city Bengaluru]
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const n = Number(args.find((a) => /^\d+$/.test(a))) || 10;
const board = args.includes("--board") ? args[args.indexOf("--board") + 1] : "";
const city = args.includes("--city") ? args[args.indexOf("--city") + 1] : "";

const file = "job-agent-ui/harvest.json";
const h = JSON.parse(readFileSync(file, "utf8"));
const rows = h.entries || [];

const num = (e) => Number(e.score ?? e.match ?? e.matchScore ?? 0) || 0;
const urlOf = (e) => e.job_detail_url || e.url || "";
const listed = (e) => e.job_listed || e.listed || "";
const loc = (e) => e.company_location || e.location || "";

let list = rows.filter((e) => {
  if (board && !urlOf(e).includes(board)) return false;
  if (city && !new RegExp(city, "i").test(loc(e))) return false;
  return true;
});

list.sort((a, b) => num(b) - num(a));

console.log(`${list.length} harvested jobs${board ? ` on ${board}` : ""}${city ? ` in ${city}` : ""}; top ${Math.min(n, list.length)}\n`);
list.slice(0, n).forEach((e, i) => {
  console.log(
    `${String(i + 1).padStart(2)}. [${String(num(e)).padStart(2)}] ${e.job_title}\n` +
    `    ${e.company_name || "—"} · ${loc(e) || "?"} · ${listed(e) || "?"}\n` +
    `    ${urlOf(e)}`
  );
});

// machine-readable shortlist for the next step
const out = list.slice(0, n).map((e) => ({
  title: e.job_title, company: e.company_name, location: loc(e),
  listed: listed(e), score: num(e), url: urlOf(e),
}));
console.log(`\n${JSON.stringify(out, null, 2).split("\n").length} lines of JSON ready if you need it (pass a path to write one).`);
