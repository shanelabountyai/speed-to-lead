// HVAC demo: synthetic messages through the real library path, with no n8n, no credentials and no network.
// STAND-IN: the two model steps (extraction, acknowledgement sentence) are replayed from hand-written text in
// fixtures/hvac.json. Everything after them (validation, safety words, rules, checks, templates, windows, task) is the real code.
// Usage: npm run demo:hvac | npm run demo:hvac -- HV04 HV09 | npm run demo:hvac -- --all (one line per fixture, checked against expected)
const D = require('../lib/draft');
const H = require('../lib/hvac');
const S = require('../lib/slots');
const rd = (n) => require(`../rules/hvac/${n}.json`);
const { fixtures } = require('../fixtures/hvac.json');

const tables = { config: rd('config'), score_rules: rd('score_rules'), bands: rd('bands'), routing: rd('routing'), calendar: rd('calendar') };
const cfg = D.cfgOf(tables);
const SHORT = ['HV01', 'HV02', 'HV03', 'HV04', 'HV06', 'HV08', 'HV09', 'HV10'];

function run(f) {
  const { need_accept, ...labels } = f.labels;
  const x = H.parseExtraction(JSON.stringify(labels)); // stand-in for the model's JSON, through the real validator
  if (!x.ok) throw new Error(`${f.id}: ${x.reason}`);
  const d = H.decide({ msg: { source: f.channel, source_id: f.id, ...f }, ex: x.data }, tables);
  const asked = H.buildAckRequest(d, f, cfg) !== null;
  const ack = asked && f.stand_in_ack ? H.checkAck(f.stand_in_ack, f, cfg) : null;
  return { d, asked, ack, draft: H.buildDraft(d, ack?.ok ? ack.text : '', cfg), task: H.handoffTask(d, 'demo-contact', '', cfg) };
}

const indent = (t) => String(t).split('\n').map((l) => `    ${l}`).join('\n');
function show(f) {
  const { d, asked, ack, draft, task } = run(f);
  const out = (label, text) => console.log(`\n  ${label}\n${indent(text)}`);
  console.log(`\n${'='.repeat(78)}\n${f.id}  ${f.channel.replace(/_/g, ' ')}  ${f.received_at.slice(0, 16).replace('T', ' ')}${d.after_hours ? '  (after hours)' : ''}`);
  out('MESSAGE', `${f.subject ? `Subject: ${f.subject}\n` : ''}${f.body}`);
  out('EXTRACTION  [stand-in: hand-written labels, no model ran]', Object.entries(d.ex).filter(([k, v]) => v !== null && v !== false && k !== 'service_area').map(([k, v]) => `${k}: ${v}`).join('\n') || 'nothing stated');
  if (d.hazards.length) out('SAFETY WORDS  [code, not a model]', `${d.hazards.join(', ')}: goes straight to a person`);
  out('DECISION  [rules]', [`outcome: ${d.outcome}`, d.score === undefined ? '' : `score: ${d.score}  (${d.rules_fired.join(', ') || 'no rule fired'})`, d.band ? `band: ${d.band}   owner: ${d.demo_owner}   service area: ${d.service_area}` : '', d.review ? `review: ${d.review_reason}` : ''].filter(Boolean).join('\n'));
  if (asked) out('ACKNOWLEDGEMENT  [stand-in sentence, real check]', !ack ? 'none written for this one: template only' : ack.ok ? `passed: "${ack.text}"` : `REJECTED (${ack.reason}): "${ack.text}"\nthe reply ships template-only`);
  if (d.slots.length) out('WINDOWS OFFERED  [fixture calendar, none held]', d.slots.map((s) => `${S.slotLabel(s)}  [${s.slot_id}]`).join('\n'));
  out(`DRAFT REPLY  [${draft ? `waits for a person to approve${asked ? '' : '; fixed text, the model is not asked'}` : 'none'}]`, draft ? `Subject: ${draft.subject}\n\n${draft.body}` : 'no draft is written for this message');
  out('HANDOFF TASK', task ? `${task.properties.hs_task_subject}\nowner: ${d.demo_owner}   due: ${task.properties.hs_timestamp.slice(0, 16).replace('T', ' ')}   ${task.properties.hs_task_priority}\n${task.properties.hs_task_body}` : d.review ? 'no task: a review row for a person to read' : 'none');
}

function checkAll() {
  let ok = 0;
  for (const f of fixtures) {
    const { d, draft } = run(f), e = f.expected;
    const got = { outcome: d.outcome, contact: d.contact, score: d.score, band: d.band, owner: e.owner && d.demo_owner, due_at: d.due_at || undefined, slots: d.slots.map((s) => s.slot_id), draft: !!draft };
    const miss = Object.keys(got).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(e[k]));
    if (!miss.length) ok++;
    console.log(`${miss.length ? 'MISS' : 'ok  '} ${f.id}  ${d.outcome.padEnd(24)} ${String(d.score ?? '-').padStart(3)} ${String(d.band ?? '-').padEnd(9)} ${got.slots.join(',')}${miss.length ? `  differs: ${miss.join(', ')}` : ''}`);
  }
  console.log(`\n${ok}/${fixtures.length} match on the rules. The extraction was replayed from labels, so this says nothing about model accuracy.`);
  if (ok !== fixtures.length) process.exitCode = 1;
}

const args = process.argv.slice(2);
const problems = H.configProblems(cfg);
if (problems.length) { console.error(`rules/hvac/config.json:\n  ${problems.join('\n  ')}`); process.exit(1); }
if (args.includes('--all')) checkAll();
else {
  const ids = args.length ? args.map((a) => a.toUpperCase()) : SHORT;
  const unknown = ids.filter((i) => !fixtures.some((f) => f.id === i));
  if (unknown.length) { console.error(`unknown fixture: ${unknown.join(', ')} (HV01 to ${fixtures.at(-1).id})`); process.exit(1); }
  console.log(`${cfg.business_name} (fictional). OFFLINE DEMO: no model, n8n, Gmail or HubSpot call is made.\nThe model's two steps are replayed from hand-written text; the rules, checks, templates and windows are the real code.`);
  ids.forEach((i) => show(fixtures.find((f) => f.id === i)));
  console.log(`\n${'='.repeat(78)}\nNothing was sent, booked or saved.`);
}
