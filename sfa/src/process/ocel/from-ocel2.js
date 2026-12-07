// An OCEL 2.0 JSON log, read into this contract's input.
//
// OCEL 2.0 is a standard export, not our shape: events name objects by id through `relationships`, objects carry
// attributes stamped with a time, and object-to-object links live on the objects. Nothing is guessed at here. A
// relationship whose objectId is not in the log is counted and left for the engine to report as a missing reference, and
// an attribute time of 1970-01-01 is recorded as "no time" rather than as a date in 1970, because that is what the
// exporting side says it means.
import { count, agree } from '../../contracts/plural.js';

export const OCEL2_NOTES = Object.freeze({
  attributeTimeEpoch: '1970-01-01T00:00:00Z',
  noTimeMeans: 'the exporting side writes this instant for an attribute that carries no time'
});

/**
 * ocel2ToEngineInput(doc) -> { input, notes, counts }
 *
 * doc is the parsed OCEL 2.0 JSON: { objectTypes, eventTypes, objects, events }.
 */
export function ocel2ToEngineInput(doc) {
  if (!doc || typeof doc !== 'object') return { input: null, notes: ['the file is not an OCEL 2.0 JSON object'], counts: null };
  const objectsIn = Array.isArray(doc.objects) ? doc.objects : [];
  const eventsIn = Array.isArray(doc.events) ? doc.events : [];
  const typeById = new Map();
  for (const o of objectsIn) typeById.set(String(o.id), String(o.type));

  const counts = {
    objects: objectsIn.length,
    events: eventsIn.length,
    objectTypes: Array.isArray(doc.objectTypes) ? doc.objectTypes.length : 0,
    eventTypes: Array.isArray(doc.eventTypes) ? doc.eventTypes.length : 0,
    links: 0,
    missingLinks: 0,
    objectToObjectLinks: 0,
    attributesWithEpochTime: 0,
    qualifiersUsed: 0
  };
  const missing = [];

  const events = eventsIn.map((e) => {
    const rels = Array.isArray(e.relationships) ? e.relationships : [];
    const links = [];
    for (const r of rels) {
      const id = String(r.objectId);
      counts.links++;
      if (!typeById.has(id)) { counts.missingLinks++; missing.push(id); continue; }
      if (r.qualifier) counts.qualifiersUsed++;
      links.push({ id: id, type: typeById.get(id), role: r.qualifier || undefined });
    }
    return { id: String(e.id), activity: String(e.type), timestamp: e.time, objects: links };
  });

  for (const o of objectsIn) {
    for (const a of Array.isArray(o.attributes) ? o.attributes : []) {
      if (a && a.time === OCEL2_NOTES.attributeTimeEpoch) counts.attributesWithEpochTime++;
    }
    counts.objectToObjectLinks += Array.isArray(o.relationships) ? o.relationships.length : 0;
  }

  const notes = [];
  if (counts.missingLinks) notes.push(count(counts.missingLinks, 'relationship') + ' ' + agree(counts.missingLinks, 'names', 'name') + ' an object that is not in the log, and ' + agree(counts.missingLinks, 'is', 'are') + ' left for the engine to report rather than dropped');
  if (counts.objectToObjectLinks) notes.push(count(counts.objectToObjectLinks, 'object-to-object link') + ' ' + agree(counts.objectToObjectLinks, 'is', 'are') + " in the log and not part of this contract's input, so " + agree(counts.objectToObjectLinks, 'it is', 'they are') + ' counted here and not carried');
  if (counts.attributesWithEpochTime) notes.push(count(counts.attributesWithEpochTime, 'attribute') + ' ' + agree(counts.attributesWithEpochTime, 'carries', 'carry') + ' ' + OCEL2_NOTES.attributeTimeEpoch + ', which the exporting side uses for "no time"');

  return {
    input: { objects: objectsIn.map((o) => ({ id: String(o.id), type: String(o.type) })), events: events },
    notes: notes,
    counts: counts,
    missingLinkTargets: [...new Set(missing)].sort()
  };
}
