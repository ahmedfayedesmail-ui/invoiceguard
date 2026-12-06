// The foundation's icon set and chart primitives, ported unchanged from the design foundation (Lucide geometry).
// Every glyph is a path on a 24-unit grid; a caller never passes markup, only a name.

import { STATUS } from '../model/synthetic.js';
/* InvoiceGuard — icon set (Lucide-derived geometry, ISC licence) + small render helpers */

const ICONS = {
  overview:'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  process:'M6 3v12M18 6a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM18 6a9 9 0 01-9 12',
  queue:'M3 6h11M3 12h11M3 18h7M17 16l2 2 4-4',
  cases:'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h5',
  variants:'M12 2l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
  conformance:'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  rules:'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  sources:'M21 5c0 1.7-4 3-9 3S3 6.7 3 5s4-3 9-3 9 1.3 9 3zM3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3',
  clients:'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87',
  settings:'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 008 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 8a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 3.6 1.65 1.65 0 0010 2.09V2a2 2 0 014 0v.09A1.65 1.65 0 0016 3.6a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0020.4 8V9a1.65 1.65 0 001.51 1H22a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z',
  search:'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.35-4.35',
  bell:'M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0',
  help:'M12 22a10 10 0 100-20 10 10 0 000 20zM9.1 9a3 3 0 015.8 1c0 2-3 3-3 3M12 17h.01',
  download:'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
  chevronDown:'M6 9l6 6 6-6',
  chevronRight:'M9 18l6-6-6-6',
  chevronLeft:'M15 18l-6-6 6-6',
  chevronUp:'M18 15l-6-6-6 6',
  x:'M18 6L6 18M6 6l12 12',
  plus:'M12 5v14M5 12h14',
  minus:'M5 12h14',
  filter:'M22 3H2l8 9.46V19l4 2v-8.54L22 3z',
  maximize:'M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3',
  target:'M12 22a10 10 0 100-20 10 10 0 000 20zM12 18a6 6 0 100-12 6 6 0 000 12zM12 14a2 2 0 100-4 2 2 0 000 4z',
  alert:'M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01',
  octagon:'M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86L7.86 2zM12 8v4M12 16h.01',
  check:'M20 6L9 17l-5-5',
  clock:'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
  arrowUpRight:'M7 17L17 7M7 7h10v10',
  arrowDownRight:'M7 7l10 10M17 7v10H7',
  arrowUp:'M12 19V5M5 12l7-7 7 7',
  arrowDown:'M12 5v14M19 12l-7 7-7-7',
  more:'M12 13a1 1 0 100-2 1 1 0 000 2zM19 13a1 1 0 100-2 1 1 0 000 2zM5 13a1 1 0 100-2 1 1 0 000 2z',
  external:'M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3',
  info:'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01',
  zap:'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
  refresh:'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15',
  panel:'M3 3h18v18H3zM9 3v18',
  lock:'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  calendar:'M3 4h18v18H3zM16 2v4M8 2v4M3 10h18',
  building:'M3 21h18M5 21V5a2 2 0 012-2h10a2 2 0 012 2v16M9 8h2M13 8h2M9 12h2M13 12h2M9 16h6',
  layers:'M12 2l9 5-9 5-9-5 9-5zM3 12l9 5 9-5',
  route:'M4 19h4a4 4 0 004-4V9a4 4 0 014-4h4M17 2l3 3-3 3M17 22l3-3-3-3',
  dot:'M12 12h.01',
  play:'M8 5l12 7-12 7V5z',
  minusCircle:'M12 22a10 10 0 100-20 10 10 0 000 20zM8 12h8',
  git:'M6 3v12M18 6a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM18 6a9 9 0 01-9 12',
  sparkles:'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z'
};
function icon(name, size){
  const d = ICONS[name] || ICONS.dot;
  const s = size || 16;
  return '<svg width="'+s+'" height="'+s+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
}

