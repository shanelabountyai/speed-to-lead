# Speed-to-Lead (N1)

First workflow in the n8n Automation track. A new lead becomes a scored, routed HubSpot record with a drafted reply waiting for approval. Also defines the spine N2 to N10 reuse.

- PRD: https://claude.ai/artifact/FAz82XgxDT9xWHw2DG6F75
- Build log: https://claude.ai/artifact/28KeGV3xfBwcBuoMEQjFMj
- Exec brief: https://claude.ai/artifact/XDzQBfEgEyNpKYXuFmTuQv
- Technical write-up: [`docs/WRITEUP.md`](docs/WRITEUP.md)
- LinkedIn posts: Lab Intelligence Ledger #143, #144 (https://claude.ai/artifact/Ai5xKScgT2sWtqXRQ1ZA8i)
- Demo firm: Tallgrass Advisory (fictional). Demo data only; nothing here runs on real contacts.
- Stack: n8n (self-hosted), HubSpot, Gmail, Claude. QuickBooks is out of scope.

## HVAC demo

`npm run demo:hvac` runs a second, fictional vertical (Quillfeather Heating & Air) offline, with no n8n or credentials: intake, qualification, visit windows and the human handoff. See [`docs/HVAC-DEMO.md`](docs/HVAC-DEMO.md). Files: `lib/hvac.js`, `lib/slots.js`, `rules/hvac/`, `fixtures/hvac.json` (from `fixtures/build_hvac.py`), `scripts/demo_hvac.js`. Not wired into the n8n workflows.

## Layout

- `fixtures/n1-fixtures.json`: 40 labeled messages with expected results (the eval set)
- `fixtures/README.md`: fields and how to score a run
- `fixtures/build.py`: regenerates the JSON; expected results compute from the PRD's rule tables
- `workflows/`: n8n exports, imported with `scripts/import.sh` (see `NEXT.md`)
- `test/` and `tests/`: offline checks, no dependencies and no n8n or credentials needed. `npm test` runs both with Node 22+ and `python3` on PATH. `test/*.test.js` unit-tests `lib/` (scoring, extraction handling, the draft fabrication gate). `tests/*.test.mjs` lint the workflow exports (wiring, sub-workflow and error-workflow references, the no-retry-on-writes rule, the run-log columns, no committed secrets or addresses), execute the Code nodes' dedupe and alert-throttle logic against mocked inputs, pin the fixtures to the claims in `fixtures/README.md`, and check that `build.py` regenerates `n1-fixtures.json` exactly.
