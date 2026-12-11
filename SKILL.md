---
name: job-apply
description: Apply to a batch of harvested job listings (JSON) with the job-agent autopilot, and report every blocker instead of guessing — Workday account walls, CAPTCHAs, iframe forms, company career portals, unanswerable required questions.
---

# Job Apply — batch application skill

Turn a JSON list of postings into submitted applications using the existing
`job-agent-ui` dashboard + Chrome extension. The extension does the applying
inside **your own logged-in Chrome**; the dashboard owns the queue, the cap and
the audit log.

Nothing in this skill invents an answer, creates an account, or uploads a file.
Every wall is reported and the run moves on.

---

## 0. Inputs to confirm before a run

| Input | Where it lives | Why it matters |
|---|---|---|
| Resume PDF | attach it to each board's profile once (the extension never uploads files) | ATS "upload resume" steps halt otherwise |
| `job-agent-ui/autofill.json` | fill pack + screening-question bank | Identity fields, salary, notice period, Form 16 / immediate-joiner answers |
| `job-agent-ui/extension/` loaded unpacked in Chrome | `chrome://extensions` → Developer mode → Load unpacked | Does the actual filling and submitting |
| Dashboard running | `node job-agent-ui/server.js` → `127.0.0.1:8357` | Queue state, approvals, apply log |
| Boards connected | popup chip per board (green = verified session) | `/api/harvest` and the queue refuse unconnected boards |
| Profile identity matches the resume | board profile name + primary email | Easy Apply pre-fills the profile, not the CV — a name/email mismatch ships with every application |

Regenerate the fill pack after any edit to `autofill.json`:

```bash
cd job-agent-ui/extension && node build-fillpack.js
```

---

## 1. Normalize the batch

`scripts/job-batch.mjs` dedupes by title+company (the same requisition is often
posted under several company name variants) and emits the dashboard's harvest
shape (`id, title, company, location, url, listed`).

```bash
node scripts/job-batch.mjs jobs.json ai_jobs_queue.json
```

Prints totals by board and city, plus the posting window. Confirm the window
(e.g. `2026-12-03` … `2026-12-04T06:00:00Z`) covers "last 24 hours" as asked.

## 2. Import the queue into the dashboard

```bash
node job-agent-ui/server.js &            # 127.0.0.1:8357
node scripts/import-jobs.mjs ai_jobs_queue.json
```

Dry run first if you only want shape validation:

```bash
node scripts/import-jobs.mjs ai_jobs_queue.json --dry
```

The script posts 80 listings per request (the server's clamp), board by board.
**403 is not a bug** — it means that board is not connected in the extension.
Connect it and re-run; the script reports each board separately so one blocked
board does not hide the others.

## 3. Connect the boards — this is the step that needs a human

In the popup, click each grey chip. The extension opens the board, reads the
page for evidence (`Sign out` control / profile link = logged in), and turns
green only on proof. A red `· log in` chip means a login form was found.

Two things this skill will **not** do: type a password, or create an account.
Both are the human's step, and both are needed once per board (and once per
Workday tenant).

### Check the identity pre-fill before the first submit

Open one posting's Easy Apply and read the contact page without submitting.
LinkedIn fills the profile's first/last name and primary email — which are often
not what the resume says. Fix the profile first (`Me → View profile → Edit intro`
for the name; `Settings → Sign in & security → Email addresses` for the email,
which needs a verification code sent to the new address), then run. A recruiter
who sees "Doddabasayya ShivayogiMath" on the form and "Shivayogi Math" on the CV
has to guess, and usually doesn't.

## 4. Approve the shortlist

The agent only ever applies to jobs you approved — that gate is enforced
server-side, not in the UI. In the dashboard, sort by match % and approve; each
card shows board, experience, location, pay and freshness.

A sensible default for a batch this size: **approve 20–30, run them, read the
log, then approve the next tranche.** The queue cap is 25 per run.

## 5. Run

*Apply to approved (N)* on the dashboard. With autopilot on, each opened page is
filled and submitted, the outcome is reported back, and the next job opens by
itself. A finished job's card leaves the list permanently — the verdict is
written to `chrome.storage.local` before the POST, so a restart replays it
instead of losing it.

## 6. Read the outcomes, then handle the walls

The dashboard log and the popup both carry one line per job. `applied ✓` means
an on-page confirmation was seen. Anything else is a named wall:

| Verdict | Meaning | What a human does |
|---|---|---|
| `needs-account` | Workday (or another ATS) wants a tenant account | Create/sign in once on that tenant; later jobs there reuse the session |
| `CAPTCHA` / challenge halt | reCAPTCHA / hCaptcha actually rendered | Solve it, re-run that single job |
| `Cannot submit: required field(s) unanswered — <field>` | Question the pack has no answer for | Add a `questions` entry to `autofill.json`, rebuild the pack |
| `validation-blocked` | Step refused to advance; message quotes the page's own error | Fill that field on the posting and re-run |
| `no submit control … controls here: …` | Form is inside an iframe, or the apply flow lives on a company portal | Apply by hand on that portal |
| `Gave up after 12 form steps` | Wizard never reached a submit | Apply by hand |
| Repeatable Work History (`Add another`) | Not automated | Fill those sections by hand, submit |
| Resume upload required | Extension never uploads files | Upload once on the board profile, then re-run |

Collect these into a "needs me" list with the job URL — that is the honest
output of a batch run.

## Guarantees this skill relies on

- Approved-only queue, ordered by match %, capped (25 default).
- A CAPTCHA, an unanswerable required question or a dead page **halts that job
  and moves on** — it never retries into a loop and never reports success it
  did not see.
- Never pays, never fights a CAPTCHA, never invents a null answer, never
  double-applies.
- Applied jobs are removed from the list and stay removed across restarts.

## Checks

```bash
node --check scripts/job-batch.mjs scripts/import-jobs.mjs
node job-agent-ui/e2e/apply-run.test.js      # queue/cap/halt/summary
node job-agent-ui/e2e/gating.test.js         # connection gate
```
