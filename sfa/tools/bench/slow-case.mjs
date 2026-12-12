import { createServer } from 'node:http'; import { readFileSync } from 'node:fs';
const [rate,n,o,heap]=[Number(process.argv[2]),Number(process.argv[3]),JSON.parse(process.argv[4]||'{}'),process.argv[5]||''];
const ROOT=new URL('../../', import.meta.url).pathname; const csp=readFileSync(ROOT+'web/index.html','utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0];
const server=createServer((q,s)=>{const p=new URL(q.url,'http://x').pathname.slice(1);try{let b=readFileSync(ROOT+p,'utf8');if(p.endsWith('.html'))b=b.replace('<!--CSP-->',csp);s.writeHead(200,{'content-type':p.endsWith('.html')?'text/html':'text/javascript'});s.end(b)}catch{s.writeHead(404);s.end()}});
await new Promise(r=>server.listen(0,r));
const pp=(await import('puppeteer-core')).default;
const b=await pp.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox',...(heap?['--js-flags=--max-old-space-size='+heap]:[])]});
const pg=await b.newPage(); const c=await pg.createCDPSession(); 
await pg.goto(`http://127.0.0.1:${server.address().port}/test/c-runtime/worker-page.html`);await pg.waitForFunction('window.__ready');
// pre-generate happens inside __run before timing starts; throttle only after data exists? throttle page now (affects generation too, so generate first)
await pg.evaluate((n)=>window.__prep(n,'mixed'),n);

const res=await Promise.race([pg.evaluate((n,o)=>window.__run(n,'mixed',o),n,o), new Promise(r=>setTimeout(()=>r({timeout:'>100s'}),100000))]);
console.log(JSON.stringify({rate,n,o,heap,...res}));
await b.close().catch(()=>{});process.exit(0);
