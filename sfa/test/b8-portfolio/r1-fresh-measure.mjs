const R=new URL('../../', import.meta.url).href;
const {genClient}=await import(R+'test/b8-portfolio/r1-gen.js');const {repostScan}=await import(R+'src/office/repost-scan.js');
const {fingerprintsFromRows}=await import(R+'src/workspace/line-fingerprint.js');
for(const [seed,n] of [[31337,120],[777,150],[2026,150]]) for(const [mode,amb] of [['clean',false],['plant',false],['clean',true],['plant',true]]){
 const rowsC=[],fpC=[];let exp=0,want={};
 for(let i=0;i<n;i++){const g=genClient(seed,i,{mode,ambiguous:amb});rowsC.push(g.client);exp+=g.expected.length;for(const e of g.expected)want[e.currency]=(want[e.currency]??0n)+e.excess;
  fpC.push({...g.client,periods:await Promise.all(g.client.periods.map(async p=>({periodId:p.periodId,order:p.order,lineFingerprints:await fingerprintsFromRows(p.rows,'salt'+i)})))});}
 const a=repostScan(rowsC),b=repostScan(fpC);
 const tot=r=>JSON.stringify(Object.fromEntries(Object.entries(r.totalsByCurrency).map(([c,t])=>[c,String(t.possibleExcessMinor)])));
 const w=JSON.stringify(Object.fromEntries(Object.entries(want).map(([c,v])=>[c,String(v)])));
 console.log(seed,n,mode,amb?'amb':'', 'planted',exp,'rows:',a.items.length,'amb',a.ambiguous.length,'fp:',b.items.length,'amb',b.ambiguous.length,'totalsEqualPlanted(fp)',mode==='plant'?tot(b)===w:'-', 'rows==fp',tot(a)===tot(b),'zero',a.zeroMoneyRows,b.zeroMoneyRows);
}
