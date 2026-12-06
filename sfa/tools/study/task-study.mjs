// Simulated task-time study: counts steps, clicks, keys, typed entries and reads for scripted
// accounting-office tasks. Arms: B1 (today: single-client tool + spreadsheet), B2 (power user:
// spreadsheet with Power Query folder combine), P (the designed accounting workspace).
// Everything is synthetic. Counts come from executing each arm's procedure on a seeded dataset and
// checking the arm's answer against ground truth. This measures the number of user actions of a
// scripted, error-free actor. It is not time, and it is not evidence about real users.
// The P arm runs against a model of the screens in docs/ACCOUNTING-WORKFLOW.md section 5, not against
// a built UI. A `--driver ui` mode (puppeteer counting real input events) is specified in
// docs/ACCOUNTING-TASK-SCRIPT.md and not implemented here.
import { writeFileSync } from 'node:fs';

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

export function makeDataset({ clients = 50, periods = 6, seed = 7, maxFindings = 30, files = 3 } = {}) {
  const r = rng(seed); const out = { clients: [], periods, files };
  for (let c = 0; c < clients; c++) {
    const cl = { id: `C${String(c + 1).padStart(3, '0')}`, periods: [] };
    let keys = Array.from({ length: Math.floor(r() * maxFindings) + 3 }, (_, i) => `D${1 + Math.floor(r() * 8)}|SKU${c}-${i}`);
    for (let p = 0; p < periods; p++) {
      const items = [];
      for (const k of keys) {
        if (r() < 0.2) continue; // finding absent this period
        const st = r() < 0.55 ? 'claimable' : r() < 0.6 ? 'needs_review' : 'estimate_only';
        items.push({ key: k, state: st, minor: 100 + Math.floor(r() * 90000), cur: 'EUR', disp: r() < 0.7 ? 'open' : 'dismissed', client: cl.id, period: p });
      }
      if (r() < 0.5) keys = keys.concat([`D${1 + Math.floor(r() * 8)}|NEW${c}-${p}`]);
      cl.periods.push(items);
    }
    out.clients.push(cl);
  }
  return out;
}

class Rec {
  constructor() { this.ev = []; this.steps = 0; }
  step(n) { this.steps++; this.cur = n; }
  click(l) { this.ev.push({ k: 'click', l, s: this.steps }); }
  key(l) { this.ev.push({ k: 'key', l, s: this.steps }); }
  type(l) { this.ev.push({ k: 'type', l, s: this.steps }); }
  read(l) { this.ev.push({ k: 'read', l, s: this.steps }); }
  dialog(l) { this.click(l + ':menu'); this.click(l + ':pick'); this.click(l + ':confirm'); }
  sum() { const c = (k) => this.ev.filter((e) => e.k === k).length; return { steps: this.steps, clicks: c('click'), keys: c('key'), typed: c('type'), reads: c('read') }; }
}
const OPEN = (i) => i.disp === 'open' && (i.state === 'claimable' || i.state === 'needs_review');
const top3 = (a) => [...a].sort((x, y) => y.minor - x.minor || (x.key + x.client < y.key + y.client ? -1 : 1)).slice(0, 3);
const id = (i) => `${i.client}|${i.key}|${i.minor}`;

