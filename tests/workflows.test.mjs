// Static lint of the n8n workflow exports: wiring, cross-workflow references, the
// write/retry rule from NEXT.md, the run-log schema, and what must never be committed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadWorkflows, workflow, node, isTrigger, runCodeNode } from './helpers.mjs';

const all = loadWorkflows();
const ids = new Set(all.map(({ wf }) => wf.id));
const importScript = readFileSync(join(ROOT, 'scripts', 'import.sh'), 'utf8');

const SHEET_ID = '1tf-R3Nx1leSg4i4rBwCq8XzItWzUk-qID06-js_AOcY';
// Phase 1 spine columns (A:G), then Phase 2 (score .. output_tokens) and Phase 3 (draft_id .. approval_at): 19 columns, A:S.
const SPINE_COLUMNS = ['time', 'source', 'source_id', 'outcome', 'time_to_draft_s', 'cost_usd', 'error'];
const RUN_COLUMNS = [
  ...SPINE_COLUMNS,
  'score', 'band', 'segment', 'demo_owner', 'input_tokens', 'output_tokens',
  'draft_id', 'thread_id', 'draft_check', 'task_id', 'approval', 'approval_at',
];
const REVIEW_COLUMNS = ['time', 'source', 'source_id', 'from', 'subject', 'reason', 'raw_output'];

describe('every workflow export', () => {
  test('workflow ids are unique', () => {
    assert.equal(ids.size, all.length);
  });

  for (const { file, wf } of all) {
    describe(file, () => {
      test('has id, name, nodes and connections, and is exported inactive', () => {
        assert.ok(wf.id && wf.name && Array.isArray(wf.nodes) && wf.connections);
        assert.equal(wf.active, false, 'activation happens on the instance, never via the export');
      });

      test('node names are unique', () => {
        const names = wf.nodes.map((n) => n.name);
        assert.equal(new Set(names).size, names.length);
      });

      test('every connection points at nodes that exist', () => {
        const names = new Set(wf.nodes.map((n) => n.name));
        for (const [from, outputs] of Object.entries(wf.connections)) {
          assert.ok(names.has(from), `connection from missing node "${from}"`);
          for (const branch of outputs.main ?? []) {
            for (const c of branch ?? []) assert.ok(names.has(c.node), `connection to missing node "${c.node}"`);
          }
        }
      });

      test('every non-trigger node is reachable (no orphaned steps)', () => {
        const targets = new Set(
          Object.values(wf.connections).flatMap((o) => (o.main ?? []).flat().map((c) => c.node)),
        );
        for (const n of wf.nodes) {
          if (!isTrigger(n)) assert.ok(targets.has(n.name), `"${n.name}" has no incoming connection`);
        }
      });

      test('credentials are references (id + name) only, never inline secrets', () => {
        for (const n of wf.nodes) {
          for (const [type, ref] of Object.entries(n.credentials ?? {})) {
            assert.deepEqual(Object.keys(ref).sort(), ['id', 'name'], `${n.name} ${type}`);
          }
        }
        const text = JSON.stringify(wf);
        assert.doesNotMatch(text, /"(access_?token|refresh_?token|client_?secret|api_?key|password)"\s*:/i);
        assert.doesNotMatch(text, /\bBearer\s+[A-Za-z0-9._-]{10,}/);
        assert.doesNotMatch(text, /\bpat-[a-z0-9]{2,}-[0-9a-f-]{20,}/i, 'HubSpot private app token');
        assert.doesNotMatch(text, /sk-ant-/);
      });

      // Reserved names only (RFC 2606): the .example TLD, or example.com and its subdomains, which the
      // HubSpot seeds use because HubSpot rejects the .example TLD as an invalid email.
      test('no real email address is committed (alerts use the __ALERT_TO__ placeholder)', () => {
        const addrs = JSON.stringify(wf).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
        const reserved = (a) => /\.example$/i.test(a) || /[@.]example\.com$/i.test(a);
        assert.deepEqual(addrs.filter((a) => !reserved(a)), []);
      });

      test('cross-workflow references resolve to a workflow in this repo', () => {
        for (const n of wf.nodes.filter((n) => n.type === 'n8n-nodes-base.executeWorkflow')) {
          assert.ok(ids.has(n.parameters.workflowId.value), `${n.name} calls unknown workflow`);
        }
        if (wf.settings?.errorWorkflow) assert.ok(ids.has(wf.settings.errorWorkflow));
      });

      test('Google Sheets and HTTP calls target the one run-log sheet', () => {
        for (const n of wf.nodes) {
          const doc = n.parameters?.documentId?.value;
          if (doc) assert.equal(doc, SHEET_ID, n.name);
          const url = n.parameters?.url;
          if (url?.includes('sheets.googleapis.com')) assert.ok(url.includes(SHEET_ID), n.name);
        }
      });
    });
  }
});

