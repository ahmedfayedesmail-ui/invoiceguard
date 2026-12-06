// Inbox status-file interface for a workspace host. Single-user, in-memory only. Pain records R3#1+#2.
import { exportStatus as encode, importStatus as merge } from '../../src/office/case-state.js';

export function createStatusBridge({ events: initial = [], onChange = () => {} } = {}) {
  let events = merge([], encode(initial)).events;
  let saved = new Set(events.map((e) => e.id));
  const isDirty = () => events.some((e) => !saved.has(e.id));
  const notify = (before) => { if (before !== encode(events) + isDirty()) onChange({ isDirty: isDirty(), events: structuredClone(events) }); };
  const signature = () => encode(events) + isDirty();
  return {
    isDirty,
    getEvents: () => structuredClone(events),
    setEvents(next) { const before = signature(); const validated = merge([], encode(next)).events; events = validated; notify(before); },
    exportStatus: () => encode(events), // Building bytes is not evidence the browser downloaded them.
    markExported(text) { // Host calls only after handing this exact export to the browser's download flow.
      if (text !== encode(events)) throw new Error('The status changed since this export was built. Export it again.');
      const before = signature(); saved = new Set(events.map((e) => e.id)); notify(before);
    },
    importStatus(bytes) {
      const text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const parsed = merge([], text); // Validate the whole file before mutating anything.
      const result = merge(events, text); const before = signature();
      events = result.events; for (const e of parsed.events) saved.add(e.id);
      notify(before); return { added: result.added, duplicates: result.duplicates };
    },
  };
}
