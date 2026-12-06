// Two conditions, two sentences, one test per direction. A held (completeness unproven) file must never be told to a person as
// "does not add up"; a file that does not add up must never be told as "completeness unproven".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(here, '../..', p), 'utf8');

const alertLines = (src) => src.split('\n').filter((l) => /report\.(reliable|addsUp|completenessChecked)/.test(l));

test('no customer sentence is chosen from `reliable` alone', () => {
  for (const f of ['src/workspace/workspace.js', 'src/office/review-packet.js']) {
    for (const l of alertLines(read(f))) {
      if (!/report\.reliable/.test(l) || !/(own\.unshift|C\.push|a\.add)/.test(l)) continue; // a line that chooses a sentence or an alert; `runHeld` only holds a figure, which is true for both conditions
      assert.ok(/addsUp/.test(l) && /completenessChecked/.test(l), f + ': a line reading report.reliable must also read addsUp and completenessChecked: ' + l.trim().slice(0, 140));
    }
  }
});

test('held-for-completeness and does-not-add-up read as different sentences on the review packet and the workspace', () => {
  const rp = read('src/office/review-packet.js');
  assert.match(rp, /completenessChecked === false\) C\.push\('- The run could not check that the settlement files are complete\. A person has to confirm the set/);
  assert.match(rp, /report\.addsUp === false[^\n]*C\.push\('- The run reports that the settlement file does not add up/);
  const ws = read('src/workspace/workspace.js');
  assert.match(ws, /report\.completenessChecked === false\) a\.add\('unverified_file'\)/);
  assert.match(ws, /report\.addsUp === false[^\n]*a\.add\('unreliable_file'\)/);
  assert.ok(!/unreliable_file[^\n]*completenessChecked === false/.test(ws), 'the held condition does not add the does-not-add-up alert');
});