describe('NEXT.md rule: writes are idempotent and never retried; reads retry', () => {
  // A Google Sheets node with no operation set runs n8n's default, 'read' (approval-check's "Read run log").
  const sheetsOp = (n) => n.parameters.operation ?? 'read';
  const isWrite = (n) =>
    (n.type === 'n8n-nodes-base.googleSheets' && sheetsOp(n) !== 'read') ||
    (n.type === 'n8n-nodes-base.gmail' && n.parameters.operation === 'send');
  const isRead = (n) =>
    (n.type === 'n8n-nodes-base.googleSheets' && sheetsOp(n) === 'read') ||
    (n.type === 'n8n-nodes-base.gmail' && n.parameters.operation === 'getAll');

  for (const { file, wf } of all) {
    for (const n of wf.nodes) {
      if (isWrite(n)) {
        test(`${file}: write "${n.name}" has retryOnFail off`, () => assert.notEqual(n.retryOnFail, true));
      }
      if (isRead(n)) {
        test(`${file}: read "${n.name}" retries`, () => assert.equal(n.retryOnFail, true));
      }
    }
  }

  test('the run-log write is an upsert keyed on source_id, not a plain append', () => {
    const up = node(workflow('run-log-writer.json'), 'Upsert run');
    assert.equal(up.parameters.operation, 'appendOrUpdate');
    assert.deepEqual(up.parameters.columns.matchingColumns, ['source_id']);
  });
});

describe('run-log schema agrees everywhere', () => {
  const putBody = (wfFile, name) => JSON.parse(node(workflow(wfFile), name).parameters.jsonBody).values[0];

  test('the 19-column header (dev-rule-tabs) is exactly the columns the writer maps', () => {
    assert.deepEqual(putBody('dev-rule-tabs.json', 'Runs header'), RUN_COLUMNS);
    const cols = node(workflow('run-log-writer.json'), 'Upsert run').parameters.columns;
    assert.deepEqual(Object.keys(cols.value), RUN_COLUMNS);
    assert.deepEqual(cols.schema.map((c) => c.id), RUN_COLUMNS);
  });

  test('the Phase 1 init-headers row is a prefix of the wide header, so the widening never reorders columns', () => {
    assert.deepEqual(putBody('init-headers.json', 'Headers: runs'), SPINE_COLUMNS);
    assert.deepEqual(RUN_COLUMNS.slice(0, SPINE_COLUMNS.length), SPINE_COLUMNS);
  });

  test('the writer defaults every column a caller leaves out to empty, so a partial row (error handler) is safe', () => {
    const { value } = node(workflow('run-log-writer.json'), 'Upsert run').parameters.columns;
    for (const c of RUN_COLUMNS.filter((c) => c !== 'time')) assert.equal(value[c], `={{ $json.${c} ?? '' }}`, c);
  });

  test('error-handler "Error row" sends the spine columns the writer reads', () => {
    const fields = node(workflow('error-handler.json'), 'Error row').parameters.assignments.assignments.map((a) => a.name);
    assert.deepEqual(fields, SPINE_COLUMNS.filter((c) => c !== 'time')); // the writer stamps time itself
  });

  for (const file of ['intake-phase1.json', 'intake-hubspot-phase1.json']) {
    test(`${file}: every picked item goes to process-lead, which owns the log write`, () => {
      const wf = workflow(file);
      assert.deepEqual(wf.connections['Pick unseen'].main, [[{ node: 'Process lead', type: 'main', index: 0 }]]);
      assert.equal(node(wf, 'Process lead').parameters.workflowId.value, 'n1ProcessLead0001');
      assert.ok(!wf.nodes.some((n) => n.name === 'Write run log' || n.name === 'Shape log row'), 'no second writer in the intake');
    });
  }

  test('process-lead "Log rows" emits exactly the run-log columns (fresh, drafted and replayed leads)', () => {
    const pl = workflow('process-lead.json');
    assert.equal(pl.connections['Log rows'].main[0][0].node, 'Write run log');
    assert.equal(node(pl, 'Write run log').parameters.workflowId.value, 'n1RunLogWriter01');
    const rates = JSON.parse(readFileSync(join(ROOT, 'rules', 'rates.json'), 'utf8'));
    const model = rates[0].model;
    const range = (head, rows) => ({ values: [head, ...rows.map((r) => head.map((h) => r[h] ?? ''))] });
    const decided = (id, over = {}) => ({ source: 'gmail', source_id: id, outcome: 'contact_draft_pending', cost_usd: 0.001,
      score: 80, band: 'hot', segment: '50_to_500', demo_owner: 'Jordan', input_tokens: 500, output_tokens: 100, ...over });
    const out = runCodeNode(node(pl, 'Log rows'), { nodes: {
      'Load tables': [{ valueRanges: [
        range(['key', 'value'], [{ key: 'draft_model', value: model }]),
        range([], []), range([], []), range([], []),
        range(['model', 'input_per_mtok', 'output_per_mtok'], rates),
        range(RUN_COLUMNS, [{ source_id: 'old', outcome: 'draft_task_today', draft_id: 'd0', approval: 'pending' }]),
      ] }],
      'Draft results': [{ drafts: [{ source_id: 'new', draft_id: 'd1', thread_id: 't1', draft_check: 'ok', task_id: 'k1', time_to_draft_s: 8, usage: { input_tokens: 10, output_tokens: 5 } }] }],
      Decide: [decided('new'), decided('old'), decided('nolead', { outcome: 'not_a_lead', score: undefined })],
    } });
    assert.deepEqual(out.map((r) => r.source_id), ['new', 'old', 'nolead']);
    for (const r of out) assert.deepEqual(Object.keys(r).sort(), RUN_COLUMNS.filter((c) => c !== 'time').sort(), r.source_id);
    assert.equal(out[1].draft_id, 'd0', 'a replayed lead keeps its draft');
    assert.equal(out[0].approval, 'pending');
  });

  test('init-headers review row is exactly the columns process-lead writes to review', () => {
    assert.deepEqual(putBody('init-headers.json', 'Headers: review'), REVIEW_COLUMNS);
    const cols = node(workflow('process-lead.json'), 'Write review').parameters.columns;
    assert.deepEqual(Object.keys(cols.value), REVIEW_COLUMNS);
  });

  test('the clear ranges in dev-reset keep row 1 (headers) and cover every column of each tab', () => {
    const colLetter = (n) => String.fromCharCode(64 + n);
    const want = { runs: RUN_COLUMNS.length, review: REVIEW_COLUMNS.length };
    const urls = workflow('dev-reset-log.json').nodes.filter((n) => n.parameters.url).map((n) => n.parameters.url);
    assert.equal(urls.length, 2);
    for (const url of urls) {
      const [, tab, last] = url.match(/\/values\/(runs|review)!A2:([A-Z]):clear$/);
      assert.ok(last >= colLetter(want[tab]), `${tab} clear must reach column ${colLetter(want[tab])}`);
    }
  });
});

