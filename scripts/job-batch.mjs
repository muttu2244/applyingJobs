#!/usr/bin/env node
/**
 * Summarize / normalize a job batch JSON (e.g. ai_jobs_last24h.json) into
 * an application queue the job-agent dashboard can consume.
 *
 * Usage:
 *   node scripts/job-batch.mjs <input.json> [out.json]
 */
import { readFileSync, writeFileSync } from "node:fs";

const input = process.argv[2];
const out = process.argv[3];
if (!input) {
  console.error("usage: node scripts/job-batch.mjs <input.json> [out.json]");
  process.exit(1);
}

const raw = JSON.parse(readFileSync(input, "utf8"));
const jobs = Array.isArray(raw) ? raw : raw.jobs || [];

const norm = (s) => String(s || "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();

const byId = new Map();
const dupes = [];
for (const j of jobs) {
  const key = norm(j.title) + "|" + norm(j.company);
  const prev = byId.get(key);
  if (prev) {
    dupes.push({ kept: prev.url, dropped: j.url, title: j.title, company: j.company });
    // prefer the record with an absolute timestamp and a linkedin/indeed deep link
    continue;
  }
  byId.set(key, j);
}

const unique = [...byId.values()];
const byBoard = unique.reduce((acc, j) => {
  const b = j.board || "other";
  acc[b] = (acc[b] || 0) + 1;
  return acc;
}, {});

const cities = unique.reduce((acc, j) => {
  const c = String(j.location || "").split(",")[0].trim() || "(unspecified)";
  acc[c] = (acc[c] || 0) + 1;
  return acc;
}, {});

console.log(JSON.stringify({
  total: jobs.length,
  unique: unique.length,
  duplicatesRemoved: dupes.length,
  byBoard,
  topCities: Object.entries(cities).sort((a, b) => b[1] - a[1]).slice(0, 12),
  firstPosted: unique.map((j) => j.posted_at).sort()[0],
  lastPosted: unique.map((j) => j.posted_at).sort().slice(-1)[0],
}, null, 2));

if (out) {
  // normalized queue: shape the dashboard's /api/harvest expects
  const queue = unique.map((j, i) => ({
    id: j.id || `job-${i + 1}`,
    title: j.title,
    company: j.company,
    location: j.location,
    url: j.url,
    listed: j.posted_at,
    board: j.board,
  }));
  writeFileSync(out, JSON.stringify(queue, null, 2));
  console.log(`\nwrote ${queue.length} jobs -> ${out}`);
}
