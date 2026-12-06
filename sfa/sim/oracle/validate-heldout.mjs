import fs from 'fs'; import { runOracle } from './oracle.mjs'; import { referral } from './oracle-ext.mjs';
const D=process.argv[2]; const man=JSON.parse(fs.readFileSync(D+'/inputs/manifest.json')); const tr=JSON.parse(fs.readFileSync(D+'/truth/truth.json'));
const st={fee:{t:0,found:0,exact:0,bad:[]},ref:{t:0,found:0,exact:0,bad:[]},dup:{t:0,found:0,bad:[]},extraFee:[],extraRef:[],extraDup:[]};
for(const c of man.clients)for(const m of c.markets){const files=m.files.map(f=>({name:f,text:fs.readFileSync(D+'/inputs/'+f,'utf8')}));
 const o=runOracle(files,{name:'p',text:fs.readFileSync(D+'/inputs/'+m.feePreview,'utf8')});const S=Object.values(o.currencies).flatMap(C=>Object.entries(C.stores)).map(x=>x[1]);
 const steps=S.flatMap(s=>Object.entries(s.skus).flatMap(([sku,k])=>k.steps.map(x=>({sku,...x}))));const dups=S.flatMap(s=>s.duplicateGroups);
 const refs=referral(files).findings.filter(x=>x.direction=='up');
 const ti=tr.clients[c.id].issues.filter(i=>i.market==m.market);
 for(const i of ti.filter(i=>i.class=='unit_fee_step')){st.fee.t++;const s=steps.filter(x=>x.sku==i.sku&&x.direction=='up'&&Math.abs(Date.parse(x.firstDayNew)-Date.parse(i.firstDay))<86400000*1);if(s.length){st.fee.found++;if(Math.abs(Number(s[0].excessMinor)/100-i.money)<0.015)st.fee.exact++;else st.fee.bad.push([c.id,i.sku,s[0].excessMinor,i.money])}else st.fee.bad.push([c.id,i.sku,'MISS',i.money,i.firstDay])}
 for(const s of steps.filter(x=>x.direction=='up'))if(!ti.find(i=>i.class=='unit_fee_step'&&i.sku==s.sku&&Math.abs(Date.parse(s.firstDayNew)-Date.parse(i.firstDay))<86400000))st.extraFee.push([c.id,m.market,s.sku,s.firstDayNew,s.excessMinor]);
 for(const i of ti.filter(i=>i.class=='referral_rate')){st.ref.t++;const s=refs.find(x=>x.sku==i.sku);if(s){st.ref.found++;if(Math.abs(Number(s.amountMinor)/100-i.money)<0.015)st.ref.exact++;else st.ref.bad.push([c.id,i.sku,s.amountMinor,i.money])}else st.ref.bad.push([c.id,i.sku,'MISS',i.money])}
 for(const r of refs)if(!ti.find(i=>i.class=='referral_rate'&&i.sku==r.sku))st.extraRef.push([c.id,r.sku,r.firstDay,r.amountMinor]);
 const td=ti.filter(i=>i.class=='duplicate');st.dup.t+=td.length;const ds=dups;st.dup.found+=Math.min(td.length,ds.length);if(ds.length!=td.length)st.extraDup.push([c.id,m.market,'truth',td.length,'oracle',ds.length]);}
console.log(JSON.stringify(st).slice(0,3500));
