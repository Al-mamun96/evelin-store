// Courier fraud checks: delivery-history lookups by customer phone across
// Steadfast, Pathao, RedX, Paperfly and Carrybee merchant panels.
// Flows adapted from the MIT-licensed open-source projects
// brightfuturesoft/fraud-checker-bd-courier (Node) and
// azmolla/fraud-checker-bd-courier (PHP). These are unofficial merchant-panel
// endpoints: they log in with the store's own courier credentials, so a
// courier changing its panel can break a check until updated here.
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {encryptSecret,decryptSecret} from './crypto.ts';
import {sendTelegramText} from './telegram.ts';
import {getSettings} from './store-settings.ts';
export const COURIERS=['steadfast','pathao','redx','paperfly','carrybee'] as const;
export type CourierKey=typeof COURIERS[number];
export type CourierStats={success:number;cancel:number;total:number;successRatio:number};
export type CourierResult={courier:CourierKey;label:string;stats?:CourierStats;error?:string;skipped?:string};
export type FraudResult={phone:string;checkedAt:string;fromCache:boolean;results:CourierResult[];totals:CourierStats;risk:'high'|'watch'|'ok'|'unknown'};
const LABELS:Record<CourierKey,string>={steadfast:'Steadfast',pathao:'Pathao',redx:'RedX',paperfly:'Paperfly',carrybee:'Carrybee'};
type Credential={user:string;passwordEncrypted:string;enabled:boolean};
export type FraudSettings={enabled:boolean;autoCheck:boolean;alertOnHighRisk:boolean;cacheHours:number;highRiskBelow:number;watchBelow:number;minParcels:number;credentials:Record<CourierKey,Credential>};
const DEFAULTS:FraudSettings={enabled:true,autoCheck:true,alertOnHighRisk:true,cacheHours:24,highRiskBelow:50,watchBelow:80,minParcels:3,credentials:Object.fromEntries(COURIERS.map(c=>[c,{user:'',passwordEncrypted:'',enabled:true}])) as Record<CourierKey,Credential>};
let ready=false;
function tables(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS fraud_checks(phone TEXT PRIMARY KEY,results TEXT NOT NULL,checked_at TEXT NOT NULL DEFAULT(datetime('now')));`);
 ready=true;
}
export function normalizePhone(raw:string):string|null{
 const digits=String(raw||'').replace(/[^\d]/g,'');
 const local=digits.startsWith('880')?digits.slice(2):digits;
 return /^01[3-9]\d{8}$/.test(local)?local:null;
}
export function getFraudSettings():FraudSettings{
 const row=db().prepare("SELECT value FROM settings WHERE key='fraudcheck'").get();
 if(!row)return structuredClone(DEFAULTS);
 try{
  const parsed=JSON.parse(String(row.value));
  const merged={...structuredClone(DEFAULTS),...parsed,credentials:{...structuredClone(DEFAULTS.credentials),...(parsed.credentials||{})}};
  return merged;
 }catch{return structuredClone(DEFAULTS);}
}
export function publicFraudSettings(){
 const s=getFraudSettings();
 return {enabled:s.enabled,autoCheck:s.autoCheck,alertOnHighRisk:s.alertOnHighRisk,cacheHours:s.cacheHours,highRiskBelow:s.highRiskBelow,watchBelow:s.watchBelow,minParcels:s.minParcels,credentials:Object.fromEntries(COURIERS.map(c=>[c,{user:s.credentials[c].user,enabled:s.credentials[c].enabled,configured:!!(s.credentials[c].user&&s.credentials[c].passwordEncrypted)}]))};
}
export function saveFraudSettings(raw:unknown){
 const credential=z.object({user:z.string().trim().max(120),password:z.string().max(300).optional(),enabled:z.boolean()});
 const input=z.object({enabled:z.boolean(),autoCheck:z.boolean(),alertOnHighRisk:z.boolean(),cacheHours:z.number().int().min(1).max(168),highRiskBelow:z.number().int().min(0).max(100),watchBelow:z.number().int().min(0).max(100),minParcels:z.number().int().min(1).max(50),credentials:z.record(z.string(),credential)}).parse(raw);
 return transaction(()=>{
  const current=getFraudSettings();
  const credentials={...current.credentials};
  for(const c of COURIERS){
   const next=input.credentials[c];if(!next)continue;
   credentials[c]={user:next.user,enabled:next.enabled,passwordEncrypted:next.password?encryptSecret(next.password):current.credentials[c].passwordEncrypted};
   if(!next.user)credentials[c].passwordEncrypted='';
  }
  const settings:FraudSettings={enabled:input.enabled,autoCheck:input.autoCheck,alertOnHighRisk:input.alertOnHighRisk,cacheHours:input.cacheHours,highRiskBelow:input.highRiskBelow,watchBelow:Math.max(input.watchBelow,input.highRiskBelow),minParcels:input.minParcels,credentials};
  db().prepare("INSERT INTO settings(key,value) VALUES ('fraudcheck',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(settings));
  audit('Fraud check settings updated','enabled '+(settings.enabled?'on':'off')+', auto-check '+(settings.autoCheck?'on':'off'));
  return publicFraudSettings();
 });
}
function passwordOf(settings:FraudSettings,c:CourierKey){const enc=settings.credentials[c].passwordEncrypted;if(!enc)return '';try{return decryptSecret(enc);}catch{return '';}}
function ratio(success:number,total:number){return total>0?Math.round(success/total*10000)/100:0;}
export function parseSteadfastStats(json:any):CourierStats{const success=Number.parseInt(json?.total_delivered??0,10)||0,cancel=Number.parseInt(json?.total_cancelled??0,10)||0,total=success+cancel;return {success,cancel,total,successRatio:ratio(success,total)};}
export function parsePathaoStats(json:any):CourierStats{const success=Number.parseInt(json?.data?.customer?.successful_delivery??0,10)||0,total=Number.parseInt(json?.data?.customer?.total_delivery??0,10)||0;return {success,cancel:Math.max(0,total-success),total,successRatio:ratio(success,total)};}
export function parseRedxStats(json:any):CourierStats{const success=Number.parseInt(json?.data?.deliveredParcels??0,10)||0,total=Number.parseInt(json?.data?.totalParcels??0,10)||0;return {success,cancel:Math.max(0,total-success),total,successRatio:ratio(success,total)};}
export function parseCarrybeeStats(json:any):CourierStats{const data=json?.data??{};const total=Number.parseInt(data.total_order??0,10)||0,cancel=Number.parseInt(data.cancelled_order??0,10)||0,success=Math.max(0,total-cancel);const parsed=Number.parseFloat(data.success_rate??0);return {success,cancel,total,successRatio:total>0&&!parsed?ratio(success,total):parsed||0};}
export function parsePaperflyStats(json:any):CourierStats{const total=Number.parseInt(json?.totalRecords??0,10)||0;let success=0,cancel=0;for(const record of Array.isArray(json?.records)?json.records:[]){const status=String(record?.status??'').toLowerCase();if(status.includes('delivered')||status.includes('success'))success++;else if(status.includes('return')||status.includes('cancel')||status.includes('fail'))cancel++;}const parsed=success+cancel;return {success,cancel,total,successRatio:parsed>0?ratio(success,parsed):0};}
export function aggregateResults(results:CourierResult[],settings:Pick<FraudSettings,'highRiskBelow'|'watchBelow'|'minParcels'>){
 let success=0,cancel=0,total=0;
 for(const r of results)if(r.stats){success+=r.stats.success;cancel+=r.stats.cancel;total+=r.stats.total;}
 const totals:CourierStats={success,cancel,total,successRatio:ratio(success,total)};
 const risk:FraudResult['risk']=total<settings.minParcels?'unknown':totals.successRatio<settings.highRiskBelow?'high':totals.successRatio<settings.watchBelow?'watch':'ok';
 return {totals,risk};
}
function parseCookies(response:Response){const cookies:Record<string,string>={};const raw=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():[response.headers.get('set-cookie')||''].filter(Boolean);for(const cookie of raw){const pair=cookie.split(';')[0],idx=pair.indexOf('=');if(idx>0)cookies[pair.slice(0,idx).trim()]=pair.slice(idx+1).trim();}return cookies;}
function cookieHeader(cookies:Record<string,string>){return Object.entries(cookies).map(([n,v])=>n+'='+v).join('; ');}
const isRedirect=(s:number)=>[301,302,303,307,308].includes(s);
const timed=(init:RequestInit={}):RequestInit=>({...init,signal:AbortSignal.timeout(20000)});
const tokenCache=new Map<string,{value:any;expires:number}>();
function cacheGet(key:string){const hit=tokenCache.get(key);return hit&&hit.expires>Date.now()?hit.value:null;}
function cachePut(key:string,value:any,seconds:number){tokenCache.set(key,{value,expires:Date.now()+seconds*1000});}
async function steadfastCheck(phone:string,user:string,password:string):Promise<CourierStats>{
 const base='https://steadfast.com.bd';
 const loginPage=await fetch(base+'/login',timed({redirect:'manual'}));
 const html=await loginPage.text();
 const token=html.match(/<input type="hidden" name="_token" value="(.*?)"/)?.[1];
 if(!token)throw new Error('Steadfast login page changed (no CSRF token).');
 let cookies=parseCookies(loginPage);
 const login=await fetch(base+'/login',timed({method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded',Cookie:cookieHeader(cookies)},body:new URLSearchParams({_token:token,email:user,password})}));
 if(!(login.ok||isRedirect(login.status)))throw new Error('Steadfast login failed ('+login.status+'). Check credentials.');
 cookies={...cookies,...parseCookies(login)};
 const response=await fetch(base+'/user/frauds/check/'+encodeURIComponent(phone),timed({redirect:'manual',headers:{Cookie:cookieHeader(cookies),Accept:'application/json','X-Requested-With':'XMLHttpRequest'}}));
 if(!response.ok)throw new Error('Steadfast fraud lookup failed ('+response.status+').');
 return parseSteadfastStats(await response.json());
}
async function pathaoCheck(phone:string,user:string,password:string):Promise<CourierStats>{
 const base='https://merchant.pathao.com';
 const login=await fetch(base+'/api/v1/login',timed({method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({username:user,password})}));
 if(!login.ok)throw new Error('Pathao login failed ('+login.status+'). Check credentials.');
 const token=String((await login.json())?.access_token||'').trim();
 if(!token)throw new Error('Pathao returned no access token.');
 const response=await fetch(base+'/api/v1/user/success',timed({method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+token},body:JSON.stringify({phone})}));
 if(!response.ok)throw new Error('Pathao lookup failed ('+response.status+').');
 return parsePathaoStats(await response.json());
}
async function redxCheck(phone:string,user:string,password:string):Promise<CourierStats>{
 const headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',Accept:'application/json, text/plain, */*'};
 let token=cacheGet('redx_token') as string|null;
 if(!token){
  const login=await fetch('https://api.redx.com.bd/v4/auth/login',timed({method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({phone:'88'+user,password})}));
  if(!login.ok)throw new Error('RedX login failed ('+login.status+'). Check credentials.');
  token=(await login.json())?.data?.accessToken||null;
  if(!token)throw new Error('RedX returned no access token.');
  cachePut('redx_token',token,50*60);
 }
 const response=await fetch('https://redx.com.bd/api/redx_se/admin/parcel/customer-success-return-rate?phoneNumber='+encodeURIComponent('88'+phone),timed({redirect:'manual',headers:{...headers,'Content-Type':'application/json',Authorization:'Bearer '+token}}));
 if(response.status===401){tokenCache.delete('redx_token');throw new Error('RedX session expired — try again.');}
 if(!response.ok)throw new Error('RedX lookup failed ('+response.status+'). RedX rate-limits lookups; wait a minute.');
 return parseRedxStats(await response.json());
}
async function paperflyCheck(phone:string,user:string,password:string):Promise<CourierStats>{
 const base='https://go-app.paperfly.com.bd/merchant/api/react';
 let token=cacheGet('paperfly_token') as string|null;
 if(!token){
  const login=await fetch(base+'/authentication/login_using_password.php',timed({method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({username:user,password})}));
  const json=await login.json().catch(()=>null);
  if(!login.ok||!json?.token)throw new Error('Paperfly login failed ('+login.status+'). Check credentials.');
  token=json.token;cachePut('paperfly_token',token,3300);
 }
 const response=await fetch(base+'/smart-check/list.php',timed({method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/plain, */*',Authorization:'Bearer '+token},body:JSON.stringify({search_text:phone,limit:50,page:1})}));
 if(!response.ok)throw new Error('Paperfly lookup failed ('+response.status+').');
 return parsePaperflyStats(await response.json());
}
async function carrybeeCheck(phone:string,user:string,password:string):Promise<CourierStats>{
 const merchant='https://merchant.carrybee.com',api='https://api-merchant.carrybee.com';
 const headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) width/1920 height/1080',Accept:'application/json'};
 let auth=cacheGet('carrybee_auth') as {accessToken:string;businessId:string}|null;
 if(!auth){
  const csrfResponse=await fetch(merchant+'/api/auth/csrf',timed({redirect:'manual',headers:{...headers,Referer:merchant+'/login'}}));
  const csrf=await csrfResponse.json().catch(()=>null);
  let cookies=parseCookies(csrfResponse);
  if(!csrfResponse.ok||!csrf?.csrfToken)throw new Error('Carrybee login page changed (no CSRF token).');
  const loginPhone='+88'+user.replace(/^[+8]+/,'');
  const login=await fetch(merchant+'/api/auth/callback/login?',timed({method:'POST',redirect:'manual',headers:{...headers,Referer:merchant+'/login','Content-Type':'application/x-www-form-urlencoded',Cookie:cookieHeader(cookies)},body:new URLSearchParams({phone:loginPhone,password,csrfToken:csrf.csrfToken,callbackUrl:merchant+'/login'})}));
  cookies={...cookies,...parseCookies(login)};
  if(!(login.ok||isRedirect(login.status)))throw new Error('Carrybee login failed ('+login.status+'). Check credentials.');
  const sessionResponse=await fetch(merchant+'/api/auth/session',timed({redirect:'manual',headers:{...headers,Referer:merchant+'/login',Cookie:cookieHeader(cookies)}}));
  const session=await sessionResponse.json().catch(()=>null);
  if(!sessionResponse.ok||!session?.accessToken||!session?.user?.selectedBusinessId)throw new Error('Carrybee login failed. Check credentials.');
  auth={accessToken:session.accessToken,businessId:String(session.user.selectedBusinessId)};
  cachePut('carrybee_auth',auth,55*60);
 }
 const response=await fetch(api+'/api/v2/businesses/'+auth.businessId+'/fraud-check/'+encodeURIComponent(phone),timed({redirect:'manual',headers:{'User-Agent':headers['User-Agent'],Accept:'application/json',Authorization:'Bearer '+auth.accessToken}}));
 if(response.status===401){tokenCache.delete('carrybee_auth');throw new Error('Carrybee session expired — try again.');}
 const payload=await response.json().catch(()=>null);
 if(!response.ok||payload?.error)throw new Error('Carrybee lookup failed ('+response.status+').');
 return parseCarrybeeStats(payload);
}
const CHECKERS:Record<CourierKey,(phone:string,user:string,password:string)=>Promise<CourierStats>>={steadfast:steadfastCheck,pathao:pathaoCheck,redx:redxCheck,paperfly:paperflyCheck,carrybee:carrybeeCheck};
export async function checkPhone(rawPhone:string,force=false):Promise<FraudResult>{
 tables();
 const phone=normalizePhone(rawPhone);
 if(!phone)throw new Error('Enter a valid Bangladeshi mobile number (01XXXXXXXXX).');
 const settings=getFraudSettings();
 if(!force){
  const cached=db().prepare('SELECT results,checked_at FROM fraud_checks WHERE phone=?').get(phone) as {results:string;checked_at:string}|undefined;
  if(cached){
   const ageHours=(Date.now()-new Date(cached.checked_at.replace(' ','T')+'Z').getTime())/3600000;
   if(ageHours<settings.cacheHours){const parsed=JSON.parse(cached.results);return {...parsed,fromCache:true};}
  }
 }
 const results:CourierResult[]=await Promise.all(COURIERS.map(async c=>{
  const cred=settings.credentials[c];
  if(!settings.enabled)return {courier:c,label:LABELS[c],skipped:'Fraud check is off'};
  if(!cred.enabled)return {courier:c,label:LABELS[c],skipped:'Turned off'};
  const password=passwordOf(settings,c);
  if(!cred.user||!password)return {courier:c,label:LABELS[c],skipped:'Credentials not set'};
  try{return {courier:c,label:LABELS[c],stats:await CHECKERS[c](phone,cred.user,password)};}
  catch(error){return {courier:c,label:LABELS[c],error:error instanceof Error?error.message:'Lookup failed'};}
 }));
 const {totals,risk}=aggregateResults(results,settings);
 const result:FraudResult={phone,checkedAt:new Date().toISOString(),fromCache:false,results,totals,risk};
 db().prepare("INSERT INTO fraud_checks(phone,results,checked_at) VALUES (?,?,datetime('now')) ON CONFLICT(phone) DO UPDATE SET results=excluded.results,checked_at=excluded.checked_at").run(phone,JSON.stringify(result));
 return result;
}
export function cachedFraudResult(rawPhone:string):FraudResult|null{
 tables();
 const phone=normalizePhone(rawPhone);if(!phone)return null;
 const row=db().prepare('SELECT results FROM fraud_checks WHERE phone=?').get(phone) as {results:string}|undefined;
 if(!row)return null;
 try{return {...JSON.parse(row.results),fromCache:true};}catch{return null;}
}
export async function autoCheckOrder(order:{id:string;phone:string;customer:string;total:number}){
 try{
  const settings=getFraudSettings();
  if(!settings.enabled||!settings.autoCheck)return;
  const result=await checkPhone(order.phone);
  if(result.risk==='high'&&settings.alertOnHighRisk){
   await sendTelegramText('⚠️ High-risk order at '+(getSettings().storeName||'Evelin')+': '+order.id+'\n'+order.customer+' · '+order.phone+'\nCourier history: '+result.totals.success+' delivered / '+result.totals.cancel+' cancelled ('+result.totals.successRatio+'% success across '+result.totals.total+' parcels).\nConsider calling to confirm before shipping.').catch(()=>false);
  }
 }catch{}
}
