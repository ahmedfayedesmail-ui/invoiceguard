// Delivery 10, item 4. "If the file itself is wrong, upload it again" belongs only where a file really is wrong on its own. A settlement carried by
// more than one file is not wrong: re-uploading a part changes nothing, and telling a person to do it is a dead end dressed as advice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filesReconcileCause, filesReconcileHelp } from '../../src/office/signoff.js';

const runWith = (statuses) => ({ report: { reliable: false, ok: true, findings: [], health: { files: statuses.map((s, i) => ({ file: i, reconcile: [{ settlementId: '9001', status: s }] })) } } });

test('UPLOAD-1 a held split never carries the re-upload remedy', () => {
  const run = runWith(['split_unverified', 'split_unverified']);
  for (const text of [filesReconcileCause(run), filesReconcileHelp(run)]) {
    assert.ok(!/upload (it|them) again/i.test(text), 'a held split tells a person to upload again: ' + text);
    assert.match(text, /more than one file carries its settlement/, 'the cause names the split');
    assert.match(text, /bring the other parts, or confirm that these files are all of it/i, 'the remedy is the one that can lift it');
  }
});

test('UPLOAD-2 a file that is wrong on its own does carry it', () => {
  const run = runWith(['mismatch']);
  for (const text of [filesReconcileCause(run), filesReconcileHelp(run)]) {
    assert.match(text, /upload it again/i, 'the own-mismatch hold keeps its remedy: ' + text);
  }
});

test('UPLOAD-3 a period with both holds names each remedy against its own cause', () => {
  const text = filesReconcileCause(runWith(['mismatch', 'split_unverified']));
  assert.match(text, /upload it again/i, 'the own-mismatch half keeps its remedy');
  assert.match(text, /bring the other parts,? or confirm that these files are all of it/i, 'the split half keeps its own');
  assert.match(text, /for a file whose own lines do not equal its total/i, 'the sentence says which remedy belongs to which cause');
});

test('UPLOAD-4 no hold at all still reads as the combined sentence, never as a bare instruction', () => {
  const text = filesReconcileCause({ report: { health: { files: [] } } });
  assert.ok(typeof text === 'string' && text.length > 40, 'there is always a sentence');
});
