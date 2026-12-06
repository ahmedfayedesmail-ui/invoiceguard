// Host for the Attention Inbox. Two data sources, always named in the header: a workspace file the person opens
// (real items from their own stored periods; the bytes stay in this tab) or the labelled synthetic sample.
// Case events live in memory and in the status file the person saves; the page stores nothing and sends nothing.
import { mountAttention } from './attention-screen.js';
import { createStatusBridge } from './attention-status.js';
import { demoWorld } from './attention-demo.js';
import { worldFromWorkspace } from './attention-workspace.js';
import { makeCaseEvent, bulkAskClient, exportStatus, importStatus, rowKey } from '../../src/office/case-state.js';
import { buildProcessLens } from '../../src/office/process-lens.js';
import { renderProcess } from './process-view.js';

let world = demoWorld(); let events = world.events; let savedIds = new Set(events.map((e) => e.id)); let dirty = false;
const statusBridge = createStatusBridge({ events });
const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();
const savedEl = document.getElementById('a-saved');
const sourceEl = document.getElementById('a-source');
const startNote = document.getElementById('a-start-note');
const unsaved = () => events.filter((e) => !savedIds.has(e.id)).length;
const mark = () => { statusBridge.setEvents(events); const n = unsaved(); dirty = n > 0; savedEl.textContent = n ? `Status: NOT SAVED. ${n} ${n === 1 ? 'change exists' : 'changes exist'} only in this page.` : 'Status: nothing unsaved.'; renderProcessNow(); };
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
const download = (name, text) => { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
const itemOf = (key) => world.items.find((i) => rowKey(i) === key);
// The process lens reads only the case events recorded here; it never reads a clock (the host supplies generatedAt).
const processHost = document.getElementById('process');
const renderProcessNow = () => renderProcess(processHost, buildProcessLens({ events, generatedAt: nowIso() }));

const screen = mountAttention(document.getElementById('inbox'), {
  getWorld: () => ({ items: world.items, events, coverage: world.coverage, rejected: world.rejected, asOf: today() }),
  onAction: async ({ key, input }) => { const item = itemOf(key); if (!item) throw new TypeError('case: item not found'); events = [...events, makeCaseEvent({ item, input, at: nowIso() })]; mark(); return 'Recorded. The amount and its evidence class are unchanged.'; },
  onBulk: async ({ keys, action, by, reason, askedOn, followUpOn }) => { const r = bulkAskClient({ events, items: world.items, keys, by, reason, askedOn, followUpOn, at: nowIso() }); events = r.events; mark(); return `Recorded for ${r.applied} ${r.applied === 1 ? 'item' : 'items'}.` + (r.skipped.length ? ` ${r.skipped.length} skipped because they were no longer new.` : ''); },
  onExport: () => { const text = exportStatus(events); download('sfa-inbox-status.json', text); savedIds = new Set(events.map((e) => e.id)); statusBridge.markExported(text); mark(); return `Status file built (${events.length} ${events.length === 1 ? 'event' : 'events'}) and handed to your browser's downloads. It holds your notes and reasons about client work; this page cannot see where it went.`; },
  onImport: (text) => { const r = importStatus(events, text); events = r.events; mark(); return `Status file imported: ${r.added} added, ${r.duplicates} already here.`; },
});

// Switching the data source starts the case list fresh: events recorded against one data set never leak into another.
// The person's own record moves only through the status file they save and open themselves.
const setWorld = (w, sourceText, noteText) => {
  world = { items: w.items ?? [], coverage: w.coverage ?? [], rejected: w.rejected ?? [] };
  events = w.events ?? []; savedIds = new Set(events.map((e) => e.id));
  sourceEl.textContent = sourceText;
  startNote.textContent = noteText;
  mark(); screen.refresh();
};
const demoSource = () => setWorld(demoWorld(), 'Synthetic sample data. Not your clients, not evidence of anything.', 'To triage real work, open a workspace file you saved in the client workspace.');
const workspaceSource = async (bytes) => {
  const w = await worldFromWorkspace(bytes);
  const setAside = w.skipped.total ? ` ${w.skipped.total} advisory ${w.skipped.total === 1 ? 'finding was' : 'findings were'} set aside (they carry no action).` : '';
  const problems = w.rejected.length ? ` ${w.rejected.length} ${w.rejected.length === 1 ? 'entry is' : 'entries are'} listed below with a reason instead of being dropped.` : '';
  setWorld(w, `Workspace "${w.workspaceLabel}": ${w.clients} ${w.clients === 1 ? 'client' : 'clients'}, ${w.periods} ${w.periods === 1 ? 'period' : 'periods'}. Read from the file you opened; nothing is uploaded.`,
    `Case notes start empty; open the status file you saved beside this workspace to pair earlier notes.${setAside}${problems}`);
};
document.getElementById('a-open-ws').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { await workspaceSource(new Uint8Array(await f.arrayBuffer())); } catch (err) { startNote.textContent = 'That file was refused and nothing changed: ' + String(err?.message ?? err); }
});
document.getElementById('a-open-demo').addEventListener('click', demoSource);

// test hooks only; nothing is stored
window.__sfaInbox = { screen, statusBridge, exportText: () => exportStatus(events), openWorkspaceBytes: workspaceSource, reset: (w) => { setWorld({ items: w.items ?? [], coverage: w.coverage ?? [], rejected: w.rejected ?? [], events: [] }, sourceEl.textContent, startNote.textContent); } };
demoSource();
