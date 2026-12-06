// The router is the one place that says what a route key is. A page that parsed the address itself would be a second
// router, and a route key that kept its query fell through to not-found: a link to #/case?f=... rendered "Page not found".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { routeOf } from '../../web/app/router.js';

test('RT-1 a route key is the path without its query, and the query becomes the page\u2019s parameters', () => {
  const a = routeOf('#/case?f=73ecfe04');
  assert.equal(a.path, '/case', 'the key is the path, so a parameterised link finds its route');
  assert.equal(a.params.get('f'), '73ecfe04', 'the finding key arrives as a parameter');
  const b = routeOf('#/case?f=abc&p=2');
  assert.equal(b.path, '/case');
  assert.equal(b.params.get('p'), '2');
  assert.deepEqual([routeOf('#/').path, routeOf('').path, routeOf('#').path], ['/', '/', '/'], 'an empty address is the home route');
  assert.equal(routeOf('#/process').params.toString(), '', 'a route with no query has no parameters');
});

test('RT-2 the case page is a route, the findings row links to it, and the page reads its key from ctx.params', () => {
  const read = (p) => fs.readFileSync(path.resolve(import.meta.dirname, '../../web/app', p), 'utf8');
  const main = read('main.js');
  const casePage = read('pages/case.js');
  const findings = read('pages/findings.js');
  assert.match(main, /\{ path: '\/case', title: '[^']+', render: casePage\.render \}/, 'the case page is a route, so its link does not fall through to not-found');
  assert.ok(/#\/case\?f=/.test(findings), 'the findings row links to the case page');
  assert.ok(!/location\.hash/.test(casePage), 'the case page does not parse the address itself');
  assert.match(casePage, /ctx\.params/, 'it reads its parameters from ctx.params');
});
