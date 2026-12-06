// The synthetic case model the foundation screens read: 1,200 generated cases, 8 variants, one seeded generator.
// Every figure on the process surface is derived from here, so two screens that count the same thing count the same set.
// Nothing here is a customer's data and nothing leaves the browser.
/* InvoiceGuard — synthetic dataset + aggregation
   Everything on screen is computed from these 640 generated cases. The generator is
   seeded, so the same numbers appear on every load and in every screenshot.
   SYNTHETIC: no seller, buyer, order or invoice here is real. */

import { sumText } from '../../../src/report/money.js';

const NOW = new Date('2026-12-06T07:40:00+02:00');
const PERIOD_START = new Date('2026-09-01T00:00:00+02:00');
const DAY = 86400000;

/* ---------- seeded rng ---------- */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const rnd = mulberry32(20261206);
const pick = arr => arr[Math.floor(rnd()*arr.length)];
const gauss = () => {let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
const lognorm = (median, sigma) => median*Math.exp(gauss()*sigma);

/* ---------- activities ---------- */
const ACT = {
  order:      {name:'Order captured',            sn:'Order',        short:'ORD', stage:'Intake',   x:16,  y:150, kind:'start'},
  invoice:    {name:'Invoice issued',            sn:'Invoice',      short:'INV', stage:'Issue',    x:184, y:150},
  vat:        {name:'VAT check (VIES)',          sn:'VAT check',    short:'VAT', stage:'Verify',   x:352, y:150},
  upload:     {name:'Uploaded to Seller Central',sn:'Upload',       short:'UPL', stage:'Submit',   x:520, y:150},
  review:     {name:'Amazon validation',         sn:'Validation',   short:'REV', stage:'Validate', x:688, y:150},
  accepted:   {name:'Accepted by Amazon',        sn:'Accepted',     short:'ACC', stage:'Settle',   x:856, y:150, kind:'end'},
  vat_hold:   {name:'Held: VAT unverified',      sn:'VAT hold',     short:'HLD', stage:'Verify',   x:352, y:310},
  rejected:   {name:'Rejected',                  sn:'Rejected',     short:'REJ', stage:'Validate', x:688, y:310},
  buyer_req:  {name:'Buyer data request',        sn:'Buyer data',   short:'BDR', stage:'Verify',   x:184, y:440},
  corr_draft: {name:'Correction drafted',        sn:'Correction',   short:'CRD', stage:'Correct',  x:520, y:440},
  corr_up:    {name:'Correction uploaded',       sn:'Correction sent', short:'CRU', stage:'Correct', x:688, y:440},
  abandoned:  {name:'Closed without correction', sn:'Closed',       short:'ABD', stage:'Settle',   x:856, y:440, kind:'end'}
};
const ACT_IDS = Object.keys(ACT);
const NODE_W = 132, NODE_H = 58;

/* ---------- reference data ---------- */
const CLIENTS = [
  {id:'c1', name:'Nordwind Handel GmbH', country:'DE', market:'amazon.de', factor:1.35, weight:.22},
  {id:'c2', name:'Casa Mira SL',         country:'ES', market:'amazon.es', factor:0.85, weight:.19},
  {id:'c3', name:'Atelier Vif SARL',     country:'FR', market:'amazon.fr', factor:1.10, weight:.16},
  {id:'c4', name:'Ferrante Forniture Srl',country:'IT',market:'amazon.it', factor:1.55, weight:.14},
  {id:'c5', name:'De Vries Supply BV',   country:'NL', market:'amazon.nl', factor:0.78, weight:.17},
  {id:'c6', name:'Wisła Trade Sp. z o.o.',country:'PL',market:'amazon.pl', factor:1.20, weight:.12}
];
const COUNTRIES = ['DE','ES','FR','IT','NL','PL'];
const STATUS = {
  accepted:  {label:'Accepted',        tone:'ok'},
  review:    {label:'In validation',   tone:'info'},
  rejected:  {label:'Rejected',        tone:'danger'},
  corr:      {label:'Correction open', tone:'warn'},
  vat:       {label:'VAT hold',        tone:'warn'},
  pending:   {label:'Awaiting upload', tone:'neutral'},
  abandoned: {label:'Closed, no fix',  tone:'neutral'},
  overdue:   {label:'Overdue',         tone:'danger'}
};

/* ---------- variant templates: [activity ids] ---------- */
const VARIANTS = [
  {id:'V1', label:'Straight-through',            path:['order','invoice','vat','upload','review','accepted'], w:.50},
  {id:'V2', label:'VAT hold, then resolved',     path:['order','invoice','vat','vat_hold','vat','upload','review','accepted'], w:.13},
  {id:'V3', label:'Buyer VAT data requested',    path:['order','invoice','vat','vat_hold','buyer_req','vat','upload','review','accepted'], w:.08},
  {id:'V4', label:'Rejected, replacement issued',path:['order','invoice','vat','upload','review','rejected','corr_draft','corr_up','review','accepted'], w:.13},
  {id:'V5', label:'Rejected twice',              path:['order','invoice','vat','upload','review','rejected','corr_draft','corr_up','review','rejected','corr_draft','corr_up','review','accepted'], w:.04},
  {id:'V6', label:'Closed without correction',   path:['order','invoice','vat','upload','review','rejected','abandoned'], w:.05},
  {id:'V7', label:'Late upload, accepted',       path:['order','invoice','vat','upload','review','accepted'], w:.05, late:true},
  {id:'V8', label:'Open in validation',          path:['order','invoice','vat','upload','review'], w:.02, open:true}
];

/* ---------- wait model: median days per transition ---------- */
const WAIT = {
  'order>invoice':0.38, 'invoice>vat':0.14, 'vat>upload':0.52, 'vat>vat_hold':0.05,
  'vat_hold>vat':1.7, 'vat_hold>buyer_req':0.45, 'buyer_req>vat':2.6,
  'upload>review':1.15, 'review>accepted':0.85, 'review>rejected':1.45,
  'rejected>corr_draft':1.25, 'corr_draft>corr_up':0.55, 'corr_up>review':0.95,
  'rejected>abandoned':2.2
};
const SIGMA = {'order>invoice':.5,'invoice>vat':.4,'vat>upload':.6,'vat>vat_hold':.3,'vat_hold>vat':.9,
  'vat_hold>buyer_req':.4,'buyer_req>vat':1.0,'upload>review':.85,'review>accepted':.7,'review>rejected':.8,
  'rejected>corr_draft':.85,'corr_draft>corr_up':.5,'corr_up>review':.8,'rejected>abandoned':.9};

/* ---------- generate cases ---------- */
function weighted(list, key){
  const total = list.reduce((s,x)=>s+x[key],0); let r = rnd()*total;
  for(const x of list){ r -= x[key]; if(r<=0) return x; }
  return list[list.length-1];
}
function makeCases(n){
  const cases = [];
  for(let i=0;i<n;i++){
    const client = weighted(CLIENTS,'weight');
    const variant = weighted(VARIANTS,'w');
    /* order time spread across the period, denser in recent weeks */
    const frac = Math.pow(rnd(), .78);
    const orderAt = new Date(PERIOD_START.getTime() + frac*(NOW-PERIOD_START) - 2*DAY*rnd());
    const amount = Math.round(lognorm(1150, 1.0) + 60);
    const events = [];
    let t = orderAt.getTime();
    let prev = null;
    let openAtNow = false;
    for(const a of variant.path){
      if(prev){
        const key = prev+'>'+a;
        let days = lognorm(WAIT[key]||0.5, SIGMA[key]||.6) * client.factor;
        if(variant.late && key==='vat>upload') days *= 6.5;
        if(variant.late && key==='order>invoice') days *= 2.2;
        days = Math.max(0.02, days);
        if(t + days*DAY > NOW.getTime()){ openAtNow = true; break; }
        t += days*DAY;
        events.push({a, t:new Date(t), waitDays:days, from:prev});
      } else {
        events.push({a, t:new Date(t), waitDays:0, from:null});
      }
      prev = a;
      if(t > NOW.getTime()) break;
    }
    const last = events[events.length-1];
    const done = last && (last.a==='accepted'||last.a==='abandoned');
    const openPath = events.length < variant.path.length;
    const rejected = events.some(e=>e.a==='rejected');
    const corrOpen = rejected && !done;
    let status;
    if(last.a==='accepted') status='accepted';
    else if(last.a==='abandoned') status='abandoned';
    else if(last.a==='vat_hold') status='vat';
    else if(corrOpen) status='corr';
    else if(last.a==='rejected') status='rejected';
    else if(last.a==='review') status='review';
    else status='pending';
    const deadlineAt = new Date(orderAt.getTime() + 7*DAY);
    const acceptedAt = last.a==='accepted' ? last.t : null;
    const rejectedAt = (events.filter(e=>e.a==='rejected').pop()||{}).t || null;
    if(!done && NOW > deadlineAt + DAY && (status==='pending'||status==='review')) status='overdue';
    const cycleDays = acceptedAt ? (acceptedAt-orderAt)/DAY : null;
    const rework = events.filter(e=>e.a==='corr_up'||e.a==='buyer_req').length;
    cases.push({
      id:'IG-26-'+String(1000+i).slice(1)+'-'+String(i%97).padStart(2,'0'),
      client, country:client.country, market:client.market,
      amount, currency:'EUR', orderAt, deadlineAt, acceptedAt,
      events, status, variant, cycleDays, rework, rejectedAt, openAtNow,
      manual: (i%23===5),
      method: (i%23===5) ? 'manual' : (i%11===2 ? 'memory' : (i%7===3 ? 'prediction' : 'rule')),
      conf: 0.9 + ((i*7)%9)/100,
      ruleId: 'R-0'+(1+(i%4)),
      diff: (i%17===3) ? Math.round(amount*0.004*100)/100 : (i%29===7 ? 12.40 : 0),
      lastAt:last.t, open:!done, firstPass: !rejected && !events.some(e=>e.a==='vat_hold'||e.a==='buyer_req')
    });
  }
  return cases;
}
const CASES = makeCases(1200);

/* ---------- filtering ---------- */
const FILTER_DEFS = {
  client:  {label:'Client',      get:c=>c.client.name, options:CLIENTS.map(c=>c.name)},
  market:  {label:'Marketplace', get:c=>c.market,      options:CLIENTS.map(c=>c.market)},
  country: {label:'Country',     get:c=>c.country,     options:COUNTRIES},
  status:  {label:'Status',      get:c=>STATUS[c.status].label, options:Object.values(STATUS).map(s=>s.label)},
  amount:  {label:'Amount',      get:c=>amountBand(c.amount), options:['Under €250','€250 – €1k','€1k – €5k','Over €5k']},
  method:  {label:'Method',      get:c=>methodLabel(c), options:['Rule','Prediction','Memory','Manual']},
  period:  {label:'Period',      get:c=>'period',      options:['Last 7 days','Last 14 days','Last 30 days','Last 6 weeks']}
};
function methodLabel(c){ return c.method==='manual'?'Manual':c.method==='memory'?'Memory':c.method==='prediction'?'Prediction':'Rule'; }
function amountBand(a){ return a<250?'Under €250':a<1000?'€250 – €1k':a<5000?'€1k – €5k':'Over €5k'; }
function periodStart(p){
  if(p==='Last 7 days') return new Date(NOW-7*DAY);
  if(p==='Last 14 days') return new Date(NOW-14*DAY);
  if(p==='Last 30 days') return new Date(NOW-30*DAY);
  if(p==='Last 6 weeks') return new Date(NOW-42*DAY);
  return PERIOD_START;
}
function applyFilters(f){
  const since = periodStart(f.period);
  return CASES.filter(c=>{
    if(c.orderAt < since) return false;
    if(f.client && c.client.name!==f.client) return false;
    if(f.market && c.market!==f.market) return false;
    if(f.country && c.country!==f.country) return false;
    if(f.status && STATUS[c.status].label!==f.status) return false;
    if(f.amount && amountBand(c.amount)!==f.amount) return false;
    if(f.method && methodLabel(c)!==f.method) return false;
    return true;
  });
}

/* ---------- aggregation ---------- */
function median(a){ if(!a.length) return null; const s=[...a].sort((x,y)=>x-y); const m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function pct(a,p){ if(!a.length) return null; const s=[...a].sort((x,y)=>x-y); return s[Math.min(s.length-1,Math.floor(p*s.length))]; }

function aggregate(cases){
  const nodes = {}, edges = {};
  for(const id of ACT_IDS) nodes[id] = {id, cases:0, dwell:[], out:0};
  for(const c of cases){
    const seen = new Set();
    c.events.forEach((e,i)=>{
      if(!seen.has(e.a)){ nodes[e.a].cases++; seen.add(e.a); }
      if(e.from){
        const k = e.from+'>'+e.a;
        if(!edges[k]) edges[k] = {id:k, from:e.from, to:e.a, cases:0, waits:[], when:[], clients:{}, statuses:{}};
        const ed = edges[k];
        ed.cases++; ed.waits.push(e.waitDays); ed.when.push(c.orderAt.getTime());
        ed.clients[c.client.name] = (ed.clients[c.client.name]||0)+1;
        ed.statuses[c.status] = (ed.statuses[c.status]||0)+1;
      }
      /* dwell at this activity = wait to the next event */
      const nx = c.events[i+1];
      if(nx) nodes[e.a].dwell.push((nx.t-e.t)/DAY);
    });
  }
  const outEdges = {};
  for(const e of Object.values(edges)) (outEdges[e.from]=outEdges[e.from]||[]).push(e);
  for(const n of Object.values(nodes)){
    n.medianDwell = median(n.dwell);
    n.p90Dwell = pct(n.dwell,.9);
    n.share = cases.length ? n.cases/cases.length : 0;
    n.outEdges = (outEdges[n.id]||[]).sort((a,b)=>b.cases-a.cases);
    n.rework = (outEdges[n.id]||[]).filter(e=>['vat','review','corr_draft','vat_hold'].includes(e.to)).reduce((s,e)=>s+e.cases,0);
  }
  for(const e of Object.values(edges)){
    e.medianWait = median(e.waits);
    e.p90Wait = pct(e.waits,.9);
    e.avgWait = e.waits.reduce((s,x)=>s+x,0)/e.waits.length;
    e.share = cases.length ? e.cases/cases.length : 0;
    /* colour compares this edge with itself: the earlier half of the period against the later half */
    const sortedT = e.when.slice().sort((x,y)=>x-y);
    const cut = sortedT[Math.floor(sortedT.length/2)];
    const early = [], late = [];
    e.when.forEach((t,i)=>{ (t<cut?early:late).push(e.waits[i]); });
    e.earlyN = early.length; e.lateN = late.length;
    e.earlyMed = median(early); e.lateMed = median(late);
    e.rel = (e.earlyMed && e.lateMed) ? e.lateMed/e.earlyMed : 1;
    e.tone = e.rel>=1.3?'danger':e.rel>=1.12?'warn':e.rel<=0.88?'ok':'flow';
    e.caseDays = e.waits.reduce((s,x)=>s+x,0);
    e.loop = (ACT[e.to].y > ACT[e.from].y) || (e.to==='vat'||e.to==='review') && ['vat_hold','buyer_req','corr_up'].includes(e.from);
  }
  return {nodes, edges, cases:cases.length};
}

/* ---------- derived executive figures ---------- */
function executive(cases){
  const atRisk = cases.filter(c=>['rejected','corr','overdue','vat'].includes(c.status));
  const riskValue = atRisk.reduce((s,c)=>s+c.amount,0);
  const closed = cases.filter(c=>c.acceptedAt);
  const cycle = median(closed.map(c=>c.cycleDays));
  const firstPass = closed.length ? closed.filter(c=>c.firstPass).length/closed.length : 0;
  const overdue = cases.filter(c=>(c.status==='rejected'||c.status==='corr') && c.rejectedAt && (NOW-c.rejectedAt)/DAY>3);
  const rejectedValue = cases.filter(c=>c.status==='rejected').reduce((s,c)=>s+c.amount,0);
  const corrValue = cases.filter(c=>c.status==='corr').reduce((s,c)=>s+c.amount,0);
  const deadlineValue = cases.filter(c=>c.status==='overdue').reduce((s,c)=>s+c.amount,0);
  const vatValue = cases.filter(c=>c.status==='vat').reduce((s,c)=>s+c.amount,0);
  const openValue = cases.filter(c=>c.open).reduce((s,c)=>s+c.amount,0);
  return {atRisk, riskValue, rejectedValue, corrValue, deadlineValue, vatValue, openValue, cycle, firstPass, overdue, closed};
}

/* ---------- wait distribution per stage (heat matrix) ---------- */
const WAIT_STAGES = [
  {id:'invoice',    label:'Invoice issued',        from:'order',      to:'invoice'},
  {id:'vat',        label:'VAT check',             from:'invoice',    to:'vat'},
  {id:'upload',     label:'Upload to Seller Central',from:'vat',      to:'upload'},
  {id:'review',     label:'Amazon validation',     from:'upload',     to:'review'},
  {id:'corr_draft', label:'Rejection → correction',from:'rejected',   to:'corr_draft'},
  {id:'corr_up',    label:'Correction upload',     from:'corr_draft', to:'corr_up'},
  {id:'revalidate', label:'Re-validation',         from:'corr_up',    to:'review'}
];
const BUCKETS = [
  {label:'<4h',   max:.17}, {label:'4–8h', max:.33}, {label:'8–24h', max:1},
  {label:'1–2d',  max:2},   {label:'2–3d', max:3},    {label:'3–5d', max:5},
  {label:'5–7d',  max:7},   {label:'7d+',  max:1e9}
];
function waitMatrix(cases){
  const rows = WAIT_STAGES.map(s=>{
    const waits=[];
    for(const c of cases){
      c.events.forEach(e=>{ if(e.from===s.from && e.a===s.to) waits.push(e.waitDays); });
    }
    const counts = BUCKETS.map(()=>0);
    waits.forEach(w=>{ const i=BUCKETS.findIndex(b=>w<=b.max); counts[i<0?BUCKETS.length-1:i]++; });
    const total = waits.length || 1;
    return {id:s.id, label:s.label, total:waits.length, counts, shares:counts.map(n=>n/total),
            median:median(waits), p90:pct(waits,.9)};
  });
  return rows;
}

/* ---------- trend: weekly first-pass acceptance ---------- */
function trend(cases){
  const weeks = 6, out = [];
  for(let w=0; w<weeks; w++){
    const end = new Date(NOW - w*7*DAY), start = new Date(end-7*DAY);
    const inWeek = cases.filter(c=>c.orderAt>=start && c.orderAt<end);
    const closed = inWeek.filter(c=>c.acceptedAt);
    out.unshift({
      label: shortDate(start)+' – '+shortDate(end),
      start, end,
      volume: inWeek.length,
      acceptance: closed.length ? closed.filter(c=>c.firstPass).length/closed.length : null,
      corrections: inWeek.filter(c=>c.rework>0).length
    });
  }
  return out;
}

/* ---------- formatting ---------- */
function shortDate(d){ const m=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; return d.getDate()+' '+m[d.getMonth()]; }
// Money is shown by the one formatter in src/report/money.js: the digits come from the currency exponent, never from a
// division done here. fmtMoney is the compact form the foundation uses for an aggregate (€1.09M); fmtMoneyFull is exact.
function fmtMoney(n){ if(n>=1e6) return '€'+sumText(n/1e6,'EUR')+'M'; return '€'+sumText(n,'EUR'); }
function fmtMoneyFull(n){ return '€'+sumText(n,'EUR'); }
function fmtDays(d){
  if(d==null) return '—';
  if(d<1/24) return Math.round(d*24*60)+'m';
  if(d<1) return (d*24).toFixed(1).replace(/\.0$/,'')+'h';
  if(d<10) return d.toFixed(1).replace(/\.0$/,'')+'d';
  return Math.round(d)+'d';
}
function fmtInt(n){ return n.toLocaleString('en-GB'); }
function fmtPct(x,d=1){ return (x*100).toFixed(d)+'%'; }
function fmtTime(d){ return d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); }
function fmtDate(d){ return d.getDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]; }
function relDays(d){
  const days=(NOW-d)/DAY;
  if(days<0) return fmtDays(-days)+' left';
  return fmtDays(days)+' ago';
}

export { NOW, PERIOD_START, DAY, mulberry32, rnd, pick, gauss, lognorm, ACT, ACT_IDS, NODE_W, NODE_H, CLIENTS, COUNTRIES, STATUS, VARIANTS, WAIT, SIGMA, weighted, makeCases, CASES, FILTER_DEFS, methodLabel, amountBand, periodStart, applyFilters, median, pct, aggregate, executive, WAIT_STAGES, BUCKETS, waitMatrix, trend, shortDate, fmtMoney, fmtMoneyFull, fmtDays, fmtInt, fmtPct, fmtTime, fmtDate, relDays };
