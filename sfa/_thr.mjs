import { createServer } from 'node:http'; import { readFileSync } from 'node:fs';
const ROOT='/tmp/ig2/sfa/'; const csp=readFileSync(ROOT+'web/index.html','utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0];
const server=createServer((q,s)=>{const p=new URL(q.url,'http://x').pathname.slice(1);try{let b=readFileSync(ROOT+p,'utf8');if(p.endsWith('.html'))b=b.replace('<!--CSP-->',csp);s.writeHead(200,{'content-type':p.endsWith('.html')?'text/html':'text/javascript'});s.end(b)}catch{s.writeHead(404);s.end()}});
await new Promise(r=>server.listen(0,r));
const pp=(await import('puppeteer-core')).default;
const heap=process.argv[2]||'';
const b=await pp.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox',...(heap?['--js-flags=--max-old-space-size='+heap]:[])]});
for (const rate of [1,4,6]) for (const [n,o] of [[100000,{}],[100000,{cancelAfterMs:600}],[490000,{}],[49000,{forceInline:true}]]) {
  const pg=await b.newPage(); const c=await pg.createCDPSession(); await c.send('Emulation.setCPUThrottlingRate',{rate});
  pg.on('workercreated',async w=>{ try{ const cl=w.client; await cl.send('Emulation.setCPUThrottlingRate',{rate}); }catch(e){ console.log('worker throttle failed',String(e).slice(0,80)); } });
  await pg.goto(`http://127.0.0.1:${server.address().port}/test/c-runtime/worker-page.html`);await pg.waitForFunction('window.__ready');
  let res; try { res=await Promise.race([pg.evaluate((n,o)=>window.__run(n,'mixed',o),n,o), new Promise(r=>setTimeout(()=>r({timeout:true}),100000))]); } catch(e){res={err:String(e).slice(0,100)}}
  console.log('rate',rate,n,JSON.stringify(o),JSON.stringify(res)); await pg.close().catch(()=>{});
}
await b.close();server.close();
