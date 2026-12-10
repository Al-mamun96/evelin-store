import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {encryptSecret,decryptSecret} from './crypto.ts';
import {getSettings} from './store-settings.ts';
import type {Order} from './orders.ts';
export type SmsEvent='placed'|'confirmed'|'shipped'|'delivered'|'cancelled'|'refund'|'manual';
export type SmsSettings={provider:'bulksmsbd'|'ssl'|'generic';apiKeyConfigured:boolean;senderId:string;genericUrl:string;genericMethod:'GET'|'POST';events:Record<Exclude<SmsEvent,'manual'>,boolean>;templates:Record<Exclude<SmsEvent,'manual'>,string>};
export type SmsRecord={id:string;order_id:string;phone:string;event:string;message:string;status:string;response:string;created_at:string};
const DEFAULT_TEMPLATES:Record<Exclude<SmsEvent,'manual'>,string>={
 placed:'আসসালামু আলাইকুম {name}, {store}-এ আপনার order {orderId} পেয়েছি। মোট ৳{total} (COD)। শীঘ্রই call করে confirm করা হবে।',
 confirmed:'{name}, আপনার order {orderId} confirm হয়েছে। COD ৳{due}। ডেলিভারির আগে call করা হবে। — {store}',
 shipped:'আপনার order {orderId} পাঠানো হয়েছে। Tracking: {tracking}। COD ৳{due} প্রস্তুত রাখুন। — {store}',
 delivered:'ধন্যবাদ {name}! আপনার order {orderId} delivered হয়েছে। কোনো সমস্যা থাকলে জানাবেন। পণ্যটি কেমন লাগলো, রিভিউ দিন: {reviewLink} — {store}',
 cancelled:'আপনার order {orderId} বাতিল করা হয়েছে। প্রশ্ন থাকলে call করুন। — {store}',
 refund:'{name}, আপনার order {orderId}-এর refund ৳{refund} পাঠানো হয়েছে ({method})। — {store}'
};
type Stored={provider:SmsSettings['provider'];apiKey:string;senderId:string;genericUrl:string;genericMethod:'GET'|'POST';events:SmsSettings['events'];templates:SmsSettings['templates']};
const DEFAULTS:Stored={provider:'bulksmsbd',apiKey:'',senderId:'',genericUrl:'',genericMethod:'POST',events:{placed:true,confirmed:true,shipped:true,delivered:true,cancelled:true,refund:true},templates:DEFAULT_TEMPLATES};
let ready=false;
function table(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS sms_log(id TEXT PRIMARY KEY,order_id TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL,event TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL,response TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')));`);
 ready=true;
}
function stored():Stored{
 const row=db().prepare("SELECT value FROM settings WHERE key='sms'").get();
 if(!row)return structuredClone(DEFAULTS);
 try{const parsed=JSON.parse(String(row.value));return {...structuredClone(DEFAULTS),...parsed,events:{...DEFAULTS.events,...parsed.events},templates:{...DEFAULT_TEMPLATES,...parsed.templates}};}catch{return structuredClone(DEFAULTS);}
}
export function getSmsSettings():SmsSettings{
 const s=stored();
 return {provider:s.provider,apiKeyConfigured:!!s.apiKey,senderId:s.senderId,genericUrl:s.genericUrl,genericMethod:s.genericMethod,events:s.events,templates:s.templates};
}
export function saveSmsSettings(raw:unknown){
 const input=z.object({provider:z.enum(['bulksmsbd','ssl','generic']),apiKey:z.string().trim().max(1000).optional(),clearKey:z.boolean().optional(),senderId:z.string().trim().max(30),genericUrl:z.string().trim().max(500).default(''),genericMethod:z.enum(['GET','POST']).default('POST'),events:z.object({placed:z.boolean(),confirmed:z.boolean(),shipped:z.boolean(),delivered:z.boolean(),cancelled:z.boolean(),refund:z.boolean()}),templates:z.object({placed:z.string().trim().min(1).max(1000),confirmed:z.string().trim().min(1).max(1000),shipped:z.string().trim().min(1).max(1000),delivered:z.string().trim().min(1).max(1000),cancelled:z.string().trim().min(1).max(1000),refund:z.string().trim().min(1).max(1000)})}).parse(raw);
 return transaction(()=>{
  const old=stored();
  const next:Stored={...input,apiKey:input.clearKey?'':input.apiKey?encryptSecret(input.apiKey):old.apiKey};
  db().prepare("INSERT INTO settings(key,value) VALUES ('sms',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(next));
  audit('SMS settings updated',input.provider);
  return getSmsSettings();
 });
}
function apiKey(){const s=stored();if(!s.apiKey)return '';try{return decryptSecret(s.apiKey);}catch{return '';}}
export function smsParts(message:string){
 const unicode=/[^\x00-\x7F]/.test(message);
 const length=[...message].length;
 if(unicode)return length<=70?1:Math.ceil(length/67);
 return length<=160?1:Math.ceil(length/153);
}
export function renderTemplate(template:string,order:Order,extra:{refund?:number;method?:string}={}){
 const store=getSettings().storeName||'Evelin';
 const site=(process.env.NEXT_PUBLIC_SITE_URL||'').replace(/\/$/,'');
 const reviewLink=site&&order.items[0]?site+'/products/'+order.items[0].id+'#reviews':'';
 return template.replaceAll('{name}',order.customer.split(' ')[0]||order.customer).replaceAll('{orderId}',order.id).replaceAll('{total}',String(order.total)).replaceAll('{due}',String(order.total-order.advance)).replaceAll('{tracking}',order.courier?.tracking_code||order.courier?.consignment_id||'').replaceAll('{refund}',String(extra.refund||0)).replaceAll('{method}',extra.method||'').replaceAll('{reviewLink}',reviewLink).replaceAll('{store}',store);
}
async function providerSend(phone:string,message:string){
 const s=stored(),key=apiKey();
 const msisdn='880'+phone.replace(/^\+?88/,'').replace(/^0/,'');
 if(!key&&s.provider!=='generic')throw new Error('SMS API key is not configured.');
 if(s.provider==='bulksmsbd'){
  const body=new URLSearchParams({api_key:key,type:/[^\x00-\x7F]/.test(message)?'unicode':'text',number:msisdn,senderid:s.senderId,message});
  const response=await fetch('https://bulksmsbd.net/api/smsapi',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(10000),cache:'no-store'});
  const result=await response.json().catch(()=>({})) as {response_code?:number;error_message?:string;success_message?:string};
  if(result.response_code!==202)throw new Error(result.error_message||'BulkSMSBD rejected the message (code '+(result.response_code||response.status)+').');
  return result.success_message||'SMS submitted';
 }
 if(s.provider==='ssl'){
  const response=await fetch('https://smsplus.sslwireless.com/api/v3/send-sms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({api_token:key,sid:s.senderId,msisdn,sms:message,csms_id:randomUUID().replaceAll('-','').slice(0,20)}),signal:AbortSignal.timeout(10000),cache:'no-store'});
  const result=await response.json().catch(()=>({})) as {status_code?:number;error_message?:string;smsinfo?:{sms_status?:string}[]};
  if(result.status_code!==200)throw new Error(result.error_message||'SSL Wireless rejected the message (code '+(result.status_code||response.status)+').');
  return result.smsinfo?.[0]?.sms_status||'SMS submitted';
 }
 const url=s.genericUrl.replaceAll('{number}',encodeURIComponent(msisdn)).replaceAll('{message}',encodeURIComponent(message)).replaceAll('{apiKey}',encodeURIComponent(key)).replaceAll('{senderId}',encodeURIComponent(s.senderId));
 if(!url.startsWith('https://'))throw new Error('Generic SMS URL must start with https://');
 const response=s.genericMethod==='GET'?await fetch(url,{signal:AbortSignal.timeout(10000),cache:'no-store'}):await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:msisdn,message,apiKey:key,senderId:s.senderId}),signal:AbortSignal.timeout(10000),cache:'no-store'});
 if(!response.ok)throw new Error('SMS gateway returned HTTP '+response.status+'.');
 return 'SMS submitted';
}
export async function sendSms(phone:string,message:string,meta:{orderId?:string;event:SmsEvent}){
 table();
 const id=randomUUID();
 try{
  const response=await providerSend(phone,message);
  db().prepare('INSERT INTO sms_log(id,order_id,phone,event,message,status,response) VALUES (?,?,?,?,?,?,?)').run(id,meta.orderId||'',phone,meta.event,message,'sent',response.slice(0,500));
  return {sent:true,id};
 }catch(error){
  const reason=error instanceof Error?error.message:'Unknown SMS error';
  try{db().prepare('INSERT INTO sms_log(id,order_id,phone,event,message,status,response) VALUES (?,?,?,?,?,?,?)').run(id,meta.orderId||'',phone,meta.event,message,'failed',reason.slice(0,500));}catch{}
  return {sent:false,id,error:reason};
 }
}
export async function notifyOrderEvent(order:Order,event:Exclude<SmsEvent,'manual'>,extra:{refund?:number;method?:string}={}){
 const s=stored();
 if(!s.events[event])return {sent:false,reason:'disabled'};
 if(!apiKey()&&s.provider!=='generic')return {sent:false,reason:'not-configured'};
 table();
 const already=db().prepare("SELECT id FROM sms_log WHERE order_id=? AND event=? AND status='sent'").get(order.id,event);
 if(already)return {sent:false,reason:'already-sent'};
 const message=renderTemplate(s.templates[event],order,extra);
 return sendSms(order.phone,message,{orderId:order.id,event});
}
export function fireOrderSms(order:Order,event:Exclude<SmsEvent,'manual'>,extra:{refund?:number;method?:string}={}){
 void notifyOrderEvent(order,event,extra).catch(()=>{});
}
export async function sendManualSms(raw:unknown){
 const input=z.object({orderId:z.string().trim().max(50).optional(),phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/,'Enter a valid Bangladesh mobile number'),message:z.string().trim().min(1).max(1000)}).parse(raw);
 return sendSms(input.phone.replace(/^\+?88/,''),input.message,{orderId:input.orderId,event:'manual'});
}
export async function sendTestSms(raw:unknown){
 const input=z.object({phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/,'Enter a valid Bangladesh mobile number')}).parse(raw);
 return sendSms(input.phone.replace(/^\+?88/,''),'Test SMS from '+(getSettings().storeName||'Evelin')+'. Your SMS gateway is working.',{event:'manual'});
}
export function listSmsLog(orderId?:string,limit=50):SmsRecord[]{
 table();
 const rows=orderId?db().prepare('SELECT * FROM sms_log WHERE order_id=? ORDER BY created_at DESC LIMIT ?').all(orderId,limit):db().prepare('SELECT * FROM sms_log ORDER BY created_at DESC LIMIT ?').all(limit);
 return rows as unknown as SmsRecord[];
}
