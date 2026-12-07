// An adapter for a fixture package authored against another agent's contract, not ours: 28 scenario directories, each with
// entities.json and events.json. It is one more source path, adapted by the same rules as the sources in this
// tree: nothing is special-cased, the engine is not bent to their shape, and a scenario this model cannot hold says
// NOT_EXPRESSIBLE with the reason instead of being forced through.
//
// Only entities.json and events.json are read. manifest.json is not opened at all: two of the 28 scenario manifests carry
// prose about what the other side's expected answers record, and a comparison that has seen the answer measures nothing. The
// scenario id comes from the directory name, so nothing about a scenario's expected result can reach this adapter.
//
// What their data does not carry: a role on an object link. No link in the package has one, so no role is invented here and
// the engine's own ROLE_MISSING warning is left to say so.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { SYNTHETIC_LABEL } from '../event-log.js';

const ROOT = new URL('../../../', import.meta.url);

/** Their object types, in this contract's casing. */
export const PEER_TYPE_MAP = Object.freeze({
  order: 'Order',
  invoice: 'Invoice',
  payment: 'Payment',
  settlement: 'Settlement',
  settlement_line: 'SettlementLine',
  payout: 'Payout',
  bank_txn: 'BankTransaction',
  claim: 'Claim'
});

/** The types this package's own events use. It proves them for this package only: no source in this tree carries them. */
export const PEER_PROVEN_OBJECT_TYPES = Object.freeze(Object.keys(PEER_TYPE_MAP).map(function (k) {
  return PEER_TYPE_MAP[k];
}).sort());

export const PEER_SOURCE = Object.freeze({
  id: 'peer-fixture-package',
  kind: 'peer-fixtures',
  path: 'fixtures/third-party/peer-fixtures',
  synthetic: true,
  what: 'A fixture package authored against another contract, adapted scenario by scenario. Its object types (Payment, Payout, BankTransaction, Claim, SettlementLine) are proven by this package and by no source in this tree, and its activities are carried verbatim in their own words.'
});

function scenarioIds() {
  const dir = new URL(PEER_SOURCE.path + '/', ROOT);
  return readdirSync(dir).filter(function (n) {
    return existsSync(new URL(n + '/events.json', dir));
  }).sort();
}

export function peerScenarios() {
  return scenarioIds();
}

/* The package's entity lists, by the field that carries each object's own id. Fixed rather than guessed: a payments row
   also carries bank_txn_id, and a heuristic that picks the alphabetically first *_id names every payment after the wrong
   object. A list this table does not name is a reason to say NOT_EXPRESSIBLE, not to guess a type for it. */
const ENTITY_LISTS = Object.freeze([
  Object.freeze({ list: 'orders', id: 'order_id', type: 'Order' }),
  Object.freeze({ list: 'invoices', id: 'invoice_id', type: 'Invoice' }),
  Object.freeze({ list: 'payments', id: 'payment_id', type: 'Payment' }),
  Object.freeze({ list: 'payouts', id: 'payout_id', type: 'Payout' }),
  Object.freeze({ list: 'settlements', id: 'settlement_id', type: 'Settlement' }),
  Object.freeze({ list: 'claims', id: 'claim_id', type: 'Claim' }),
  Object.freeze({ list: 'bank_txns', id: 'txn_id', type: 'BankTransaction' })
]);

/** Settlement lines are not a top-level list in this package: each settlement carries its own lines, with line_id. */
function settlementLines(entities) {
  const out = [];
  for (const s of Array.isArray(entities.settlements) ? entities.settlements : []) {
    for (const line of Array.isArray(s.lines) ? s.lines : []) {
      if (line && typeof line.line_id === 'string' && line.line_id) out.push({ id: line.line_id, declaredAs: 'settlements[].lines', row: line });
    }
  }
  return out;
}

/** Every entity the file declares, whether or not an event names it: a declared object that no event touches is a fact. */
function declaredObjects(entities, problems) {
  const list = [];
  for (const spec of ENTITY_LISTS) {
    const rows = entities[spec.list];
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows)) {
      problems.push('entity list "' + spec.list + '" is not an array');
      continue;
    }
    for (const row of rows) {
      const id = row && row[spec.id];
      if (typeof id !== 'string' || !id) {
        problems.push('an entry in "' + spec.list + '" carries no ' + spec.id);
        continue;
      }
      list.push({ id: id, type: spec.type, declaredAs: spec.list, row: row });
    }
  }
  for (const line of settlementLines(entities)) list.push({ id: line.id, type: 'SettlementLine', declaredAs: line.declaredAs, row: line.row });
  const named = ENTITY_LISTS.map(function (x) {
    return x.list;
  }).concat(['settlements']);
  for (const key of Object.keys(entities).sort()) {
    if (named.indexOf(key) !== -1) continue;
    const rows = entities[key];
    if (Array.isArray(rows) && rows.length) problems.push('entity list "' + key + '" has no object type in this contract');
  }
  return list;
}

