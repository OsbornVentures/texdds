import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker, {summarizePaymentTraffic,collectPaymentEstimate,dayWindow,buildReport,reportText,sendReport} from '../telemetry/worker.mjs';

const window=dayWindow('2026-12-02');
const row=(ip,host,path='/checkout/pay',extra={})=>({clientIP:ip,clientRequestHTTPHost:host,clientRequestPath:path,datetime:'2026-12-02T12:00:00Z',clientRequestHTTPMethodName:'GET',edgeResponseStatus:200,edgeResponseContentTypeName:'html',userAgent:'Mozilla/5.0',...extra});
function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE payment_estimates(report_date TEXT PRIMARY KEY,collected_at INTEGER,payload TEXT);
    CREATE TABLE reported_sales(report_date TEXT PRIMARY KEY,total INTEGER,all_organic INTEGER,provenance TEXT,updated_at INTEGER);
    CREATE TABLE ad_metrics(report_date TEXT PRIMARY KEY,clicks INTEGER,impressions INTEGER,cost_micros INTEGER,currency TEXT,time_zone TEXT,provenance TEXT,updated_at INTEGER);
    CREATE TABLE journeys(id TEXT,channel TEXT);
    CREATE TABLE events(journey_id TEXT,name TEXT,detail TEXT,created_at INTEGER);
    CREATE TABLE daily_reports(report_date TEXT PRIMARY KEY,generated_at INTEGER,payload TEXT,delivery_status TEXT,message_id TEXT,sent_at INTEGER);`);
  const DB={prepare(sql){return {bind(...values){return {
    async first(){return sqlite.prepare(sql).get(...values)||null;},
    async all(){return {results:sqlite.prepare(sql).all(...values)};},
    async run(){const result=sqlite.prepare(sql).run(...values);return {meta:{changes:result.changes}};}
  };}};}};
  return {sqlite,env:{DB,TRACKING_STARTED_AT:'1'}};
}

test('counts both payment hosts once per address, excluding redirects, bots and other stages',()=>{
  const result=summarizePaymentTraffic([
    row('192.0.2.1','stg.texdds.com'),row('192.0.2.1','school.texdds.com'),
    row('192.0.2.2','school.texdds.com'),
    row('192.0.2.3','stg.texdds.com','/checkout/pay',{edgeResponseStatus:301}),
    row('192.0.2.4','school.texdds.com','/checkout/shipping'),
    row('192.0.2.5','school.texdds.com','/checkout/pay',{userAgent:'Googlebot'}),
    row('192.0.2.6','example.com'),
    row('192.0.2.7','school.texdds.com','/checkout/pay',{edgeResponseStatus:500}),
    row('192.0.2.8','school.texdds.com','/checkout/pay',{datetime:new Date(window.end).toISOString()}),
    row('192.0.2.9','school.texdds.com','/checkout/pay',{clientRequestHTTPMethodName:'POST'}),
    row('192.0.2.2','www.texdds.com','/texas/austin/',{datetime:'2026-12-02T11:00:00Z'}),
    row('192.0.2.1','school.texdds.com','/login',{datetime:'2026-12-02T11:00:00Z'})
  ],window);
  assert.equal(result.uniquePaymentIPs,2);assert.equal(result.paymentRequests,3);
  assert.equal(result.origins.locality,1);assert.equal(result.origins.unknown,1);
  assert.equal(result.measurementVersion,'dual-host-daily-ip-v2');
  assert.doesNotMatch(JSON.stringify(result),/192\.0\.2/);
});

test('insurance landing visitors reach the existing main-site payment estimate once per day',()=>{
  const result=summarizePaymentTraffic([
    row('192.0.2.15','www.texdds.com','/insurance-discount/',{datetime:'2026-12-02T11:00:00Z'}),
    row('192.0.2.15','school.texdds.com','/checkout/pay'),
    row('192.0.2.15','school.texdds.com','/checkout/pay',{datetime:'2026-12-02T12:05:00Z'})
  ],window);
  assert.equal(result.uniquePaymentIPs,1);
  assert.equal(result.paymentRequests,2);
  assert.deepEqual(result.origins,{ppc_page:0,homepage:0,locality:0,other_main_site:1,ambiguous:0,unknown:0});
  assert.doesNotMatch(JSON.stringify(result),/192\.0\.2\.15/);
});

test('collector requests both checkout hosts and only public hosts for earlier pages',async()=>{
  const requests=[];const original=globalThis.fetch;
  globalThis.fetch=async(_url,options)=>{
    const filter=JSON.parse(options.body).variables.filter;requests.push(filter);
    return Response.json({data:{viewer:{zones:[{httpRequestsAdaptive:filter.clientRequestPath?[row('192.0.2.1','school.texdds.com')]:[]}]}}});
  };
  try{
    const result=await collectPaymentEstimate({CF_ANALYTICS_TOKEN:'test',CF_ANALYTICS_ZONE_ID:'test'},window);
    assert.equal(result.uniquePaymentIPs,1);
    assert.deepEqual(requests[0].clientRequestHTTPHost_in,['stg.texdds.com','school.texdds.com']);
    assert.equal(requests[0].edgeResponseStatus_lt,300);
    assert.deepEqual(requests[1].clientRequestHTTPHost_in,['go.texdds.com','www.texdds.com','texdds.com']);
  }finally{globalThis.fetch=original;}
});

test('corrects old cache with retained original, keeps completed corrections stable, leaves sent email intact',async()=>{
  const {sqlite,env}=database();const original=globalThis.fetch;
  env.CF_ANALYTICS_TOKEN='test';env.CF_ANALYTICS_ZONE_ID='test';
  const old={status:'available',uniquePaymentIPs:0,paymentRequests:0};
  sqlite.prepare('INSERT INTO payment_estimates VALUES (?,?,?)').run('2026-12-02',window.end+1,JSON.stringify(old));
  sqlite.prepare('INSERT INTO daily_reports VALUES (?,?,?,?,?,?)').run('2026-12-02',window.end+1,'original email','sent','id',window.end+1);
  globalThis.fetch=async(_url,options)=>Response.json({data:{viewer:{zones:[{httpRequestsAdaptive:JSON.parse(options.body).variables.filter.clientRequestPath?[row('192.0.2.1','school.texdds.com')]:[]}]}}});
  try{
    const report=await buildReport(env,'2026-12-02');
    assert.equal(report.paymentEstimate.uniquePaymentIPs,1);
    assert.deepEqual(report.paymentEstimate.supersededEstimate,old);
    globalThis.fetch=()=>{throw new Error('Completed corrected history must not be re-queried');};
    assert.equal((await buildReport(env,'2026-12-02')).paymentEstimate.uniquePaymentIPs,1);
    assert.equal(sqlite.prepare('SELECT payload FROM daily_reports').get().payload,'original email');
    assert.equal((await sendReport(env,'2026-12-02')).status,'already_sent');
  }finally{globalThis.fetch=original;sqlite.close();}
});

test('unrecoverable old counts are incomplete, not zero, and are not overwritten',async()=>{
  const {sqlite,env}=database();
  const payload=JSON.stringify({status:'available',uniquePaymentIPs:0});
  sqlite.prepare('INSERT INTO payment_estimates VALUES (?,?,?)').run('2026-12-02',window.end+1,payload);
  try{
    const report=await buildReport(env,'2026-12-02');
    assert.equal(report.paymentEstimate.status,'historical_incomplete');
    assert.equal(report.paymentEstimate.uniquePaymentIPs,undefined);
    assert.equal(sqlite.prepare('SELECT payload FROM payment_estimates').get().payload,payload);
    assert.match(reportText(report),/full corrected history could not be recovered/);
  }finally{sqlite.close();}
});

test('plain-English email distinguishes visits, sales and disconnected ad totals; send stays deduplicated',async()=>{
  const {sqlite,env}=database();const sent=[];
  env.EMAIL_ENABLED='true';env.REPORT_EMAIL={async send(message){sent.push(message);return {messageId:'synthetic'};}};
  try{
    await sendReport(env,'2026-12-01');await sendReport(env,'2026-12-01');
    assert.equal(sent.length,1);assert.equal(sent[0].subject,'TexDDS daily activity — 2026-12-01');
    assert.match(sent[0].text,/Payment-page visitors: unavailable/);
    assert.match(sent[0].text,/does not tell us whether someone paid/);
    assert.match(sent[0].text,/does not mean the ads spent nothing/);
    assert.doesNotMatch(sent[0].text,/ROAS|attribution|landing journeys|organic candidates|51 sales/);
  }finally{sqlite.close();}
});

test('outbound routes are fixed and Worker still refuses LMS hosts',async()=>{
  for(const [offer,path] of [['course','addreset/1'],['bundle','addpackage/1']]){
    const response=await worker.fetch(new Request('https://go.texdds.com/out/'+offer+'?url=https://example.com&gclid=abcdef',{headers:{'Sec-GPC':'1'}}),{},{});
    assert.equal(response.status,302);assert.equal(response.headers.get('Location'),'https://school.texdds.com/'+path);
  }
  for(const host of ['school.texdds.com','stg.texdds.com'])assert.equal((await worker.fetch(new Request('https://'+host+'/'),{},{})).status,404);
});

test('Central-day boundaries retain daylight saving behavior',()=>{
  const fall=dayWindow('2026-11-01'),spring=dayWindow('2026-03-08');
  assert.equal(fall.end-fall.start,25*3600000);assert.equal(spring.end-spring.start,23*3600000);
});
