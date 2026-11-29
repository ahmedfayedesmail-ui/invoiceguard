import {execSync} from 'node:child_process';console.log('TREE',execSync('git -C '+process.env.SFA_SRC+' rev-parse HEAD',{encoding:'utf8'}).trim(),'SFA_SRC',process.env.SFA_SRC);
const {runAudit}=await import(process.env.SFA_SRC+'/src/engine.js');const {generate}=await import(process.env.SFA_SRC+'/gen/generate.js');
const TIERS=(k)=>[{name:'SYN Small',maxLongestCm:30,maxMedianCm:20,maxShortestCm:10,maxWeightKg:0.6,fee:2.5*k},{name:'SYN Standard',maxLongestCm:60,maxMedianCm:40,maxShortestCm:30,maxWeightKg:2,fee:3.5*k},{name:'SYN Large',maxLongestCm:120,maxMedianCm:60,maxShortestCm:60,maxWeightKg:20,fee:6*k}];
const P=(id,from,to,k=1,ft='fulfilment',cur='EUR')=>({id,feeType:ft,label:'SYNTHETIC test pack, not Amazon values',source:'synthetic test fixture',reviewedOn:from,expiresOn:to,validFrom:from,validTo:to,currency:cur,marketplacePattern:'amazon\\.',tiers:TIERS(k)});
const g=generate({seed:11,refundRate:0,faults:[{kind:'dim_inflate',sku:'SYN-SKU-002',factor:2}]});
const run=(rp,files=g.files)=>{const r=runAudit({settlements:files,feePreview:g.feePreview,declared:g.declared,rulePack:rp});const d=(r.findings??[]).filter(f=>f.rule==='D9');return {ok:r.ok,d9:d.map(f=>({units:f.units,extra:f.extraMoney,pack:f.packId,state:f.claimState,money:f.money})),unch:(r.unchecked??[]).filter(u=>u.rule==='D9').map(u=>u.reason.slice(0,70)),notRun:(r.health?.rulesNotRun??[]).filter(x=>x.rules?.includes('D9')).map(x=>x.reason.slice(0,60))}};
const days=[...new Set(g.files.join('\n').split('\n').filter(l=>/SYN-SKU-002/.test(l)&&/PerUnit/i.test(l)).map(l=>l.split('\t')[16]))].sort();const J=x=>JSON.stringify(x);const PM=(id,pat,k=1,ft='fulfilment')=>({...P(id,'2026-01-01','2027-01-01',k,ft),marketplacePattern:pat});
console.log('store names in files:',[...new Set(g.files.join('\n').split('\n').map(l=>l.split('\t')[11]).filter(Boolean))].join('|'));
const show=(n,rp)=>console.log(n.padEnd(34),J(run(rp)));
show('control',P('full','2026-01-01','2027-01-01'));
show('std + fba-fulfilment-low-price',[P('std','2026-01-01','2027-01-01'),P('lp','2026-01-01','2027-01-01',0.5,'fba-fulfilment-low-price')]);
show('std + fulfilment-low-price',[P('std','2026-01-01','2027-01-01'),P('lp','2026-01-01','2027-01-01',0.5,'fulfilment-low-price')]);
show('std + fulfilment_low_price',[P('std','2026-01-01','2027-01-01'),P('lp','2026-01-01','2027-01-01',0.5,'fulfilment_low_price')]);
show('std + "Fulfilment " (case/space)',[P('std','2026-01-01','2027-01-01'),P('b','2026-01-01','2027-01-01',0.5,'Fulfilment ')]);
show('fulfillment (US spelling) alone',P('us','2026-01-01','2027-01-01',1,'fulfillment'));
show('std + fulfillment(US)',[P('std','2026-01-01','2027-01-01'),P('us','2026-01-01','2027-01-01',0.5,'fulfillment')]);
show('std + low price, referral also',[P('std','2026-01-01','2027-01-01'),P('ref','2026-01-01','2027-01-01',5,'referral')]);
show('es pack + de pack',[PM('es','amazon\\.es',1),PM('de','amazon\\.de',3)]);
show('de pack + es pack',[PM('de','amazon\\.de',3),PM('es','amazon\\.es',1)]);
show('de pack only',PM('de','amazon\\.de',3));
show('es regex broad + es narrow',[PM('es','amazon\\.es',1),PM('es2','amazon\\.(es|it)',2)]);
show('overlap partial periods',[P('a','2026-01-01',days[17]),P('b',days[17],'2027-01-01',2)]);
show('adjacent periods no overlap',[P('a','2026-01-01',days[17]),P('b',days[18],'2027-01-01',2)]);
{const r=runAudit({settlements:g.files,feePreview:g.feePreview,declared:g.declared,rulePack:[P('std','2026-01-01','2027-01-01'),P('lp','2026-01-01','2027-01-01',0.5,'fulfilment-low-price')]});console.log('coverage packs (std + fulfilment-low-price):',J((r.coverage?.packs??[]).map(p=>[p.id,p.disposition,(p.reason||'').slice(0,70)])))}
const STD=P('std','2026-01-01','2027-01-01');
for(const ft of ['fulfilment-low-price','fulfilment_low_price','fulfillment','FBA_Fulfillment_Standard','fba-size-tier-fee','storage','fba fulfillment fee','FBAFulfilmentFee','fulfilment fee']){
 const alone=run(P('x','2026-01-01','2027-01-01',1,ft));const both=run([STD,P('x','2026-01-01','2027-01-01',0.5,ft)]);
 const r=runAudit({settlements:g.files,feePreview:g.feePreview,declared:g.declared,rulePack:[STD,P('x','2026-01-01','2027-01-01',0.5,ft)]});
 console.log(('['+ft+']').padEnd(30),'alone:',alone.d9.length?('read '+alone.d9[0].units+'u '+alone.d9[0].extra):'not run '+(alone.notRun[0]||'').slice(0,40),'| with std:',both.d9.length?('std used '+both.d9[0].extra):'held '+(both.notRun[0]||'').slice(0,40),'| note:',J([...(r.health.dataQuality||[]),...(r.health.notes||[])].filter(t=>/fee table|rule pack|look/i.test(t)).map(t=>t.slice(0,90))))}
