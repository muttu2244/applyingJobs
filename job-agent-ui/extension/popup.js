/* Popup — the matched jobs and the two fill buttons. Nothing else.
 *
 * A submission made from this popup is reported to the dashboard here (see
 * reportApplied): without that POST the form was filled, the dashboard never
 * heard about it, and the applied job stayed on the list.
 *
 * The board list, "Fetch all jobs" and "Apply to approved" belong to the
 * dashboard. Copies of them here meant a second, stale list in the toolbar:
 * every board, and jobs that were already applied to or long gone. The
 * extension now shows only what it is for:
 *   1. the jobs the dashboard serves right now (an applied job leaves that
 *      list in the same moment the dashboard records the submission, and a
 *      new fetch can never bring it back), and
 *   2. Fill & submit / Fill only on the job page in front of you.
 *
 * All data comes from the local dashboard (/api/bootstrap); the extension has
 * host permission for it, so no page CSP can block this read.
 */
"use strict";

const BASE = "http://127.0.0.1:8357";
const MAX_CARDS = 12;

const go = document.getElementById("go");
const fillOnly = document.getElementById("fillonly");
const autoToggle = document.getElementById("autopilot");
const out = document.getElementById("out");
const statusEl = document.getElementById("status");
const jobsEl = document.getElementById("jobs");

const say = (html) => { out.innerHTML = html; };
const ver = (() => {
  try { return chrome.runtime.getManifest().version; } catch { return ""; }
})();
document.getElementById("ver").textContent = ver ? `v${ver}` : "";

let data = null;      // last /api/bootstrap
let offline = false;

/* ---------- dashboard API ---------- */
async function api(path, opts) {
  try {
    const r = await fetch(BASE + path, Object.assign({ cache: "no-store" }, opts || {}));
    if (!r.ok) return { error: `dashboard said ${r.status}` };
    return await r.json();
  } catch {
    return null;      // dashboard not running
  }
}

/* Same posting identity the dashboard uses: no hash, no tracking params, no
 * trailing slash. Applied URLs are compared in this shape, so a card leaves
 * the list whatever the tracking params on the tab.
 */
const IDENTITY_PARAMS = ["jk", "jl", "jobid", "reqid", "id", "currentjobid"];
function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = "";
    for (const k of [...x.searchParams.keys()]) {
      if (!IDENTITY_PARAMS.includes(k.toLowerCase())) x.searchParams.delete(k);
    }
    return x.href.replace(/\/$/, "");
  } catch { return String(u || ""); }
}

/* LinkedIn keeps the job number in the path (/jobs/view/<slug>-<id>), so the
 * posting stays findable when the apply flow rewrites the rest of the URL. */
function linkedinId(u) {
  const s = String(u || "");
  const m = s.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/);
  if (m) return m[1];
  /* Easy Apply opened from a search result lives on
   * /jobs/search?currentJobId=<id> — the posting is named in the query, not
   * the path, and missing that shape was why a submitted job stayed listed. */
  try {
    const x = new URL(s);
    const p = x.searchParams.get("currentJobId") || x.searchParams.get("refId") || "";
    if (/^\d{6,}$/.test(p)) return p;
  } catch {}
  return "";
}

function matchJob(url) {
  const jobs = (data && data.jobs) || [];
  const key = normUrl(url);
  const direct = jobs.find((j) => normUrl(j.url) === key);
  if (direct) return direct;
  const nid = linkedinId(url);
  if (!nid) return null;
  return jobs.find((j) => linkedinId(j.url) === nid) || null;
}

/* Record the submission on the dashboard. That is what makes the card leave
 * the dashboard list AND this list, and what keeps it away on a later fetch
 * (the server never stores an applied URL again). The card is dropped from
 * this popup at once, without waiting for the poll. */
async function reportApplied(job, confirmation, pageUrl) {
  const payload = { status: "applied", confirmation: confirmation || null, message: "" };
  const opts = { method: "POST", headers: { "Content-Type": "application/json" } };
  let r = null;
  if (job) r = await api(`/api/jobs/${job.id}/report`, { ...opts, body: JSON.stringify(payload) });
  /* No listed job matched the tab, or the dashboard no longer knew that id:
   * let the server resolve the posting from the page URL itself. It knows every
   * URL shape of a board (LinkedIn's search-page apply panel included). */
  if ((!r || !r.ok) && pageUrl) {
    r = await api("/api/jobs/report", { ...opts, body: JSON.stringify({ ...payload, url: pageUrl }) });
  }
  /* Re-read the served list instead of only hiding the card here: an applied
   * job is gone from the dashboard too, and never comes back on a fetch. */
  await refresh();
  return !!(r && r.ok);
}