export function ocelFromPeerScenario(id, opts = {}) {
  const base = opts.root ? new URL(opts.root.replace(/\/?$/, '/'), 'file://' + process.cwd() + '/') : new URL(PEER_SOURCE.path + '/', ROOT);
  const dir = new URL(id + '/', base);
  if (!existsSync(new URL('events.json', dir))) {
    return { ok: false, source: PEER_SOURCE, reason: 'NOT_EXPRESSIBLE: no events.json in ' + id };
  }
  const events = JSON.parse(readFileSync(new URL('events.json', dir), 'utf8')).events;
  const entities = existsSync(new URL('entities.json', dir)) ? JSON.parse(readFileSync(new URL('entities.json', dir), 'utf8')) : {};

  const problems = [];
  const byKey = new Map();
  const declared = declaredObjects(entities, problems);
  for (const d of declared) {
    byKey.set(d.type + ':' + d.id, { id: d.id, type: d.type, declaredInEntities: true });
  }

  const outEvents = [];
  for (const e of events) {
    if (!e || typeof e.event_id !== 'string' || !e.event_id) {
      problems.push('an event carries no event_id');
      continue;
    }
    if (typeof e.type !== 'string' || !e.type) {
      problems.push('event ' + e.event_id + ' carries no type');
      continue;
    }
    if (typeof e.ts !== 'string' || !e.ts) {
      problems.push('event ' + e.event_id + ' carries no timestamp');
      continue;
    }
    const links = Array.isArray(e.objects) ? e.objects : [];
    if (!links.length) {
      problems.push('event ' + e.event_id + ' names no object');
      continue;
    }
    const mapped = [];
    for (const l of links) {
      const type = PEER_TYPE_MAP[l && l.object_type];
      if (!type) {
        problems.push('event ' + e.event_id + ' links object type "' + (l && l.object_type) + '", which this contract has no name for');
        continue;
      }
      if (!l.object_id) {
        problems.push('event ' + e.event_id + ' links an object with no id');
        continue;
      }
      const key = type + ':' + l.object_id;
      if (!byKey.has(key)) byKey.set(key, { id: l.object_id, type: type, declaredInEntities: false });
      mapped.push({ id: l.object_id, type: type });
    }
    if (!mapped.length) continue;
    /* Their activity names are carried verbatim: translating them would be inventing a vocabulary the source does not use. */
    outEvents.push({ id: e.event_id, activity: e.type, timestamp: e.ts, objects: mapped });
  }

  if (problems.length) {
    return { ok: false, source: PEER_SOURCE, scenario: id, reason: 'NOT_EXPRESSIBLE: ' + problems.join('; '), problems: problems };
  }

  const objects = Array.from(byKey.values()).sort(function (a, b) {
    return a.type === b.type ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.type < b.type ? -1 : 1;
  });
  const byType = {};
  for (const o of objects) byType[o.type] = (byType[o.type] || 0) + 1;
  const input = {
    provenance: {
      authored: 'other-contract',
      synthetic: true,
      note: 'Adapted from a fixture package authored against another contract (' + id + '). Its object types Payment, Payout, BankTransaction, Claim and SettlementLine are invented by that package: no file, reader or generator in this tree produces them. Object links carry no role in the source, so none is invented here.'
    },
    objects: objects.map(function (o) {
      return { id: o.id, type: o.type };
    }),
    /* The entity table, passed separately so the engine can say which objects the file declares and which exist only
       because an event named them. Without this the invention would be invisible in the result. */
    declarations: objects.filter(function (o) {
      return o.declaredInEntities;
    }).map(function (o) {
      return { id: o.id, type: o.type };
    }),
    events: outEvents,
    relations: []
  };
  const undeclared = objects.filter(function (o) {
    return !o.declaredInEntities;
  }).map(function (o) {
    return o.type + ':' + o.id;
  });
  return {
    ok: true,
    source: { id: PEER_SOURCE.id, kind: PEER_SOURCE.kind, path: PEER_SOURCE.path + '/' + id, synthetic: true, label: SYNTHETIC_LABEL, what: PEER_SOURCE.what },
    scenario: { id: id },
    input: input,
    mapping: {
      synthetic: true,
      label: SYNTHETIC_LABEL,
      relations: 0,
      typesProven: PEER_PROVEN_OBJECT_TYPES.slice(),
      objectsByType: byType,
      inventedTypes: [],
      activities: 'verbatim from the source',
      roles: 'absent in the source, not invented'
    },
    provenance: { typesProven: PEER_PROVEN_OBJECT_TYPES.slice(), objectsByType: byType, inventedTypes: [], objectsUndeclaredInEntities: undeclared, declaredButUnused: declared.filter(function (d) {
      return !outEvents.some(function (e) {
        return e.objects.some(function (l) {
          return l.id === d.id;
        });
      });
    }).map(function (d) {
      return d.type + ':' + d.id;
    }).sort() }
  };
}

