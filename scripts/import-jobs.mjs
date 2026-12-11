#!/usr/bin/env node
/**
 * Feed a normalized job queue (see scripts/job-batch.mjs) into the running
 * job-agent dashboard via POST /api/harvest, board by board.
 *
 * Why this exists: the dashboard normally learns about jobs from the
 * extension scraping a logged-in board tab. A JSON batch that was harvested
 * elsewhere (Apify / a colleague / another machine) has no tab to scrape, so
 * this script posts it directly in the same shape the content script uses.
 *
 * The dashboard still enforces its own gates: a board that is not connected
 * answers 403, and a listing whose URL does not map to that board is dropped.
 * Both are reported here rather than worked around.
 *
 * Usage:
 *   node scripts/import-jobs.mjs [queue.json] [--base http://127.0.0.1:8357] [--dry]
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const baseIdx = args.indexOf("--base");
const base = baseIdx >= 0 ? args[baseIdx + 1] : "http://127.0.0.1:8357";
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--base") || "ai_jobs_queue.json";

const queue = JSON.parse(readFileSync(file, "utf8"));

/** board from a job URL — mirrors boardOf() in server.js */
function boardOf(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (/(^|\.)linkedin\.com$/.test(h)) return "linkedin";
    if (/(^|\.)indeed\.com$/.test(h)) return "indeed";
    if (/(^|\.)naukri\.com$/.test(h)) return "naukri";
    if (/(^|\.)foundit\.in$/.test(h)) return "foundit";
    if (/(^|\.)hirist\.(tech|com)$/.test(h)) return "hirist";
    if (/(^|\.)instahyre\.com$/.test(h)) return "instahyre";
    if (/(^|\.)wellfound\.com$/.test(h)) return "wellfound";
    if (/(^|\.)cutshort\.io$/.test(h)) return "cutshort";
    if (/(^|\.)tophire\.co$/.test(h)) return "tophire";
    if (/(^|\.)internshala\.com$/.test(h)) return "internshala";
    if (/(^|\.)unstop\.com$/.test(h)) return "unstop";
    if (/(^|\.)glassdoor\.(com|co\.in)$/.test(h)) return "glassdoor";
    if (/(^|\.)leetcode\.com$/.test(h)) return "leetcode";
    if (/(^|\.)geeksforgeeks\.org$/.test(h)) return "geeksforgeeks";
    if (/(^|\.)ambitionbox\.com$/.test(h)) return "ambitionbox";
    if (/(^|\.)hackerearth\.com$/.test(h)) return "hackerearth";
  } catch {}
  return "";
}

const groups = new Map();
for (const j of queue) {
  const b = j.board || boardOf(j.url);
  if (!b) { console.warn(`skip (unknown board): ${j.url}`); continue; }
  if (!groups.has(b)) groups.set(b, []);
  groups.get(b).push({
    title: j.title, company: j.company, location: j.location,
    url: j.url, listed: j.listed || "",
  });
}

const CHUNK = 80; // server clamps one POST to 80 listings
let exitCode = 0;

for (const [board, jobs] of groups) {
  let added = 0, skipped = 0, refused = "";
  for (let i = 0; i < jobs.length; i += CHUNK) {
    const batch = jobs.slice(i, i + CHUNK);
    if (dry) { added += batch.length; continue; }
    try {
      const res = await fetch(`${base}/api/harvest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ board, jobs: batch }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) { refused = body.error || "403"; exitCode = 2; break; }
      if (!res.ok) { refused = `HTTP ${res.status} ${body.error || ""}`.trim(); exitCode = 1; break; }
      added += Number(body.added) || 0;
      skipped += Number(body.skipped) || 0;
    } catch (e) {
      refused = `dashboard unreachable at ${base} — start it with: node job-agent-ui/server.js (${e.message})`;
      exitCode = 1;
      break;
    }
  }
  const verb = dry ? "would import" : "imported";
  let line = `${board.padEnd(13)} ${verb} ${String(added).padStart(3)} (${skipped} already known)`;
  if (refused) line += `\n              BLOCKED: ${refused}`;
  console.log(line);
}

if (dry) console.log(`\ndry run: ${queue.length} jobs across ${groups.size} boards would be posted to ${base}/api/harvest`);
process.exit(exitCode);
