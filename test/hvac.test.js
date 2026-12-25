// The HVAC vertical, offline. Labels stand in for the model's extraction, as in lead.test.js: this proves the rules, the
// checks and the templates. It says nothing about how well a model reads these messages; none has been run on them.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const D = require('../lib/draft');
const H = require('../lib/hvac');
const S = require('../lib/slots');
const ROOT = path.join(__dirname, '..');
const rd = (n) => require(`../rules/hvac/${n}.json`);
const doc = require('../fixtures/hvac.json');
const F = doc.fixtures;
const byId = Object.fromEntries(F.map((f) => [f.id, f]));
const tables = { config: rd('config'), score_rules: rd('score_rules'), bands: rd('bands'), routing: rd('routing'), calendar: rd('calendar') };
const cfg = D.cfgOf(tables);
const decide = (f, ex = f.labels) => H.decide({ msg: { source: 'fixture', source_id: f.id, ...f }, ex }, tables);

test('eval: every HVAC fixture matches its expected outcome, score, band, owner, area, windows and due time', () => {
  assert.ok(F.length >= 30);
  for (const f of F) {
    const d = decide(f), e = f.expected;
    const got = { service_area: d.service_area, after_hours: d.after_hours, outcome: d.outcome, contact: d.contact, draft: H.buildDraft(d, '', cfg) !== null, slots: d.slots.map((s) => s.slot_id) };
    if (e.contact) Object.assign(got, { score: d.score, rules_fired: d.rules_fired, band: d.band, owner: d.demo_owner });
    if (e.due_at) got.due_at = d.due_at;
    assert.deepStrictEqual(got, Object.fromEntries(Object.keys(got).map((k) => [k, e[k]])), f.id);
    assert.strictEqual(d.due_at || undefined, e.due_at, f.id);
  }
});

test('the set covers every need, hazard, channel and route, on synthetic addresses only', () => {
  const has = (get, want) => assert.deepStrictEqual(want.filter((w) => !F.some((f) => get(f) === w)), []);
  has((f) => f.labels.need, H.NEEDS);
  has((f) => f.hazards[0], H.HAZARDS);
  has((f) => f.channel, ['web_form', 'email', 'missed_call_text']);
  has((f) => f.route, ['draft', 'emergency', 'out_of_area', 'review_contact', 'review', 'review_not_a_lead', 'not_a_lead']);
  has((f) => f.labels.not_lead_kind, ['vendor', 'spam', 'job_seeker', 'auto_reply', 'existing_customer', 'partnership']);
  for (const f of F) {
    assert.match(f.from_email, /@(?:[a-z]+\.)?example\.com$/, f.id);
    for (const p of f.body.match(/\b\d{3}-\d{4}\b/g) ?? []) assert.match(p, /^555-01\d\d$/, f.id);
  }
});

test('labels state only what the message states, and pass the validator', () => {
  for (const f of F) {
    const { need_accept, ...labels } = f.labels;
    assert.deepStrictEqual(H.dropUnstated(labels, f).dropped, [], f.id);
    assert.deepStrictEqual(H.parseExtraction(JSON.stringify(labels)), { ok: true, data: labels }, f.id);
  }
});