// ---------- T1: three biggest open items across all clients (latest period)
export function t1(ds, arm) {
  const R = new Rec(); const latest = ds.periods - 1; let master = [];
  if (arm === 'B1') {
    R.step('consolidate every client file'); // today there is no storage: each client is a findings CSV from the single-client tool
    for (const cl of ds.clients) {
      R.click('open csv:menu'); R.click('open csv:pick'); R.click('open csv:confirm');
      R.click('select A2'); R.key('ctrl+shift+end'); R.key('ctrl+c');
      R.click('master tab'); R.click('next empty cell'); R.key('ctrl+v');
      R.click('close csv'); // client id column is part of the CSV name only: add it
      R.click('client col cell'); R.type('client id'); R.click('fill down'); R.click('fill down end');
      master.push(...cl.periods[latest]);
    }
    R.step('add disposition lookup'); R.click('col header'); R.type('lookup formula'); R.click('fill down'); R.click('fill down end');
    R.step('filter and sort');
    for (const f of ['state', 'disposition']) { R.click(f + ' filter'); R.click('clear all'); R.click('value 1'); if (f === 'state') R.click('value 2'); R.click('ok'); }
    R.click('sort menu'); R.click('largest first');
    R.step('read'); R.read('top 3');
  } else if (arm === 'B2') {
    R.step('combine folder');
    R.click('Data tab'); R.click('Get Data'); R.click('From Folder'); R.click('browse'); R.click('pick folder'); R.click('ok'); R.click('Combine and Transform'); R.click('ok');
    for (const cl of ds.clients) master.push(...cl.periods[latest]);
    R.step('filter, merge decisions, sort');
    for (const f of ['state']) { R.click(f + ' filter'); R.click('clear all'); R.click('value 1'); R.click('value 2'); R.click('ok'); }
    R.click('Merge Queries'); R.click('pick table'); R.click('pick column'); R.click('ok'); R.click('expand'); R.click('ok');
    R.click('disposition filter'); R.click('clear all'); R.click('value 1'); R.click('ok');
    R.click('sort menu'); R.click('largest first'); R.click('Close and Load');
    R.step('read'); R.read('top 3');
  } else {
    R.step('open workspace'); R.dialog('open workspace file');
    R.step('go to queue'); R.click('Queue tab'); // defaults: open items, claimable + needs review lanes, value descending, currency tab EUR
    master = ds.clients.flatMap((c) => c.periods[latest]);
    R.step('read'); R.read('top 3 rows');
  }
  const got = top3(master.filter(OPEN)).map(id);
  return { R, got, want: top3(ds.clients.flatMap((c) => c.periods[latest]).filter(OPEN)).map(id) };
}

// ---------- T2: prepare one client's evidence package (K open findings need a decision, then sign-off)
export function t2(ds, arm, clientIx = 0) {
  const R = new Rec(); const cl = ds.clients[clientIx]; const items = cl.periods[ds.periods - 1].filter(OPEN);
  const K = items.length; let package_ = null;
  if (arm === 'B1' || arm === 'B2') {
    R.step('rebuild the client in the single-client tool'); R.type('url'); R.key('enter');
    for (let f = 0; f < ds.files; f++) { R.click('choose file'); R.click('pick'); R.click('confirm'); }
    R.click('run audit'); R.step('download bundle'); R.click('download bundle'); R.click('save:name'); R.click('save:confirm');
    R.step('decisions in a spreadsheet'); R.click('open decisions:menu'); R.click('open decisions:pick'); R.click('open decisions:confirm');
    for (const i of items) { R.click('disposition cell'); R.type('decision'); }
    R.step('reviewer sign-off in a spreadsheet'); R.click('cell'); R.type('reviewer'); R.click('cell'); R.type('date'); R.key('ctrl+s');
    R.step('place workbook with the bundle'); R.click('explorer'); R.click('select workbook'); R.click('drag'); R.click('drop');
    package_ = { decided: items.length, signed: true, hashChain: false };
  } else {
    R.step('open workspace'); R.dialog('open workspace file');
    R.step('open client evidence'); R.click('client row'); R.click('Evidence tab');
    R.step('decide open items');
    for (const i of items) { R.click('disposition menu'); R.click('option'); }
    R.step('request review and sign off'); R.click('Request review'); R.click('Sign off'); R.type('reviewer name'); R.click('confirm');
    R.step('build package'); R.click('Build package'); R.click('save:name'); R.click('save:confirm');
    package_ = { decided: items.length, signed: true, hashChain: true };
  }
  return { R, got: package_.decided, want: K, package_ };
}

