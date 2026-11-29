import {tsv,order,run,rep,commissionOrder} from './gen.mjs';
// Each scenario: id, finding (reviewer finding number), what, expected (text, exact numbers), build() -> {settlements:[...]}, check(report) -> {pass, got}
const D1=(r)=>(r.findings||[]).filter(f=>f.rule==='D1');
const claimed=(f)=>f.claimable===true;
const money=(r,rule)=>(r.findings||[]).filter(f=>(!rule||f.rule===rule)&&claimed(f)&&f.money).reduce((a,f)=>a+f.money,0);
const r2=(n)=>Math.round(n*100)/100;
const textOf=(r)=>[...(r.health?.notes||[]),...(r.health?.dataQuality||[]),...(r.health?.blindSpots||[]),...(r.unchecked||[]).map(u=>u.reason),...(r.explained||[]).map(e=>e.text)].join(' | ');
export const SCENARIOS=[
 // ---- controls: must pass before AND after any fix
 {id:'C0',finding:'control',what:'Clean step 3.00 -> 3.50, 10 orders each, qty 1.',expected:'one claimable D1 finding, money 5.00 EUR, 10 units',
  build:()=>({settlements:[tsv(run([...rep(3,10),...rep(3.5,10)],'AAA',0,1))]}),
  check:r=>({pass:D1(r).length===1&&D1(r)[0].claimable&&r2(D1(r)[0].money)===5&&D1(r)[0].units===10,got:D1(r).map(f=>[f.money,f.claimable,f.units])})},
 {id:'C1',finding:'control',what:'Quantity 3: fee 9.00 -> 10.50 per 3-unit line (3.00 -> 3.50 per unit), 5 lines each.',expected:'claimable D1 money 7.50 EUR, 15 units',
  build:()=>({settlements:[tsv(run([...rep(9,5),...rep(10.5,5)],'Q',0,1,3))]}),
  check:r=>({pass:D1(r).length===1&&r2(D1(r)[0].money)===7.5&&D1(r)[0].units===15,got:D1(r).map(f=>[f.money,f.units])})},
 // ---- finding 1
 {id:'F1',finding:1,what:'Referral band crossing: price 20.50 at 8% then 19.50 at 15% (price moved 4.9%, under the 10% guard). Banded referral rates make this legitimate.',expected:'NO claimable D5 money (0.00). A listing or "needs review" is fine; claimable=true with money 8.16 is the bug.',
  build:()=>{const L=[];let i=0;for(let k=0;k<6;k++)L.push(...commissionOrder(i++,1+k,'BAND',20.5,.08));for(let k=0;k<6;k++)L.push(...commissionOrder(i++,8+k,'BAND',19.5,.15));return{settlements:[tsv(L)]}},
  check:r=>({pass:money(r,'D5')===0,got:r2(money(r,'D5'))})},
 // ---- finding 2
 {id:'F2',finding:2,what:'Amazon.de, one SKU, fee 2.90 -> 3.20 starting 2026-10-15 (start of the UK/DE peak fee window).',expected:'NO claimable D1 money (0.00). The step date matches a known scheduled change; it may be listed with the schedule named. claimable=true with money 3.00 is the bug.',
  build:()=>({settlements:[tsv([...run(rep(2.9,10),'PEAK',0,1),...run(rep(3.2,10),'PEAK',100,15)],{mk:'Amazon.de'})]}),
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},
 // ---- finding 3
 {id:'F3',finding:3,what:'Same SKU, same currency: 8 orders on Amazon.de at 3.00 then 8 on Amazon.es at 3.60.',expected:'NO claimable D1 money (0.00): fees differ legitimately per marketplace, so there is no step. claimable=true money 4.80 is the bug.',
  build:()=>{const a=run(rep(3,8),'MKT',0,1).map(x=>({...x,'marketplace-name':'Amazon.de'}));const b=run(rep(3.6,8),'MKT',100,10).map(x=>({...x,'marketplace-name':'Amazon.es'}));return{settlements:[tsv([...a,...b])]}},
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},
 // ---- finding 4
 {id:'F4a',finding:4,what:'Five new-level fees of 3.50 against a 3.00 baseline, each followed by a +0.50 credit on an Order-type row, same order line and fee name. Net paid 3.00.',expected:'claimable D1 money 0.00 (net overcharge is 0).',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const cred=L.filter(x=>x['amount-description']==='FBAPerUnitFulfillmentFee').slice(5).map(x=>({...x,amount:'0.50'}));return{settlements:[tsv([...L,...cred])]}},
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},
 {id:'F4b',finding:4,what:'Same as F4a but the +0.50 credits are transaction-type Adjustment.',expected:'claimable D1 money 0.00.',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const cred=L.filter(x=>x['amount-description']==='FBAPerUnitFulfillmentFee').slice(5).map(x=>({...x,amount:'0.50','transaction-type':'Adjustment'}));return{settlements:[tsv([...L,...cred])]}},
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},
 // ---- finding 5 (B5) included because it is the same pattern
 {id:'F5',finding:5,what:'Five new-level fees fully reversed (+3.50 on Refund rows), file has NO transaction-type column.',expected:'claimable D1 money 0.00, or claimable=false with a stated blind spot. claimable=true money 2.50 with no note is the bug.',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const rev=L.filter(x=>x['amount-description']==='FBAPerUnitFulfillmentFee').slice(5).map(x=>({...x,'transaction-type':'Refund',amount:'3.50'}));return{settlements:[tsv([...L,...rev],{dropCols:['transaction-type']})]}},
  check:r=>({pass:money(r,'D1')===0||(D1(r).every(f=>!f.claimable)&&/transaction-type/i.test(textOf(r)+' '+(r.findings||[]).map(f=>f.confidence).join(' '))),got:{money:r2(money(r,'D1')),note:textOf(r).slice(0,150)}})},
 // ---- finding 6
 {id:'F6',finding:6,what:'Five new-level fees of 3.50 against 3.00 baseline, each partly reversed by +0.50 on a Refund row, same order line. Net paid 3.00.',expected:'claimable D1 money 0.00 (deduct the actual reversed amount). 2.14 is the bug (proportional deduction).',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const rev=L.filter(x=>x['amount-description']==='FBAPerUnitFulfillmentFee').slice(5).map(x=>({...x,'transaction-type':'Refund',amount:'0.50'}));return{settlements:[tsv([...L,...rev])]}},
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},
 // ---- finding 7
 {id:'F7',finding:7,what:'Five new-level fees fully reversed (+3.50 on Refund rows, column present).',expected:'NO finding that is claimable with money 0.00. Dropped or moved to "seen but not flagged".',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const rev=L.filter(x=>x['amount-description']==='FBAPerUnitFulfillmentFee').slice(5).map(x=>({...x,'transaction-type':'Refund',amount:'3.50'}));return{settlements:[tsv([...L,...rev])]}},
  check:r=>{const z=(r.findings||[]).filter(f=>claimed(f)&&(f.money===0||f.money==null)&&f.rule==='D1');return{pass:z.length===0,got:z.map(f=>[f.id,f.money,f.claimable])}}},
 // ---- finding 8
 {id:'F8',finding:8,what:'Fee 3.00 x5, 3.50 x5, back to 3.00 x5. The seller paid 0.50 extra on 5 units (2.50).',expected:'one D1 finding with money 2.50 (5 units), or at minimum a listed entry naming the SKU. Silence (no finding, nothing in explained/unchecked) is the bug. Strict pass: money 2.50.',
  build:()=>({settlements:[tsv(run([...rep(3,5),...rep(3.5,5),...rep(3,5)],'TMP',0,1))]}),
  check:r=>({pass:D1(r).some(f=>r2(f.money)===2.5),got:{d1:D1(r).map(f=>[f.money,f.claimable]),listed:textOf(r).slice(0,120)}})},
 // ---- finding 11
 {id:'F11',finding:11,what:'5 fee rows at 3.00 with SKU, then 5 new-level fee rows at 3.50 with an EMPTY sku column (Principal rows keep the SKU).',expected:'a note (health.notes, dataQuality or unchecked) that says 5 fee line(s) were skipped because they have no SKU. No such note is the bug.',
  build:()=>{const a=run(rep(3,5),'Q',0,1);const b=run(rep(3.5,5),'Q',10,10).map(x=>x['amount-description']==='FBAPerUnitFulfillmentFee'?{...x,sku:''}:x);return{settlements:[tsv([...a,...b])]}},
  check:r=>({pass:/\b5\b[^|]*sku/i.test(textOf(r))||/sku[^|]*\b5\b/i.test(textOf(r)),got:textOf(r).slice(0,200)})},
 // ---- finding 12
 {id:'F12a',finding:12,what:'One settlement (id 9001, one summary row with the true total) split across two files by row. Rows: 5 orders at 3.00 and 5 at 3.50.',expected:'ok=true, claimable D1 money 2.50 EUR, no DUPLICATE_UPLOAD error. The file split must not be called "uploaded twice".',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);const sum=L.reduce((s,r)=>s+Math.round(parseFloat(r.amount)*100),0)/100;return{settlements:[tsv(L.slice(0,10),{total:sum}),tsv(L.slice(10),{total:sum})]}},
  check:r=>({pass:r.ok!==false&&r2(money(r,'D1'))===2.5,got:{ok:r.ok,err:r.error,money:r2(money(r,'D1'))}})},
 {id:'F12b',finding:12,what:'The same rows uploaded twice with different settlement ids (1 and 2).',expected:'Either refused/flagged as a duplicate upload, or money not doubled AND no D8 "identical lines" listings caused by the second copy. Many D8 listings is the bug.',
  build:()=>{const L=run([...rep(3,5),...rep(3.5,5)],'AAA',0,1);return{settlements:[tsv(L,{sid:'1'}),tsv(L,{sid:'2'})]}},
  check:r=>{const d8=(r.findings||[]).filter(f=>f.rule==='D8').length;return{pass:r.ok===false||(d8===0&&r2(money(r,'D1'))<=2.5),got:{ok:r.ok,err:r.error,d8,money:r2(money(r,'D1'))}}}},
 // ---- finding 13
 {id:'F13',finding:13,what:'Posted-date 2026-10-06..., posted-date-time written as T23:30:00-08:00 (07:30 UTC next day). Step 3.00 -> 3.50 after 5 orders.',expected:'firstDay 2026-10-06 (the posted-date the seller sees), or the finding states its time-zone basis in assumptions. A bare firstDay 2026-10-07 with no basis is the bug.',
  build:()=>({settlements:[tsv(run([...rep(3,5),...rep(3.5,5)],'AAA',0,1,1,{dt:undefined}).map(x=>({...x,'posted-date-time':x['posted-date']+'T23:30:00-08:00'})))]}),
  check:r=>{const f=D1(r)[0];return{pass:!!f&&(f.firstDay==='2026-10-06'||/time ?zone|utc/i.test((f.assumptions||[]).join(' '))),got:f&&[f.firstDay,f.assumptions]}}},

 // ---- added after review round 2
 {id:'F12c',finding:12,what:'Two overlapping downloads of one run (different settlement ids): orders 0-12 and 9-19 of a 20-order run (8 at 3.00 then 12 at 3.50); about 30% of the smaller file is shared.',expected:'claimable D1 money 6.00 (12 units), same as the single-file truth, or refused. Bug: 8.00 with 16 units and D8 listings.',
  build:()=>{const L=run([...rep(3,8),...rep(3.5,12)],'AAA',0,1);return{settlements:[tsv(L.slice(0,26),{sid:'1'}),tsv(L.slice(18),{sid:'2'})]}},
  check:r=>({pass:r.ok===false||r2(money(r,'D1'))===6,got:{ok:r.ok,money:r2(money(r,'D1'))}})},
 {id:'F18',finding:18,what:'Baseline (6 orders at 3.00) in a file whose summary total is wrong (999.00); new level (6 orders at 3.50) in a file that reconciles.',expected:'the D1 finding is NOT claimable (claimable=false), because its earlier level comes from a file that does not add up. Bug: claimable 3.00, no reason.',
  build:()=>({settlements:[tsv(run(rep(3,6),'AAA',0,1),{sid:'A1',total:999}),tsv(run(rep(3.5,6),'AAA',100,10),{sid:'B1'})]}),
  check:r=>({pass:money(r,'D1')===0,got:r2(money(r,'D1'))})},

 {id:'F12d',finding:12,what:'GUARD for the F12 fix: two files with different settlement ids and DIFFERENT order ids but identical SKU, dates and fee amounts (genuinely separate orders). File 1: 6 orders at 3.00 then 6 at 3.50 (days 1-12). File 2: the same pattern with order ids 100+.',expected:'both files counted: claimable D1 money 6.00, 12 units. Deduping on sku+date+amount (instead of order identity) would swallow file 2 and give 3.00: that is a failure.',
  build:()=>{const a=run([...rep(3,6),...rep(3.5,6)],'AAA',0,1),b=run([...rep(3,6),...rep(3.5,6)],'AAA',100,1);return{settlements:[tsv(a,{sid:'1'}),tsv(b,{sid:'2'})]}},
  check:r=>({pass:r.ok!==false&&r2(money(r,'D1'))===6&&D1(r).reduce((a,f)=>a+f.units,0)===12,got:{ok:r.ok,err:r.error,money:r2(money(r,'D1')),units:D1(r).map(f=>f.units)}})},
 {id:'F8b',finding:8,what:'KNOWN LIMIT: fee 3.00 x5, 3.50 x2, 3.00 x5 (a 2-row temporary step, 1.00 overcharge).',expected:'Currently silent (known limit, below the 3-row minimum run). Pass = a D1 finding with money 1.00, or any entry in unchecked/explained/notes that names SKU TMP2. Fail = nothing at all. If the owner declines to fix it, change this scenario to assert the stated limit in the report instead of silence.',
  build:()=>({settlements:[tsv(run([...rep(3,5),...rep(3.5,2),...rep(3,5)],'TMP2',0,1))]}),
  check:r=>({pass:D1(r).some(f=>r2(f.money)===1)||/TMP2/.test(JSON.stringify([r.unchecked,r.explained,r.health?.notes])),got:{d1:D1(r).length,unchecked:(r.unchecked||[]).length}})},
];