/* ---------- charts ---------- */
function sparkline(values, opts){
  const o = Object.assign({w:88,h:26,color:'var(--ink-300)',fill:false,stroke:1.5,target:null,tip:''}, opts||{});
  const dom = o.target==null ? values : values.concat([o.target]);
  const max = Math.max(...dom), min = Math.min(...dom), rng = (max-min)||1;
  const y = v => o.h-2-((v-min)/rng)*(o.h-5);
  const pts = values.map((v,i)=>[i/(values.length-1)*o.w, y(v)]);
  const d = pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  const area = o.fill ? '<path d="'+d+' L'+o.w+' '+o.h+' L0 '+o.h+' Z" fill="'+o.color+'" opacity=".10"/>' : '';
  const last = pts[pts.length-1];
  const target = o.target==null ? '' : '<line class="chart-target" x1="0" y1="'+y(o.target).toFixed(1)+'" x2="'+o.w+'" y2="'+y(o.target).toFixed(1)+'"/>';
  const base = '<line class="chart-base" x1="0" y1="'+(o.h-1)+'" x2="'+o.w+'" y2="'+(o.h-1)+'"/>';
  const svg = '<svg class="chart" width="'+o.w+'" height="'+o.h+'" viewBox="0 0 '+o.w+' '+o.h+'" aria-hidden="true">'+base+target+area+
    '<path d="'+d+'" fill="none" stroke="'+o.color+'" stroke-width="'+o.stroke+'" stroke-linejoin="round" stroke-linecap="round"/>'+
    '<circle cx="'+last[0].toFixed(1)+'" cy="'+last[1].toFixed(1)+'" r="1.9" fill="'+o.color+'"/></svg>';
  return o.tip ? '<span data-tip="'+o.tip+'" style="display:inline-block;line-height:0">'+svg+'</span>' : svg;
}

/* two-series trend: weekly volume bars (left axis) + first-pass acceptance line (right axis) */
function trendChart(data, opts){
  const o = Object.assign({w:640,h:190,padL:40,padR:46,padT:14,padB:28}, opts||{});
  const iw = o.w-o.padL-o.padR, ih = o.h-o.padT-o.padB;
  const maxVol = Math.max(...data.map(d=>d.volume))*1.25 || 1;
  const slot = iw/data.length;
  const x = i => o.padL + slot*(i+.5);
  const yVol = v => o.padT + ih - (v/maxVol)*ih;
  const yAcc = v => o.padT + ih - ((Math.min(1,Math.max(.5,v))-.5)/.5)*ih;
  const accPts = data.map((d,i)=>d.acceptance==null?null:[x(i), yAcc(d.acceptance)]).filter(Boolean);
  const line = pts => pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  let g='';
  [0,.5,1].forEach(f=>{
    const y=(o.padT+ih-f*ih).toFixed(1);
    g+='<line class="grid-line" x1="'+o.padL+'" y1="'+y+'" x2="'+(o.padL+iw)+'" y2="'+y+'"/>';
    g+='<text class="axis-label" x="'+(o.padL-7)+'" y="'+(+y+3)+'" text-anchor="end">'+Math.round(maxVol*f)+'</text>';
  });
  [.5,.75,1].forEach(v=>{
    g+='<text class="axis-label" x="'+(o.padL+iw+7)+'" y="'+(yAcc(v)+3).toFixed(1)+'">'+Math.round(v*100)+'%</text>';
  });
  const ty=yAcc(.85).toFixed(1);
  g+='<line x1="'+o.padL+'" y1="'+ty+'" x2="'+(o.padL+iw)+'" y2="'+ty+'" stroke="var(--warn)" stroke-width="1" stroke-dasharray="3 3" opacity=".8"/>';
  g+='<text class="axis-label" x="'+(o.padL+iw-2)+'" y="'+(+ty-5)+'" text-anchor="end" fill="var(--warn)">target 85%</text>';
  data.forEach((d,i)=>{
    const bw = slot*.44;
    g+='<rect x="'+(x(i)-bw/2).toFixed(1)+'" y="'+yVol(d.volume).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+(o.padT+ih-yVol(d.volume)).toFixed(1)+'" fill="#D3DBE7" rx="1"/>';
    g+='<text class="axis-label" x="'+x(i).toFixed(1)+'" y="'+(o.padT+ih+16)+'" text-anchor="middle">'+d.label.split(' – ')[0]+'</text>';
  });
  let dots='';
  accPts.forEach((p,i)=>{
    const isLast = i===accPts.length-1;
    dots += isLast
      ? '<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3.4" fill="#fff" stroke="var(--dv-1)" stroke-width="1.7" stroke-dasharray="2 2"/>'
      : '<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="2.8" fill="#fff" stroke="var(--dv-1)" stroke-width="1.7"/>';
  });
  const last = accPts[accPts.length-1];
  const lastLab = last ? '<text x="'+(last[0]-8).toFixed(1)+'" y="'+(last[1]-9).toFixed(1)+'" text-anchor="end" style="font-size:12px;font-weight:600;fill:var(--accent-ink);font-variant-numeric:tabular-nums">'+
    (data[data.length-1].acceptance*100).toFixed(1)+'%</text>'+
    '<text x="'+(last[0]-8).toFixed(1)+'" y="'+(last[1]-21).toFixed(1)+'" text-anchor="end" style="font-size:12px;fill:var(--ink-400)">last cohort, not mature</text>' : '';
  let hits='';
  data.forEach((d,i)=>{
    hits+='<rect x="'+(x(i)-slot/2).toFixed(1)+'" y="'+o.padT+'" width="'+slot.toFixed(1)+'" height="'+ih+'" fill="transparent" data-tip="'+d.label+' · '+d.volume+' invoices · first-pass '+(d.acceptance==null?'—':(d.acceptance*100).toFixed(1)+'%')+'"/>';
  });
  return '<svg class="chart" viewBox="0 0 '+o.w+' '+o.h+'" width="100%" role="img" aria-label="Invoices opened and first-pass acceptance by week">'+
    g+'<path d="'+line(accPts)+'" fill="none" stroke="var(--dv-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'+
    dots+lastLab+hits+'</svg>';
}

