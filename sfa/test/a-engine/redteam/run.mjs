// Usage: node run.mjs <path-to-clone>/sfa [scenarioId ...]   (or SFA_SRC=<path-to-clone>/sfa)
// Exit code 0 only when every selected scenario passes. Prints expected text and the engine's observed value for each failure.
import {SCENARIOS} from './scenarios.mjs';
import path from 'node:path'; import {pathToFileURL} from 'node:url';
const src=path.resolve(process.argv[2]||process.env.SFA_SRC||'.');
const {runAudit}=await import(pathToFileURL(path.join(src,'src/index.js')).href);
const only=process.argv.slice(3); let bad=0;
for(const s of SCENARIOS){ if(only.length&&!only.includes(s.id)) continue;
  let res; try{ res=s.check(runAudit(s.build())); }catch(e){ res={pass:false,got:'THREW '+e.message}; }
  console.log((res.pass?'PASS ':'FAIL ')+s.id+' (finding '+s.finding+') '+s.what);
  if(!res.pass){ bad++; console.log('     expected: '+s.expected); console.log('     got:      '+JSON.stringify(res.got)); } }
console.log(bad?`${bad} scenario(s) failed`:'all passed'); process.exit(bad?1:0);