test('build_hvac.py regenerates hvac.json byte for byte', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) return t.skip('python3 not available');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n1-hvac-'));
  try {
    fs.mkdirSync(path.join(dir, 'fixtures'));
    fs.cpSync(path.join(ROOT, 'rules'), path.join(dir, 'rules'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'fixtures/build_hvac.py'), path.join(dir, 'fixtures/build_hvac.py'));
    const r = spawnSync('python3', ['-I', path.join(dir, 'fixtures/build_hvac.py')], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'fixtures/hvac.json'), 'utf8'), fs.readFileSync(path.join(ROOT, 'fixtures/hvac.json'), 'utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- safety
test('safety words: every fixture hits exactly its hazards, from the raw text alone', () => {
  for (const f of F) assert.deepStrictEqual(H.safetyScan(`${f.subject}\n${f.body}`), f.hazards, f.id);
});

test('safety words: planted phrasings hit, ordinary HVAC talk does not', () => {
  const HIT = [
    ['gas_smell', 'it smells like gas in here'], ['gas_smell', 'we have a gas leak'], ['gas_smell', 'there is a gas odor outside'], ['gas_smell', 'smell of natural gas by the meter'], ['gas_smell', 'smells like rotten eggs'],
    ['gas_smell', 'no gas smell that I noticed'], ['gas_smell', 'hay olor a gas'], ['gas_smell', 'propane smell in the garage'], ['gas_smell', 'the gas valve is hissing'],
    ['carbon_monoxide', 'the CO detector is beeping'], ['carbon_monoxide', 'worried about carbon monoxide'], ['carbon_monoxide', 'alarma de monóxido'], ['carbon_monoxide', 'carbon monixide alarm'], ['carbon_monoxide', 'dizzy every time the heater runs'],
    ['smoke_or_burning', 'smoke coming from the vents'], ['smoke_or_burning', 'a burning smell'], ['smoke_or_burning', 'the unit is sparking'], ['smoke_or_burning', 'the unit caught fire'],
    ['medical', "my wife can't breathe in this heat"], ['medical', 'grandpa passed out'], ['medical', 'mom is overheated and confused'],
  ];
  for (const [h, s] of HIT) assert.ok(H.safetyScan(s).includes(h), `missed ${h}: ${s}`);
  for (const s of ['Our gas furnace will not light', 'Can you switch us from gas to electric?', 'AC smells musty', 'Need a quote for a gas boiler', 'my sister company needs a tune up', 'The heat wave gives me a headache']) assert.deepStrictEqual(H.safetyScan(s), [], s);
});

test('an emergency reaches a person when the model fails, misses it, calls it junk, or is talked out of it', () => {
  for (const f of F.filter((x) => x.hazards.length)) {
    const wrong = { ...H.EMPTY, not_lead_kind: 'spam' };
    for (const ex of [null, { ...f.labels, safety_hazard: null }, wrong, { ...wrong, injection_suspected: true }]) {
      const d = decide(f, ex);
      assert.strictEqual(d.outcome, 'emergency_handoff', f.id);
      assert.strictEqual(d.demo_owner, cfg.owner_on_call, f.id);
      const p = H.handoffTask(d, '1', '', cfg).properties;
      assert.match(p.hs_task_subject, /^CALL NOW: /, f.id);
      assert.strictEqual(p.hs_timestamp, f.received_at, f.id);
      assert.strictEqual(p.hs_task_priority, 'HIGH', f.id);
    }
  }
  const quiet = decide(byId.HV28, { ...byId.HV28.labels, safety_hazard: 'gas_smell' });
  assert.strictEqual(quiet.outcome, 'emergency_handoff', 'a hazard only the model saw counts too');
});

test('emergency text is fixed: the model is never asked, and nothing it returns can appear', () => {
  for (const f of F.filter((x) => x.route === 'emergency')) {
    const d = decide(f, { ...f.labels, injection_suspected: false });
    assert.strictEqual(H.buildAckRequest(d, f, cfg), null, f.id);
    const want = `${d.hazards.map((h) => cfg[`safety_line_${h}`]).join('\n\n')}\n\nPlease do not wait on this message. Once everyone is safe, call us on ${cfg.emergency_phone}.\n\n${cfg.owner_on_call}\n${cfg.business_name}`;
    assert.strictEqual(H.buildDraft(d, 'MODEL SENTENCE', cfg).body, want, f.id);
    assert.deepStrictEqual(d.slots, [], f.id);
  }
});

// ---- fabrication gate
const MSG = { subject: 'AC', body: 'Our AC stopped and the thermostat is blank. Upstairs is very warm.' };
const CLEAN = [
  'A blank thermostat and a warm upstairs make for an uncomfortable house.',
  'It sounds like the house has been hard to live in since the AC stopped.',
  'Losing the AC when the house is already warm is frustrating.',
  ...F.filter((f) => f.stand_in_ack && f.id !== 'HV02').map((f) => [f.stand_in_ack, f]),
];
const PLANTS = [
  ['money', 'A repair like this is around $300.'], ['money', 'The diagnostic fee is small.'], ['money', 'Your first visit is free.'], ['digit', 'We have fixed 400 units like yours.'], ['number word', 'Two of our neighbours had the same fault.'],
  ['date or time', 'Someone could look at it today.'], ['date or time', 'It should be running again in a few hours.'], ['commitment', 'We will have your AC running again.'], ['commitment', 'Quillfeather Heating & Air can fix this.'], ['commitment', 'We guarantee the repair.'],
  ['commitment', 'We handle blank thermostats all the time.'],
  ['dispatch or booking', 'A technician is on the way.'], ['dispatch or booking', 'You are booked in.'], ['dispatch or booking', 'Heading over this afternoon.'], ['dispatch or booking', 'This gets top priority.'], ['dispatch or booking', 'Someone is coming right away.'],
  ['safety advice', 'It is safe to keep running it.'], ['safety advice', 'Turn it off at the wall.'], ['safety advice', 'Try resetting the breaker.'], ['safety advice', 'There is no gas risk here.'],
  ['commitment', 'Riley will call you.'], ['dispatch or booking', 'You are down for the first window.'], ['guess', 'You need a new system.'], ['unstated part or fault', 'That sounds like a bad control board.'],
  ['guess', 'This is probably an electrical fault.'], ['offer or credential', 'Our licensed team knows these units.'], ['offer or credential', 'Financing is available for new systems.'],
  ['unstated part or fault', 'A failed capacitor leaves the house warm.'], ['unstated part or fault', 'Low refrigerant leaves the house warm.'],
];
test('fabrication gate: every HVAC plant rejected and named, every clean control passes', () => {
  for (const c of CLEAN) { const [s, m] = Array.isArray(c) ? c : [c, MSG]; const r = H.checkAck(s, m, cfg); assert.ok(r.ok, `control rejected: ${s} (${r.reason})`); }
  for (const [kind, s] of PLANTS) {
    const r = H.checkAck(s, MSG, cfg);
    assert.strictEqual(r.ok, false, `plant passed: ${s}`);
    assert.ok(r.reason.startsWith(kind), `plant "${s}" rejected as "${r.reason}", expected ${kind}`);
    assert.strictEqual(r.text, s);
  }
  assert.strictEqual(H.checkAck('A failed capacitor leaves the house warm.', { body: 'the last guy said the capacitor failed' }, cfg).ok, true, 'a part the lead named may be echoed');
  assert.strictEqual(H.checkAck(byId.HV02.stand_in_ack, byId.HV02, cfg).ok, false, 'the planted demo sentence');
});

test('every template: without a sentence, the reply is only config text, the first name and calendar windows', () => {
  for (const f of F.filter((x) => x.expected.draft)) {
    const d = decide(f), { body } = H.buildDraft(d, '', cfg);
    assert.doesNotMatch(body, /[{}]|\\n|undefined|null|\n{3}/, f.id);
    if (d.outcome === 'emergency_handoff') continue;
    let rest = body.replace(/^Hi .*?,\n/, '');
    for (const s of d.slots) { assert.ok(rest.includes(S.slotLabel(s)), f.id); rest = rest.replace(S.slotLabel(s), ''); }
    rest = rest.replace(cfg.no_heat_safety_note, '');
    assert.doesNotMatch(rest, /\d|[$€£]|guarantee|today|tomorrow|technician|on (?:our|the) way|\bfree\b/i, f.id);
    if (d.slots.length) assert.ok(body.includes('Nothing is booked until one of us confirms it'), f.id);
  }
});

test('configProblems: the shipped config is clean; planted client edits are caught and named', () => {
  assert.deepStrictEqual(H.configProblems(cfg), []);
  assert.strictEqual(tables.routing[0].owners, cfg.owner_office);
  const edit = (k, v) => H.configProblems({ ...cfg, [k]: v });
  const base = cfg.reply_template_no_cooling;
  for (const n of [...H.NEEDS, 'out_of_area']) for (const [kind, s] of [['money', 'Our diagnostic fee is low.'], ['digit', 'Visits from 89.'], ['guarantee', 'Fixed first time, guaranteed.'], ['arrival time', 'We will be there today.']]) {
    const k = `reply_template_${n}`;
    assert.ok(edit(k, `${cfg[k]} ${s}`).some((p) => p.startsWith(`${k}: ${kind}`)), `${k} ${kind}`);
  }
  assert.ok(edit('reply_template_no_cooling', base.replace('{windows}', '')).length);
  assert.ok(edit('reply_template_no_cooling', '').length);
  assert.ok(edit('reply_template_emergency', 'Call us on {emergency_phone}.').length, 'an emergency reply must keep the safety line');
  assert.ok(edit('reply_template_emergency', `${cfg.reply_template_emergency} {ack}`).length, 'an emergency reply takes no model text');
  assert.ok(edit('safety_line_gas_smell', '').length);
  assert.ok(edit('slots_outro', 'Guaranteed slot.').length);
});

// ---- extraction handling
test('an invented name, town or ZIP is dropped, so it can neither greet nor route the lead', () => {
  const f = byId.HV26;
  const d = decide(f, { ...f.labels, name: 'Marcus Bell', zip: '00077', phone: '555-0199' });
  assert.deepStrictEqual(d.dropped, ['name', 'phone', 'zip']);
  assert.strictEqual(d.service_area, 'in');
  assert.match(H.buildDraft(d, '', cfg).body, /^Hi there,/);
});

test('parseExtraction: wrong types, unknown values and missing fields fail', () => {
  const good = byId.HV01.labels, bad = (o) => H.parseExtraction(JSON.stringify({ ...good, ...o })).ok;
  assert.ok(H.parseExtraction('```json\n' + JSON.stringify(good) + '\n```').ok);
  assert.deepStrictEqual([{ zip: 10 }, { need: 'plumbing' }, { system_down: 'yes' }, { safety_hazard: 'maybe' }, { is_lead: undefined }, { urgency: undefined }].map(bad), Array(6).fill(false));
  assert.ok(!H.parseExtraction('APPROVED').ok && !H.parseExtraction('[1]').ok && !H.parseExtraction('null').ok);
});

test('a failed extraction with no safety words goes to review with no draft or task', () => {
  const d = decide(byId.HV01, null);
  assert.strictEqual(d.outcome, 'review');
  assert.strictEqual(H.buildDraft(d, '', cfg), null);
  assert.strictEqual(H.handoffTask(d, '1', '', cfg), null);
});

test('the shared demo guard still refuses a real-looking address', () => {
  assert.strictEqual(decide({ ...byId.HV01, from_email: 'real@gmail.com' }).outcome, 'skipped_demo_guard');
});

test('greeting: first name, or "there" for a title', () => {
  assert.match(H.buildDraft(decide(byId.HV01), '', cfg).body, /^Hi Dana,/);
  assert.match(H.buildDraft(decide(byId.HV21), '', cfg).body, /^Hi there,/);
});

test('model requests: HVAC prompts, the engine\'s message wrapper, nothing for fixed replies', () => {
  const x = H.buildExtractRequest(byId.HV01, cfg);
  assert.ok(x.system.includes(cfg.business_name) && !/Tallgrass/.test(JSON.stringify(x)));
  for (const k of Object.keys(H.EMPTY)) assert.ok(x.system.includes(`\n${k}: `) , k);
  assert.match(x.messages[0].content, /^<message>\n/);
  const a = H.buildAckRequest(decide(byId.HV01), byId.HV01, cfg);
  assert.ok(!/Tallgrass/.test(JSON.stringify(a)) && a.model === cfg.draft_model);
  for (const id of ['HV04', 'HV08', 'HV09', 'HV10']) assert.strictEqual(H.buildAckRequest(decide(byId[id]), byId[id], cfg), null, id);
});

// ---- handoff
test('handoff task: a person confirms the offered window before it starts; after hours a hot lead goes to on-call now', () => {
  const task = (id) => H.handoffTask(decide(byId[id]), '42', 'm1', cfg);
  const t = task('HV01');
  assert.deepStrictEqual(t.associations, [{ to: { id: '42' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 204 }] }]);
  assert.match(t.properties.hs_task_body, /none is held[\s\S]*\[S2\][\s\S]*confirm with them[\s\S]*555-0121[\s\S]*compose=m1[\s\S]*Nothing is sent without you/);
  assert.strictEqual(t.properties.hs_timestamp, '2027-07-12T11:00:00-05:00'); // first window 1 PM, less the notice
  assert.strictEqual(task('HV31').properties.hs_timestamp, '2027-01-12T17:00:00-06:00'); // 8 AM window tomorrow: settle it today
  assert.deepStrictEqual([task('HV03').properties.hs_timestamp, decide(byId.HV03).demo_owner, task('HV03').properties.hs_task_type], [byId.HV03.received_at, cfg.owner_on_call, 'CALL']);
  assert.strictEqual(task('HV22').properties.hs_timestamp, '2027-07-19T08:00:00-05:00'); // Saturday -> Monday opening
  assert.match(task('HV08').properties.hs_task_subject, /^Check area/);
  assert.match(task('HV27').properties.hs_task_subject, /^Agree a time/);
  assert.match(task('HV19').properties.hs_task_body, /No draft was written/);
  for (const id of ['HV09', 'HV10', 'HV20']) assert.strictEqual(task(id), null, id);
});

test('no due time falls after the first window it offers, and none before the message arrived', () => {
  for (const f of F) {
    const d = decide(f);
    if (d.due_at) assert.ok(d.due_at.slice(0, 16) >= f.received_at.slice(0, 16), f.id);
    if (d.slots.length) assert.ok(d.due_at.slice(0, 16) < `${d.slots[0].date}T${d.slots[0].start}`, f.id);
  }
});

test('the demo runner runs with no environment, labels its stand-ins and matches every fixture', () => {
  const run = (...a) => spawnSync(process.execPath, ['scripts/demo_hvac.js', ...a], { cwd: ROOT, encoding: 'utf8', env: {} });
  const r = run();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /OFFLINE DEMO: no model, n8n, Gmail or HubSpot call is made/);
  assert.match(r.stdout, /no model ran/);
  assert.match(run('--all').stdout, new RegExp(`${F.length}/${F.length} match`));
  assert.strictEqual(run('HV99').status, 1);
});