describe('spine wiring', () => {
  for (const file of ['intake-phase1.json', 'intake-hubspot-phase1.json']) {
    test(`${file}: scheduled intake routes failures to the error handler`, () => {
      const wf = workflow(file);
      assert.ok(wf.nodes.some((n) => n.type === 'n8n-nodes-base.scheduleTrigger'));
      assert.equal(wf.settings.errorWorkflow, 'n1ErrorHandler01');
    });

    test(`${file}: the run log is read once per poll, not once per item`, () => {
      assert.equal(node(workflow(file), 'Read run log').executeOnce, true);
      assert.equal(node(workflow(file), 'Read run log').alwaysOutputData, true, 'an empty log must not stop the run');
    });
  }

  test('Gmail intake filters by label NAME (label ids differ per account)', () => {
    const q = node(workflow('intake-phase1.json'), 'List labelled mail').parameters.filters.q;
    assert.equal(q, 'label:n1-lead');
  });

  test('the error handler logs even if the log write itself fails, and alerts only the placeholder', () => {
    const wf = workflow('error-handler.json');
    assert.equal(node(wf, 'Log the failure').onError, 'continueRegularOutput');
    assert.equal(node(wf, 'Alert owner').parameters.sendTo, '__ALERT_TO__');
    // Both IF branches converge on the log row: a throttled alert still logs.
    const branches = wf.connections['Send alert?'].main;
    assert.equal(branches[1][0].node, 'Error row');
    assert.equal(wf.connections['Alert owner'].main[0][0].node, 'Error row');
  });

  test('the error handler has no error workflow of its own (no alert loop)', () => {
    assert.equal(workflow('error-handler.json').settings.errorWorkflow, undefined);
  });

  test('import.sh publishes every workflow that is called or used as an error workflow', () => {
    const needed = new Set();
    for (const { wf } of all) {
      for (const n of wf.nodes.filter((n) => n.type === 'n8n-nodes-base.executeWorkflow')) {
        needed.add(n.parameters.workflowId.value);
      }
      if (wf.settings?.errorWorkflow) needed.add(wf.settings.errorWorkflow);
    }
    const published = importScript.match(/for id in ([^;]+);/)[1].trim().split(/\s+/);
    assert.deepEqual([...needed].sort(), [...published].sort());
  });
});
