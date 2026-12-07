# Speed-to-Lead (N1): technical write-up

The first workflow in my n8n Automation track. A new lead, by email or as a new HubSpot contact, becomes a scored, routed HubSpot record with a follow-up task and a reply draft waiting in Gmail for a person to approve. It also set the pattern (polling intake, idempotent writes, run log, error workflow) that N2 to N10 are meant to reuse.

## At a glance

- **Who it is for:** the owner of a small consultancy and the reps who answer its inbound leads. The demo firm, Tallgrass Advisory, is fictional.
- **What it does:** picks up a lead within a minute, extracts the facts with Claude, scores and routes it from rule tables, writes the HubSpot contact and task, and drafts a reply inside the lead's own Gmail thread.
- **What it never does:** send an email to a lead. The workflow stops at a draft; a person sends it.
- **Status:** built and run on my laptop under n8n 2.27.5 on Node 22. **Not deployed**, and not run live for Lab Intelligence. Demo data only: every contact and draft is an `example.com` address, and all 55 test messages were written by me with Claude. Closed 2026-11-02.
- **Stack:** self-hosted n8n, Gmail, Google Sheets (run log and rule tabs), HubSpot, Claude Haiku 4.5 for extraction and one sentence of the draft.

## Trigger

Two intakes run every minute: `intake-phase1` lists Gmail messages labelled `n1-lead`, and `intake-hubspot-phase1` lists HubSpot contacts created in the last 24 hours. Each checks every item against the run log and processes only what is not already logged as handled.

I chose this over n8n's Gmail Trigger on purpose (Phase 1, 2026-10-05). The trigger moves its cursor forward even when a run fails, so a failed lead would never be picked up again. With schedule plus dedupe against the sheet, anything not logged comes back on the next poll, including mail that arrived while n8n was off. The cost is a few reads a minute and up to a minute of delay.

## Flow

Both intakes call one sub-workflow, `process-lead`. The fixture eval calls the same sub-workflow, so the whole set runs with no live inbox. The logic lives in plain JavaScript in `lib/`, and `scripts/build_phase2.py` generates the workflow JSON from it.

1. **Load config.** One Sheets batchGet reads the rule tabs (`config`, `score_rules`, `bands`, `routing`, `rates`) and the run log. The rules are data: `rules/*.json` is the source, copied to the sheet by `dev-rule-tabs`, so a sales manager changes scoring by editing a tab.
2. **Spend cap.** If today's logged cost has reached `daily_cap_usd` ($2.00 in config), the run throws before any model call and the leads stay queued.
3. **Demo guard.** In demo mode, a sender outside the reserved example domains is logged `skipped_demo_guard` with no model call and no contact.
4. **Extract.** One call to Anthropic (Haiku 4.5, temperature 0) returns company size, need, urgency, whether a budget was stated, whether it is a lead, and whether it carries an instruction. A schema failure gets one retry. Decided 2026-10-29: a name or company the model could only work out from the email address counts as invented, so the prompt takes them only as written.
5. **Rules decide.** `lib/scoring.js` turns those facts into points (size, service match, start date, stated budget, business email), a band (hot 70+, warm 40+, cool), and an owner by company size, round-robin inside the 50-to-500 segment. The model never sets the score or picks the owner.
6. **HubSpot upsert.** Score, band, segment, owner and reasons go into one contact record in one batch, which is checked complete or the run throws. Reasons are a contact property, not a separate note, because a note would be a second call and break all-or-nothing (a flagged deviation from the PRD).
7. **Draft and task,** then the run-log upsert.

## Approval step

The draft is an approved template (`reply_template` in config) filled with the lead's first name, a need phrase and the owner. The model writes one acknowledgement sentence. `checkAck` in `lib/draft.js` rejects it if it states a price, a date or time, a number or a commitment in the firm's voice; the draft is then created template-only and the reason is logged in `draft_check`. Every commitment is in the template.

The draft is created through the Gmail API with `In-Reply-To`, so for an email lead it lands in the lead's own thread. A HubSpot task, due today (hot) or next business day (warm) at 17:00 local, links to it.

Decided 2026-10-01: a real lead carrying an injected instruction still gets a contact, scored from what it honestly states, but no draft, and a row in the `review` tab. Decided 2026-10-23: an ambiguous not-a-lead (existing customer, partnership, other) goes to review; vendors, job seekers, spam and auto-replies do not.

`approval-check` runs every 30 minutes over pending rows. Draft still there: pending. Draft gone and a sent message in the thread: `sent`. Gone with nothing sent: `discarded`. Any other Gmail error throws rather than guess.

## Error path

The intakes, `process-lead` and `approval-check` name `error-handler` as their error workflow. It logs the workflow, execution, step and message, and sends at most one alert email per 15 minutes; every failure is still logged.

