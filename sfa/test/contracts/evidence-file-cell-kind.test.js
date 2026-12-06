// The evidence file picks a cell's style from a kind the builder sets, never from the column label (labels can carry seller wording).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidenceFile } from '../../src/report/evidence-file.js';
const html = (cells) => buildEvidenceFile({ rows: [{ row: 1, lineId: 'x', cells }] });
test('ECK-1 kind amount right-aligns whatever the label says', () => { assert.match(html([{ label: 'Whatever', kind: 'amount', value: '1' }]), /<td class="num">1</); });
test('ECK-2 a label that looks like an amount column gets no style without a kind', () => { const h = html([{ label: 'Amount', value: '2' }, { label: 'Total value', value: '3' }]); assert.match(h, /<td>2</); assert.match(h, /<td>3</); });
test('ECK-3 kind nowrap sets nowrap, an unknown kind sets nothing', () => { assert.match(html([{ label: 'x', kind: 'nowrap', value: 'a' }]), /<td class="nowrap">a</); assert.match(html([{ label: 'x', kind: 'bold', value: 'b' }]), /<td>b</); });