/* ---------- small render helpers ---------- */
function statusChip(key){
  const s = STATUS[key] || {label:key,tone:'neutral'};
  return '<span class="status" data-tone="'+s.tone+'"><i></i>'+s.label+'</span>';
}
function barRow(label, value, max, meta, attrs){
  const w = Math.max(2, Math.round(value/max*100));
  return '<button class="bar-row br-row" '+(attrs||'')+' data-tip="'+label+': '+meta+'">'+
    '<span class="br-lab"><span class="br-track"><i style="width:'+w+'%"></i></span><span style="position:relative">'+label+'</span></span>'+
    '<span class="br-val">'+meta+'</span></button>';
}
function heatColor(share){
  const stops = ['--heat-0','--heat-1','--heat-2','--heat-3','--heat-4','--heat-5','--heat-6'];
  const i = Math.min(6, Math.max(0, Math.floor(Math.sqrt(share)*7.2)));
  return {bg:'var('+stops[i]+')', dark: i>=4, v: share>0.004?1:0};
}


// The same glyph as an element, for surfaces built with DOM helpers rather than markup strings. One path, one grid, so
// the icon set cannot drift between a screen that builds nodes and a screen that builds markup.
export function iconNode(name, size){
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ width: size || 16, height: size || 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name] || ICONS.dot);
  svg.append(path);
  return svg;
}

// The period control every screen with a period filter draws: a button that opens the period menu, carrying the current
// period as its value. It is one control so "last 6 weeks" reads the same on every surface.
function periodControl(period, scope){
  return '<button class="filter" data-act="menu-period" data-scope="'+scope+'" aria-haspopup="menu">'+
    icon('calendar',12)+'<span class="fv">'+period+'</span>'+icon('chevronDown',11)+'</button>';
}

export { periodControl, ICONS, icon, sparkline, trendChart, statusChip, barRow, heatColor };
