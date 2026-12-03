// Scoped, repository-first upload. Does not alter DNS, routes, schedules or D1.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const sha256=data=>createHash('sha256').update(data).digest('hex');
function command(...args){
  const result=spawnSync(args[0],args.slice(1),{cwd:root,encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw new Error(result.stderr||result.stdout||'Command failed');
  return result.stdout.trim();
}
const gate=JSON.parse(command(process.env.PYTHON||'python','scripts/static_release.py','gate'));
const packages=JSON.parse(command(process.env.PYTHON||'python','scripts/static_release.py','package'));
const packageHashes={};
for(const file of packages.files.filter(name=>name.endsWith('.zip')))packageHashes[file]=sha256(await readFile(path.join('dist',file)));
const config=JSON.parse(await readFile('telemetry/deployment.json','utf8'));
const committedConfig=spawnSync('git',['show','HEAD:telemetry/deployment.json'],{cwd:root,windowsHide:true});
assert.equal(committedConfig.status,0);
assert.deepEqual(config,JSON.parse(committedConfig.stdout.toString('utf8')));
assert.equal(config.script,'texdds-ppc');assert.equal(config.host,'go.texdds.com');
assert.equal(config.keep_assets,true);assert.deepEqual(config.databaseMigrations,[]);
const bytes=await readFile('telemetry/worker.mjs');
const committed=spawnSync('git',['show','HEAD:telemetry/worker.mjs'],{cwd:root,windowsHide:true});
assert.equal(committed.status,0);assert.equal(sha256(bytes),sha256(committed.stdout));
const prior=JSON.parse(await readFile('telemetry/import.json','utf8'));
let local={};
try{
  local=Object.fromEntries((await readFile('.env','utf8')).split(/\r?\n/).filter(l=>/^[A-Z_]+\s*=/.test(l)).map(l=>{
    const at=l.indexOf('=');return [l.slice(0,at).trim(),l.slice(at+1).trim().replace(/^['"]|['"]$/g,'')];
  }));
}catch(error){if(error.code!=='ENOENT')throw error;}
const account=process.env.CLOUDFLARE_ACCOUNT_ID||local.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN||local.CLOUDFLARE_API_TOKEN;
assert.ok(account&&token,'Missing local Cloudflare credentials');
const base='https://api.cloudflare.com/client/v4';
const scriptPath='/accounts/'+account+'/workers/scripts/texdds-ppc';
async function request(route,options={}){
  const response=await fetch(base+route,{...options,headers:{Authorization:'Bearer '+token,...options.headers}});
  if(!response.ok)throw new Error('Cloudflare operation failed: '+response.status+' '+route);
  return response;
}
async function api(route,options={}){
  const data=await (await request(route,options)).json();
  if(data.success===false)throw new Error('Cloudflare rejected '+route);
  return data.result;
}
async function remoteCode(){
  const form=await (await request(scriptPath)).formData();
  const modules=[];
  for(const [name,value] of form)if(/\.(?:mjs|js)$/.test(name))modules.push(typeof value==='string'?Buffer.from(value):Buffer.from(await value.arrayBuffer()));
  assert.equal(modules.length,1,'Expected the single imported Worker module');
  return modules[0];
}
async function snapshot(){
  const settings=await api(scriptPath+'/settings');
  const zone=(await api('/zones?name=texdds.com'))[0].id;
  const routes=await api('/zones/'+zone+'/workers/routes');
  assert.ok(!routes.some(r=>r.script==='texdds-ppc'),'Unexpected observer route');
  const domains=(await api('/accounts/'+account+'/workers/domains')).filter(d=>d.service==='texdds-ppc');
  assert.deepEqual(domains.map(d=>d.hostname),['go.texdds.com']);
  const bindingMap=Object.fromEntries(settings.bindings.map(b=>[b.name,b]));
  assert.equal(bindingMap.LANDING_HOST.text,'go.texdds.com');
  assert.equal(bindingMap.OBSERVE_STG.text,'false');assert.equal(bindingMap.OBSERVE_WEBSITE.text,'false');
  assert.equal(settings.compatibility_date,config.compatibility_date);
  assert.deepEqual([...new Set(settings.bindings.map(b=>b.type))].sort(),[...config.keep_bindings].sort());
  const schedules=await api(scriptPath+'/schedules');
  return {settings,routes,domains,schedules};
}
const before=await snapshot();
const oldBytes=await remoteCode();
const beforeHash=sha256(oldBytes),sourceHash=sha256(bytes);
assert.ok([prior.originalWorkerSHA256,sourceHash].includes(beforeHash),'Live Worker changed since review; inspect it before deployment');
// This read-only check uses opt-out headers and never follows a checkout link.
const validationHeaders={'User-Agent':'TexDDS-release-validation','Sec-GPC':'1'};
async function publicAssets(){
  const assets={};
  for(const pathname of ['/styles.css','/app.mjs','/season.mjs','/robots.txt','/assets/TXDDS_logo-316.webp','/assets/seal_large-240.webp','/assets/gary-randy-belair.webp','/assets/favicon.ico']){
    const response=await fetch('https://go.texdds.com'+pathname,{headers:validationHeaders});
    assert.equal(response.status,200,pathname);assets[pathname]=sha256(Buffer.from(await response.arrayBuffer()));
  }
  return assets;
}
const assetsBefore=await publicAssets();
const metadata={main_module:config.main_module,compatibility_date:config.compatibility_date,
  compatibility_flags:before.settings.compatibility_flags||[],keep_assets:true,
  keep_bindings:config.keep_bindings,assets:{config:{run_worker_first:true}},
  annotations:{'workers/message':'Checkout telemetry repair from '+gate.commit},
  ...(before.settings.placement?{placement:before.settings.placement}:{}),
  logpush:before.settings.logpush||false,tail_consumers:before.settings.tail_consumers||[]};
const form=new FormData();
form.set('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
form.set('worker.mjs',new Blob([bytes],{type:'application/javascript+module'}),'worker.mjs');
await api(scriptPath,{method:'PUT',body:form});
const deployment=(await api(scriptPath+'/deployments')).deployments[0];
const receipt={schemaVersion:1,service:'texdds-ppc',host:'go.texdds.com',sourceCommit:gate.commit,
  workflowRun:gate.workflowRun,deploymentId:deployment.id,versions:deployment.versions,
  deployedAt:deployment.created_on,workerSHA256:sourceHash,previousWorkerSHA256:beforeHash,
  packageSHA256:packageHashes,
  deploymentConfigSHA256:sha256(committedConfig.stdout),
  metadataSHA256:sha256(JSON.stringify(metadata)),retainedAssetSHA256:assetsBefore,verification:'PENDING'};
await mkdir('docs/deployments',{recursive:true});
const receiptPath=path.join('docs/deployments',gate.commit+'-telemetry-'+deployment.id+'.json');
await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');
try{
  assert.equal(sha256(await remoteCode()),sourceHash,'Uploaded module differs from committed bytes');
  const after=await snapshot();
  assert.deepEqual(after.settings.bindings,before.settings.bindings,'Bindings changed');
  assert.deepEqual(after.routes,before.routes,'Routes changed');assert.deepEqual(after.domains,before.domains,'Domains changed');
  assert.deepEqual(after.schedules,before.schedules,'Schedules changed');
  assert.deepEqual(await publicAssets(),assetsBefore,'Existing PPC assets changed');
  for(const [offer,route] of [['course','addreset/1'],['bundle','addpackage/1']]){
    let response;
    for(let attempt=0;attempt<10;attempt++){
      response=await fetch('https://go.texdds.com/out/'+offer,{headers:validationHeaders,redirect:'manual'});
      if(response.status===302&&response.headers.get('Location')==='https://school.texdds.com/'+route)break;
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    assert.equal(response.status,302);assert.equal(response.headers.get('Location'),'https://school.texdds.com/'+route);
  }
  receipt.verification='PASS';receipt.verifiedAt=new Date().toISOString();
  receipt.checks=['committed module bytes','existing asset hashes','unchanged bindings','unchanged routes and domains','unchanged schedules','course and bundle redirects'];
}catch(error){receipt.verification='FAILED';receipt.verificationError=error.message;throw error;}
finally{await writeFile(receiptPath,JSON.stringify(receipt,null,2)+'\n');}
console.log(JSON.stringify({status:receipt.verification,commit:gate.commit,deploymentId:deployment.id,receiptPath},null,2));