/* ---------- render ---------- */
function renderStatus() {
  if (offline) {
    statusEl.className = "notrun";
    statusEl.innerHTML = "Dashboard not running — start it: <b>node server.js</b> in job-agent-ui";
    return;
  }
  statusEl.className = "";
  const jobs = (data && data.jobs) || [];
  const applied = (data && data.appliedJobs) || [];
  const bar = data && data.minMatch;
  statusEl.innerHTML = jobs.length
    ? `<b>${jobs.length}</b> job${jobs.length === 1 ? "" : "s"} to apply to` +
      (bar ? ` (≥<b>${bar}</b>% match)` : "") +
      (applied.length ? ` · <b>${applied.length}</b> applied` : "")
    : `No jobs at or above the match bar${bar ? ` (≥${bar}%)` : ""}` +
      (applied.length ? ` — <b>${applied.length}</b> applied so far` : "");
}

function fact(text, cls) {
  const s = document.createElement("span");
  s.className = "fact" + (cls ? " " + cls : "");
  s.textContent = text;
  return s;
}

function jobCard(j) {
  const boardName = ((data.boards || []).find((b) => b.id === j.board) || {}).name || j.board || "board";

  const card = document.createElement("article");
  card.className = "job";
  card.dataset.job = String(j.id);
  card.title = "Open this job posting";
  card.addEventListener("click", () => chrome.tabs.create({ url: j.url, active: true }));

  const top = document.createElement("div");
  top.className = "top";
  const board = document.createElement("span");
  board.className = "board";
  board.textContent = boardName;
  top.appendChild(board);
  if (j.fresh) {
    const fresh = document.createElement("span");
    fresh.className = "fresh";
    fresh.textContent = "⚡ fresh";
    top.appendChild(fresh);
  }
  const match = document.createElement("span");
  match.className = "match";
  match.textContent = `${j.match}%`;
  match.title = j.matched && j.matched.length ? `Matched: ${j.matched.join(", ")}` : "Match score";
  top.appendChild(match);
  card.appendChild(top);

  const h = document.createElement("h3");
  h.textContent = j.title || "(untitled)";
  card.appendChild(h);

  const co = document.createElement("p");
  co.className = "co";
  co.textContent = j.company || "—";
  card.appendChild(co);

  const meta = document.createElement("div");
  meta.className = "meta";
  if (j.experience) meta.appendChild(fact(j.experience, "exp"));
  if (j.location) meta.appendChild(fact(j.location, "loc"));
  if (j.salary) meta.appendChild(fact(j.salary));
  card.appendChild(meta);

  const foot = document.createElement("div");
  foot.className = "foot";
  const listed = document.createElement("span");
  listed.className = "listed";
  const stamp = String(j.listed || "").replace(/^posted\s+/i, "");
  /* "3 days ago" reads as "posted 3 days ago"; "just posted"/"today" already
   * say when, so they are shown as-is. */
  listed.textContent = stamp ? (/^\d+\s+\w+\s+ago$/i.test(stamp) ? `posted ${stamp}` : stamp) : "";
  foot.appendChild(listed);

  const open = document.createElement("button");
  open.className = "open";
  open.textContent = "Open";
  open.addEventListener("click", (ev) => { ev.stopPropagation(); chrome.tabs.create({ url: j.url, active: true }); });
  foot.appendChild(open);
  card.appendChild(foot);
  return card;
}

function renderJobs() {
  jobsEl.innerHTML = "";
  if (offline) {
    const p = document.createElement("p");
    p.className = "empty";
    p.innerHTML = "The dashboard is where your jobs are fetched and stored. " +
      "Start it with <b>node server.js</b>, then reopen this popup.";
    jobsEl.appendChild(p);
    return;
  }
  const jobs = ((data && data.jobs) || []).slice().sort((a, b) => (b.match || 0) - (a.match || 0));
  if (!jobs.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.innerHTML = "Nothing to apply to. Lower the match % on the dashboard's profile page, " +
      "or press <b>Fetch jobs</b> there to sweep your boards again — applied jobs never come back.";
    jobsEl.appendChild(p);
    return;
  }
  for (const j of jobs.slice(0, MAX_CARDS)) jobsEl.appendChild(jobCard(j));
}

function render() {
  renderStatus();
  renderJobs();
}

/* ---------- refresh loop ---------- */
async function refresh() {
  const d = await api("/api/bootstrap");
  if (!d || !Array.isArray(d.boards)) {
    /* Only flip to offline if we never had data — a single failed poll must
     * not blank a populated list. */
    if (!data) offline = true;
    render();
    return;
  }
  offline = false;
  data = d;
  render();
}

refresh();
/* Poll while the popup is open: the moment a job is applied the dashboard
 * stops serving it, and that card must leave this list too. Coming back to an
 * open popup also refetches at once, so a tab switch never shows a stale card. */
const poll = setInterval(refresh, 2500);
window.addEventListener("focus", refresh);
window.addEventListener("unload", () => clearInterval(poll));

