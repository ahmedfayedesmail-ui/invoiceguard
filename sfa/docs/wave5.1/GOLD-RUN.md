# Gold dataset run (independent validator's reference answers)

Command: node tools/gold-compare.mjs /downloads/gold-dataset-61e11d81.json /downloads/gold-reference-eab63508.json
Dataset: 5 scenarios, 80 events, generatedAt 2026-03-01T00:00:00Z. Dataset and reference are unmodified.

Result: 44 fields agree, 1 differs, 1 not comparable (an explicitly ambiguous field in the reference).

## The one disagreement

Scenario main, stage received: engine 14, reference 15. Every other stage, the case total, open waits and the full wait distribution agree, including n=10 and the median 1.7500 built on the reference's own sorted waits [0,1,1,1.5,1.5,2,3,4,7.5,10].

The case in question is the one whose only event is a reopen with no earlier history. The reference counts it as received; the engine does not, because no observed ask, resolve or accept event exists for it. The engine rule is that a stage is a count of cases that reached it through an observed event, so it will not infer a receipt from a later event. Recorded here as a disagreement, not averaged, to be decided in Phase 4.

## Not comparable

Stage reopened in scenario main: the reference gives a range (1 or 2, depending on whether the reopen-only case counts). The engine reports 3, which counts the reopen-only case, the reopened-then-decided case, and the empty-reason reopen case. That third one is the contract-silent point C14: the schema says a reopen without a reason is invalid, so a strict reader should skip it. The engine currently counts it. Recorded as an open decision, not a pass.

## Decisions taken (see CONTRACT-DECISIONS.md)

- Received without an observed receipt: the engine does not infer it. The gold disagreement stays recorded; the engine is not changed to match.
- Reopen with an empty reason: counted, shown with no reason, not dropped. Deliberate difference from the validator's strict reading, because dropping a real event hides data.

## Contract-silent points from the validator note

1. C10 unusable ask time: reference says asked_client is not reached. Engine agrees.
2. C13 reopen without a decision: reference accepts either reading if reported. Engine counts it and reports it.
3. C14 reopen with an empty reason: reference reads the schema strictly and skips it; engine counts it. Open.
4. skipped vs unknown/note: engine keeps them out of skipped and reports them in unrecognized, named in couldNotCompute.
5. Replays: engine counts them separately in limits, not in skipped.

## Raw run
```

=== main (40 events)
  agree  rows: engine=15 reference=15
  DIFFER stage received: engine=14 reference=15
  agree  stage asked_client: engine=12 reference=12
  agree  stage decided: engine=13 reference=13
  stage reopened: engine=3 reference="1 (C03) or 2 (C03+C13, ambiguous)" (not a single number: ambiguity recorded, not averaged)
  agree  waits.n: engine=10 reference=10
  agree  waits.medianDays: engine=1.75 reference=1.75
  agree  waits.minMet: engine=true reference=true
  agree  openWaits: engine=1 reference=1
  agree  minCases: engine=5 reference=5
  reference sortedWaits=[0,1,1,1.5,1.5,2,3,4,7.5,10]
  engine couldNotCompute=["1 case event could not be read (the time was missing or was not a real ISO date), so they are not counted anywhere.","1 case has a decision recorded BEFORE the request that should come before it. That order cannot be true, so it is left out of every wait count rather than guessed at.","5 events carry an action that is not a step of this process (note 3, escalate 2), so they are not counted as cases and no stage includes them. They are listed here rather than dropped.","2 cases have no decision recorded yet."]
  engine limits=["1 case is still waiting on the client; they are counted as open and are not part of any average.","3 repeated (identical) events were counted once."]
  engine unrecognized={"events":5,"actions":[{"action":"note","count":3},{"action":"escalate","count":2}]} skipped=1 reopened=3

=== boundary4_open_and_noask (10 events)
  agree  rows: engine=6 reference=6
  agree  stage received: engine=6 reference=6
  agree  stage asked_client: engine=5 reference=5
  agree  stage decided: engine=5 reference=5
  agree  stage reopened: engine=0 reference=0
  agree  waits.n: engine=4 reference=4
  agree  waits.medianDays: engine=null reference=null
  agree  waits.minMet: engine=false reference=false
  agree  openWaits: engine=1 reference=1
  reference sortedWaits=null
  engine couldNotCompute=["1 case has no decision recorded yet."]
  engine limits=["Only 4 cases have finished a wait so far; a median needs at least 5. No average is shown because a number built on 4 cases would look firmer than it is.","1 case is still waiting on the client; they are counted as open and are not part of any average."]
  engine unrecognized={"events":0,"actions":[]} skipped=0 reopened=0
  reference hidden value that must never appear: "true median would be 2.5; must NOT appear"

=== boundary4_replayed_case (10 events)
  agree  rows: engine=4 reference=4
  agree  stage received: engine=4 reference=4
  agree  stage asked_client: engine=4 reference=4
  agree  stage decided: engine=4 reference=4
  agree  stage reopened: engine=0 reference=0
  agree  waits.n: engine=4 reference=4
  agree  waits.medianDays: engine=null reference=null
  agree  waits.minMet: engine=false reference=false
  agree  openWaits: engine=0 reference=0
  reference sortedWaits=null
  engine couldNotCompute=[]
  engine limits=["Only 4 cases have finished a wait so far; a median needs at least 5. No average is shown because a number built on 4 cases would look firmer than it is.","2 repeated (identical) events were counted once."]
  engine unrecognized={"events":0,"actions":[]} skipped=0 reopened=0

=== boundary4_plus_invalid_wait (10 events)
  agree  rows: engine=5 reference=5
  agree  stage received: engine=5 reference=5
  agree  stage asked_client: engine=5 reference=5
  agree  stage decided: engine=5 reference=5
  agree  stage reopened: engine=0 reference=0
  agree  waits.n: engine=4 reference=4
  agree  waits.medianDays: engine=null reference=null
  agree  waits.minMet: engine=false reference=false
  agree  openWaits: engine=0 reference=0
  reference sortedWaits=null
  engine couldNotCompute=["1 case has a decision recorded BEFORE the request that should come before it. That order cannot be true, so it is left out of every wait count rather than guessed at."]
  engine limits=["Only 4 cases have finished a wait so far; a median needs at least 5. No average is shown because a number built on 4 cases would look firmer than it is."]
  engine unrecognized={"events":0,"actions":[]} skipped=0 reopened=0

=== boundary5 (10 events)
  agree  rows: engine=5 reference=5
  agree  stage received: engine=5 reference=5
  agree  stage asked_client: engine=5 reference=5
  agree  stage decided: engine=5 reference=5
  agree  stage reopened: engine=0 reference=0
  agree  waits.n: engine=5 reference=5
  agree  waits.medianDays: engine=3 reference=3
  agree  waits.minMet: engine=true reference=true
  agree  openWaits: engine=0 reference=0
  reference sortedWaits=null
  engine couldNotCompute=[]
  engine limits=[]
  engine unrecognized={"events":0,"actions":[]} skipped=0 reopened=0

TOTALS agree=44 differ=1 notComparable=1
```


## Re-run on head a2f640b1 (Phase 4)

Same comparator, same inputs (/downloads/gold-dataset-61e11d81.json and /downloads/gold-reference-eab63508.json), same result as the first run:

- agree 44
- differ 1: main scenario, stage received, engine 14, reference 15 (the reopen-only case; decision recorded in CONTRACT-DECISIONS.md, not averaged)
- not comparable 1: reopened count, because the engine counts reopens the reference does not

No regression from the server, admin, import/export or refusal-log work: the lens is untouched by it and the comparison is identical.
