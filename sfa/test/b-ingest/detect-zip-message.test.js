// A zip or a spreadsheet dropped on the page is refused with a next step. The sentence cannot see who made the file, so it must say both cases:
// a file the person built can be saved as text, and an export from Seller Central must be downloaded again unopened, because re-saving it in a
// spreadsheet can change its quoting and number formats. One unconditional "save it as text" is right for the first case and wrong for the second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectReportType } from '../../src/ingest/index.js';

const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00]);
const message = () => { const d = detectReportType(zipBytes); assert.equal(typeof d.message, 'string'); return d.message; };

test('a zip or spreadsheet file names both cases instead of one unconditional re-save', () => {
  const m = message();
  assert.match(m, /This is a spreadsheet or a zip file, not a tab-delimited report/);
  assert.match(m, /If you built this file yourself, save it as tab-delimited text from the program that made it/);
  assert.match(m, /If it came from Seller Central, download the report again and add it unopened/);
  assert.match(m, /re-saving an export in a spreadsheet can change its quoting and number formats/);
  assert.ok(!m.includes('not a tab-delimited report. Save the report as tab-delimited text from the program that made it, then add that file.'), 'the unconditional re-save instruction is still there');
});