/* ---------- autopilot preference ---------- */
chrome.storage.local.get("autopilot", (s) => {
  autoToggle.checked = s.autopilot !== false;
});
autoToggle.addEventListener("change", () => {
  chrome.storage.local.set({ autopilot: autoToggle.checked });
});

/* ---------- fill current page ---------- */
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/* Pages Chrome will never let an extension inject into. Chrome withholds the
 * URL for these (activeTab doesn't apply), so the scheme check is a best-effort
 * early exit; the catch below is the reliable path. */
const RESTRICTED = /^(chrome|chrome-extension|edge|about|devtools|view-source|brave|opera|vivaldi):/i;

async function run(submit) {
  go.disabled = fillOnly.disabled = true;
  say(`<span class="k">${submit ? "Filling and submitting…" : "Filling…"}</span>`);
  try {
    const tab = await activeTab();
    if (!tab || tab.id == null || (tab.url && RESTRICTED.test(tab.url))) {
      say(`<span class="warn">This is a browser page, not a job application. ` +
          `Open the job's application form in a normal tab, then press the button again.</span>`);
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["fillpack.js", "matcher.js", "content.js"],
    });
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (s) => (globalThis.__JOB_AGENT__ ? globalThis.__JOB_AGENT__.run({ submit: s }) : null),
      args: [submit],
    });
    const r = res && res[0] && res[0].result;
    if (!r) {
      say(`<span class="stop">Engine not available on this page (unsupported site or still loading).</span>`);
      return;
    }
    const lines = [];
    /* Which build answered — settles "I reloaded the extension but the tab
     * still runs old code" without guessing. */
    if (r.v) lines.push(`<span class="k">engine v${esc(r.v)}</span>`);
    if (!r.ok) {
      /* A halt message carries page-derived text — control labels and the
       * site's own validation copy — so it is escaped like any other content
       * from the page. A long diagnostic (an unrecognised layout lists every
       * control it saw) also reads better as a headline plus a detail line. */
      const m = String(r.message || "Stopped.");
      const at = ["Controls seen:", "No clickable controls"]
        .map((s) => m.indexOf(s))
        .filter((i) => i > 0)
        .sort((a, b) => a - b)[0] ?? -1;
      if (at > 0) {
        lines.push(`<span class="stop">${esc(m.slice(0, at).trim())}</span>`);
        lines.push(`<span class="k">${esc(m.slice(at).trim())}</span>`);
      } else {
        lines.push(`<span class="stop">${esc(m)}</span>`);
      }
    } else if (r.submitted) {
      const target = matchJob(tab.url);
      const recorded = await reportApplied(target, r.confirmation, tab.url);
      lines.push(`<span class="ok">Submitted ✓</span> ${r.confirmation ? `Confirmation: ${esc(r.confirmation)}` : ""}`);
      lines.push(recorded
        ? `<span class="k">Cleared from the dashboard and this list — it will not come back.</span>`
        : `<span class="warn">Applied, but the dashboard did not record it (this page is not on the list, or the dashboard is down) — the job may stay listed.</span>`);
    } else {
      lines.push(`<span class="ok">Filled ${r.filled.length} fields.</span> Nothing submitted.`);
    }
    if (r.filled && r.filled.length) {
      const n = r.filled.length;
      lines.push(`<span class="k">Filled: ${n} field${n === 1 ? "" : "s"}.</span>`);
    }
    if (r.openQuestions && r.openQuestions.length) {
      lines.push(`<span class="warn">Left blank (need your answer): ${esc(r.openQuestions.join(", "))}</span>`);
    }
    if (r.failed && r.failed.length) {
      lines.push(`<span class="warn">Could not match: ${esc(r.failed.map((f) => f.key).join(", "))}</span>`);
    }
    say(lines.join("<br><br>"));
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/cannot access a chrome:\/\//i.test(msg) || /^(chrome|edge|about|devtools):/i.test(msg)) {
      say(`<span class="warn">This is a browser settings page — the extension can only run ` +
          `on a job application. Open the job posting, then try again.</span>`);
    } else if (/cannot access contents of/i.test(msg) || /must request permission/i.test(msg)) {
      say(`<span class="warn">This site isn't one the extension covers (or the page is still ` +
          `loading). It runs on Workday, Greenhouse, Lever, Ashby, LinkedIn, Indeed, ` +
          `Glassdoor, Wellfound, Naukri, Foundit, Hirist, Instahyre, Internshala, Unstop, ` +
          `Cutshort, TopHire, LeetCode, GeeksforGeeks, AmbitionBox and HackerEarth.</span>`);
    } else {
      say(`<span class="stop">${esc(msg)}</span>`);
    }
  } finally {
    go.disabled = fillOnly.disabled = false;
  }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

go.addEventListener("click", () => run(true));
fillOnly.addEventListener("click", () => run(false));