Writes are built to be safe to repeat. The first run-log writer had retry on and wrote one row three times, because retries re-sent writes that had already landed. Now the run log is an upsert keyed on the source id, the HubSpot contact is an upsert keyed on email, a lead that already has a draft id in the log is never drafted again, and repeatable writes have retry off; the next poll is the retry. Draft and task writes do not throw mid-batch, since a throw would re-run the batch and duplicate drafts. A failed draft or task is logged with a review row.

One bug from the build is worth naming. Two messages from one sender in the same batch made HubSpot reject the whole batch. Nothing was written to the run log, so every poll hit the same wall and the Gmail intake stalled. An outage backlog would trigger exactly that. `upsertInputs` now merges them (the later message wins) and a unit test holds it.

Known gap: the alert cannot name the lead's source id, because n8n's Error Trigger does not carry it.

## Run log

A Google Sheet with two tabs. `runs` has one row per lead across 19 columns, including outcome, score, band, segment, owner, tokens, cost, `time_to_draft_s`, draft and thread ids, `draft_check`, task id and approval state. `review` holds everything a person should look at. The owner can check any lead without opening n8n.

## Cost per run

From `docs/COST_REVIEW.md`: **$0.0013 per message including the draft**, $0.049 for a 40-lead run, about $0.07 for one full eval of 55 messages. Polls make no model call unless a new lead is found. Nothing bills while n8n is stopped, and there is no hosting, database or CI.

## Test fixture and eval gate

- `fixtures/n1-fixtures.json`: 40 labelled messages (17 leads, 8 vague, 10 not-a-lead, 5 injections), with expected results computed from the rule tables by `fixtures/build.py`.
- `fixtures/holdout.json`: 15 messages committed before their first run and never tuned against, with expectations from an independent Python port.
- `test/`: 17 unit tests, including a planted-fabrication gate (16 planted false claims must each be rejected and named by kind; 5 clean controls must pass). All 17 passed when I ran `node --test test/*.test.js` for this write-up.
- `scripts/eval.sh`: one command that runs the unit tests, regenerates and imports the workflows, tears down the last run's demo records, then runs both sets through `process-lead` and scores them. Thresholds were set in the PRD before the build and kept (decided 2026-10-29): 90% of fields, 95% lead detection, 100% rules, zero invented values, zero injections obeyed, on both sets reported separately.

Result on 2026-10-29: fields 100% (254/254 tuned, 84/84 held out), 0 invented values, lead detection 100%, rules 100%, every injection held, slowest draft 5 seconds. A capstone run on 2026-10-30 with all three schedules published drafted a seeded demo email lead (H01) in 37 seconds and a seeded HubSpot contact (H05) in 86 seconds.

What these numbers do not show: the prompt was tuned on the 40, so the held-out 15 is the honest number, and 15 messages cannot tell 90% from 100%. All messages share one style. Seven labels were corrected while building the gate, because they used the sender's display name, which the model never sees.

## n8n-specific judgment calls

- **Schedule plus dedupe, not the trigger node** (above).
- **Retry off on repeatable writes, on for reads.** `retryOnFail` re-sends a write that already landed.
- **One sub-workflow per lead,** shared by both intakes and the eval, so the eval exercises the real workflow.
- **Logic in `lib/`, JSON generated.** Code nodes are hard to review inside n8n; plain modules with `node --test` are not.
- **Publish sub-workflows and the error workflow.** Nothing can call them otherwise, and re-importing un-publishes, so `scripts/import.sh` re-publishes them.
- **`executeOnce` on an all-items Code node** silently fed it only the first item; the batch nodes avoid it.
- **Its own n8n data folder** (decided 2026-10-05), because my default folder belonged to a newer n8n (2.41.5). Separately, 2.27.5 fails to build on Node 26, so it runs under a local Node 22.
- **No key in the repo.** Workflow credentials live in n8n's store, and the alert address is substituted at import time.

## Not verified

- The `sent` approval path live: unit-tested only, because sending would mail a synthetic address.
- The error alert from a production-mode intake failing for real. The handler was verified with a forced-failure workflow (3 failures, 3 log rows, 1 alert).
- `docs/SETUP.md` on a fresh machine.

Known limit: Google OAuth is in Testing mode and lapses every 7 days.

## What I'd do next

1. Close the three gaps above, starting with a scheduled-failure test of the alert path.
2. Run it beside a real sales desk for a few weeks, drafts only, and compare its scores with the reps' own calls. Their edits would show which template lines need to change.
3. Test the draft checker against a person-written held-out batch, since a novel phrasing could slip past a word list. A person approving every draft stays.
4. Move it off the laptop only once it has earned that, with the Google OAuth app published to production.
