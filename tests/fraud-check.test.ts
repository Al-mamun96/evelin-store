import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'evelin-fraud-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='test-secret-test-secret-test-secret-1234';
const {normalizePhone,parseSteadfastStats,parsePathaoStats,parseRedxStats,parseCarrybeeStats,parsePaperflyStats,aggregateResults,saveFraudSettings,checkPhone,cachedFraudResult}=await import('../lib/fraud-check.ts');
const {db}=await import('../lib/db.ts');
const THRESHOLDS={highRiskBelow:50,watchBelow:80,minParcels:3};
test('phone normalization accepts BD formats and rejects junk',()=>{
 assert.equal(normalizePhone('01712345678'),'01712345678');
 assert.equal(normalizePhone('+8801712345678'),'01712345678');
 assert.equal(normalizePhone('8801712345678'),'01712345678');
 assert.equal(normalizePhone('01712-345678'),'01712345678');
 assert.equal(normalizePhone('12345'),null);
 assert.equal(normalizePhone(''),null);
});
test('courier parsers map panel payloads to unified stats',()=>{
 assert.deepEqual(parseSteadfastStats({total_delivered:'9',total_cancelled:'1'}),{success:9,cancel:1,total:10,successRatio:90});
 assert.deepEqual(parsePathaoStats({data:{customer:{successful_delivery:3,total_delivery:5}}}),{success:3,cancel:2,total:5,successRatio:60});
 assert.deepEqual(parseRedxStats({data:{deliveredParcels:7,totalParcels:8}}),{success:7,cancel:1,total:8,successRatio:87.5});
 assert.deepEqual(parseCarrybeeStats({data:{total_order:4,cancelled_order:1,success_rate:75}}),{success:3,cancel:1,total:4,successRatio:75});
 assert.deepEqual(parseCarrybeeStats({data:{total_order:4,cancelled_order:1,success_rate:0}}),{success:3,cancel:1,total:4,successRatio:75});
 assert.deepEqual(parsePaperflyStats({totalRecords:3,records:[{status:'Delivered'},{status:'Returned'},{status:'Delivered'}]}),{success:2,cancel:1,total:3,successRatio:66.67});
 assert.deepEqual(parseSteadfastStats({}),{success:0,cancel:0,total:0,successRatio:0});
});
test('aggregation sums couriers and grades risk',()=>{
 const ok=aggregateResults([{courier:'steadfast',label:'Steadfast',stats:{success:18,cancel:2,total:20,successRatio:90}},{courier:'pathao',label:'Pathao',skipped:'Credentials not set'}],THRESHOLDS);
 assert.deepEqual(ok.totals,{success:18,cancel:2,total:20,successRatio:90});assert.equal(ok.risk,'ok');
 const high=aggregateResults([{courier:'steadfast',label:'Steadfast',stats:{success:2,cancel:8,total:10,successRatio:20}}],THRESHOLDS);
 assert.equal(high.risk,'high');
 const watch=aggregateResults([{courier:'redx',label:'RedX',stats:{success:7,cancel:3,total:10,successRatio:70}}],THRESHOLDS);
 assert.equal(watch.risk,'watch');
 const unknown=aggregateResults([{courier:'redx',label:'RedX',stats:{success:1,cancel:1,total:2,successRatio:50}}],THRESHOLDS);
 assert.equal(unknown.risk,'unknown');
 const none=aggregateResults([{courier:'redx',label:'RedX',error:'down'}],THRESHOLDS);
 assert.equal(none.risk,'unknown');assert.equal(none.totals.total,0);
});
test('settings encrypt passwords and never expose them',()=>{
 const saved=saveFraudSettings({enabled:true,autoCheck:true,alertOnHighRisk:true,cacheHours:12,highRiskBelow:50,watchBelow:80,minParcels:3,credentials:{steadfast:{user:'merchant@example.com',password:'secret-pass',enabled:true}}});
 assert.equal(saved.credentials.steadfast.configured,true);
 assert.equal(saved.credentials.steadfast.user,'merchant@example.com');
 assert.ok(!JSON.stringify(saved).includes('secret-pass'));
 const raw=String((db().prepare("SELECT value FROM settings WHERE key='fraudcheck'").get() as {value:string}).value);
 assert.ok(!raw.includes('secret-pass'),'password stored encrypted');
 const again=saveFraudSettings({enabled:true,autoCheck:false,alertOnHighRisk:true,cacheHours:12,highRiskBelow:50,watchBelow:80,minParcels:3,credentials:{steadfast:{user:'merchant@example.com',enabled:true}}});
 assert.equal(again.credentials.steadfast.configured,true,'blank password keeps saved one');
});
test('checkPhone serves fresh cache without network and validates numbers',async()=>{
 db().exec("CREATE TABLE IF NOT EXISTS fraud_checks(phone TEXT PRIMARY KEY,results TEXT NOT NULL,checked_at TEXT NOT NULL DEFAULT(datetime('now')));");
 const stored={phone:'01712345678',checkedAt:new Date().toISOString(),fromCache:false,results:[{courier:'steadfast',label:'Steadfast',stats:{success:9,cancel:1,total:10,successRatio:90}}],totals:{success:9,cancel:1,total:10,successRatio:90},risk:'ok'};
 db().prepare("INSERT INTO fraud_checks(phone,results,checked_at) VALUES (?,?,datetime('now')) ON CONFLICT(phone) DO UPDATE SET results=excluded.results,checked_at=excluded.checked_at").run('01712345678',JSON.stringify(stored));
 const result=await checkPhone('+8801712345678');
 assert.equal(result.fromCache,true);assert.equal(result.risk,'ok');assert.equal(result.totals.total,10);
 assert.equal(cachedFraudResult('01712345678')?.risk,'ok');
 await assert.rejects(()=>checkPhone('999'),/valid Bangladeshi/);
});