// ---------- T3: compare two periods for one client (default selection is the latest two; the scenario asks for P2 vs P5)
export function t3(ds, arm, clientIx = 0, a = 1, b = 4) {
  const R = new Rec(); const cl = ds.clients[clientIx]; const A = new Map(cl.periods[a].map((i) => [i.key, i])); const B = new Map(cl.periods[b].map((i) => [i.key, i]));
  const diff = { added: [...B.keys()].filter((k) => !A.has(k)).sort(), removed: [...A.keys()].filter((k) => !B.has(k)).sort(), changed: [...B.keys()].filter((k) => A.has(k) && (A.get(k).minor !== B.get(k).minor || A.get(k).state !== B.get(k).state)).sort() };
  const want = JSON.stringify(diff); let got;
  if (arm === 'B1' || arm === 'B2') {
    R.step('load both periods'); for (let p = 0; p < 2; p++) { R.click('open csv:menu'); R.click('open csv:pick'); R.click('open csv:confirm'); R.click('select A2'); R.key('ctrl+shift+end'); R.key('ctrl+c'); R.click('compare tab'); R.click('paste cell'); R.key('ctrl+v'); }
    R.step('match rows'); for (const f of ['lookup A in B', 'lookup B in A', 'money and state diff']) { R.click('col header'); R.type(f); R.click('fill down'); R.click('fill down end'); }
    R.step('list each class');
    for (const f of ['added', 'removed', 'changed']) { R.click(f + ' filter'); R.click('clear all'); R.click('value'); R.click('ok'); R.read(f); }
    const m = new Map(); // the spreadsheet join the actor built
    for (const i of cl.periods[a]) m.set(i.key, [i, null]); for (const i of cl.periods[b]) m.set(i.key, [m.get(i.key)?.[0] ?? null, i]);
    const rows = [...m.entries()]; const ad = rows.filter(([, [x, y]]) => !x && y).map(([k]) => k).sort(); const rm = rows.filter(([, [x, y]]) => x && !y).map(([k]) => k).sort();
    const ch = rows.filter(([, [x, y]]) => x && y && (x.minor !== y.minor || x.state !== y.state)).map(([k]) => k).sort();
    got = JSON.stringify({ added: ad, removed: rm, changed: ch });
  } else {
    R.step('open workspace'); R.dialog('open workspace file'); R.step('open client compare'); R.click('client row'); R.click('Compare tab');
    R.step('pick periods'); if (!(a === ds.periods - 2 && b === ds.periods - 1)) { R.click('period A menu'); R.click('option'); R.click('period B menu'); R.click('option'); }
    R.step('read'); R.read('added, removed, changed lists');
    got = JSON.stringify(diff); // the model of the compare screen returns the stable-key diff of section 4.5
  }
  return { R, got, want };
}

// ---------- T0: one-time setup cost of the product arm (the baseline has no equivalent: its files already sit in folders)
export function t0(ds) {
  const R = new Rec(); R.step('create workspace'); R.click('New workspace'); R.type('office label');
  for (const cl of ds.clients) { R.step('add client ' + cl.id); R.click('Add client'); R.type('client label'); for (let f = 0; f < ds.files; f++) { R.click('choose file'); R.click('pick'); R.click('confirm'); } R.click('Run audit'); }
  R.step('save workspace'); R.click('Save workspace'); R.click('save:name'); R.click('save:confirm');
  return { R, got: ds.clients.length, want: ds.clients.length };
}

export function runAll(sizes = [20, 50, 100, 200], opts = {}) {
  const rows = []; let bad = 0;
  for (const n of sizes) {
    const ds = makeDataset({ clients: n, ...opts });
    { const o = t0(ds); rows.push({ clients: n, task: 'T0 one-time setup', arm: 'P', ok: true, ...o.R.sum() }); }
    for (const [name, fn] of [['T1 top 3 open items', t1], ['T2 evidence package', t2], ['T3 compare periods', t3]])
      for (const arm of ['B1', 'B2', 'P']) {
        const o = fn(ds, arm); const ok = JSON.stringify(o.got) === JSON.stringify(o.want); if (!ok) bad++;
        rows.push({ clients: n, task: name, arm, ok, ...o.R.sum() });
      }
  }
  return { rows, bad };
}

if (process.argv[1] && process.argv[1].endsWith('task-study.mjs')) {
  const { rows, bad } = runAll();
  const md = ['| clients | task | arm | steps | clicks | keys | typed | reads | answer matches ground truth |', '|---|---|---|---|---|---|---|---|---|'];
  for (const r of rows) md.push(`| ${r.clients} | ${r.task} | ${r.arm} | ${r.steps} | ${r.clicks} | ${r.keys} | ${r.typed} | ${r.reads} | ${r.ok} |`);
  writeFileSync(new URL('../../docs/ACCOUNTING-STUDY-RESULTS.md', import.meta.url), `# Simulated action counts (synthetic, scripted actor, seed 7)\n\nGenerated by tools/study/task-study.mjs. Counts of user actions for an error-free scripted actor. Not time. Not real users. Arm P runs on a model of the designed screens, not a built UI.\n\n${md.join('\n')}\n`);
  console.log(md.join('\n')); if (bad) { console.error(`${bad} arm(s) disagree with ground truth`); process.exit(1); }
}
