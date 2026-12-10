import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {getProduct} from './products.ts';
import {effectivePrice} from './catalog.ts';
import {deliveryFor} from './store-settings.ts';
import {calculatePromos} from './promotions.ts';
import {sendAbandonedAlert} from './telegram.ts';
export type CheckoutLead={id:string;leadKey:string;phone:string;customer:string;address:string;zone:string;note:string;items:{id:string;size:string;quantity:number}[];couponCode:string;status:'started'|'abandoned'|'contacted'|'recovered'|'dismissed';orderId:string;value:number;createdAt:string;updatedAt:string};
export type RecoverySettings={enabled:boolean;delayMinutes:number;telegramAlert:boolean};
let ready=false;
function table(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS checkout_leads(id TEXT PRIMARY KEY,lead_key TEXT NOT NULL UNIQUE,phone TEXT NOT NULL,customer TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',zone TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',items TEXT NOT NULL,coupon_code TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'started',order_id TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')),updated_at TEXT NOT NULL DEFAULT(datetime('now')),alerted_at TEXT NOT NULL DEFAULT '',contacted_at TEXT NOT NULL DEFAULT '');`);
 ready=true;
}
export function getRecoverySettings():RecoverySettings{
 const row=db().prepare("SELECT value FROM settings WHERE key='recovery'").get();
 const defaults:RecoverySettings={enabled:true,delayMinutes:30,telegramAlert:true};
 if(!row)return defaults;
 try{return {...defaults,...JSON.parse(String(row.value))};}catch{return defaults;}
}
export function saveRecoverySettings(raw:unknown){
 const input=z.object({enabled:z.boolean(),delayMinutes:z.number().int().min(5).max(1440),telegramAlert:z.boolean()}).parse(raw);
 return transaction(()=>{db().prepare("INSERT INTO settings(key,value) VALUES ('recovery',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(input));audit('Recovery settings updated','abandoned checkouts');return input;});
}
function leadValue(items:{id:string;size:string;quantity:number}[],zone:string,couponCode:string){
 try{
  const lines=items.map(i=>{const p=getProduct(i.id);return {id:i.id,size:i.size,quantity:i.quantity,price:p?effectivePrice(p):0};});
  return calculatePromos(lines,deliveryFor(zone||'dhaka').fee,{couponCode:couponCode||undefined}).total;
 }catch{return items.reduce((s,i)=>{const p=getProduct(i.id);return s+(p?effectivePrice(p):0)*i.quantity;},0);}
}
function hydrate(row:Record<string,unknown>):CheckoutLead{
 const items=JSON.parse(String(row.items)) as {id:string;size:string;quantity:number}[];
 return {id:String(row.id),leadKey:String(row.lead_key),phone:String(row.phone),customer:String(row.customer),address:String(row.address),zone:String(row.zone),note:String(row.note),items,couponCode:String(row.coupon_code),status:String(row.status) as CheckoutLead['status'],orderId:String(row.order_id),value:leadValue(items,String(row.zone),String(row.coupon_code)),createdAt:String(row.created_at),updatedAt:String(row.updated_at)};
}
const captureSchema=z.object({leadKey:z.string().uuid(),phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/,'Enter a valid Bangladesh mobile number'),customer:z.string().trim().max(100).default(''),address:z.string().trim().max(500).default(''),zone:z.string().trim().max(30).default(''),note:z.string().trim().max(500).default(''),couponCode:z.string().trim().max(40).default(''),items:z.array(z.object({id:z.string().trim().min(1).max(100),size:z.string().trim().min(1).max(20),quantity:z.number().int().min(1).max(10)})).min(1).max(50)});
export function captureLead(raw:unknown){
 const input=captureSchema.parse(raw);
 const settings=getRecoverySettings();
 if(!settings.enabled)return {captured:false};
 for(const item of input.items){const p=getProduct(item.id);if(!p||p.deleted||!p.active||!p.sizes.includes(item.size))throw new Error('A selected product or size is no longer available.');}
 const phone=input.phone.replace(/^\+?88/,'');
 return transaction(()=>{
  table();
  cleanup();
  const active=db().prepare("SELECT COUNT(*) AS n FROM checkout_leads WHERE phone=? AND status IN ('started','abandoned','contacted') AND lead_key<>?").get(phone,input.leadKey);
  if(Number(active?.n||0)>=5)return {captured:false};
  const existing=db().prepare('SELECT id,status FROM checkout_leads WHERE lead_key=?').get(input.leadKey);
  if(existing&&['recovered','dismissed'].includes(String(existing.status)))return {captured:false};
  const id=existing?String(existing.id):randomUUID();
  db().prepare(`INSERT INTO checkout_leads(id,lead_key,phone,customer,address,zone,note,items,coupon_code) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(lead_key) DO UPDATE SET phone=excluded.phone,customer=excluded.customer,address=excluded.address,zone=excluded.zone,note=excluded.note,items=excluded.items,coupon_code=excluded.coupon_code,updated_at=datetime('now')`).run(id,input.leadKey,phone,input.customer,input.address,input.zone,input.note,JSON.stringify(input.items),input.couponCode.toUpperCase());
  return {captured:true,leadKey:input.leadKey};
 });
}
export function getLeadByToken(token:string){
 table();
 const row=db().prepare("SELECT * FROM checkout_leads WHERE lead_key=? AND status IN ('started','abandoned','contacted')").get(token) as unknown as Record<string,unknown>|undefined;
 if(!row)return undefined;
 const lead=hydrate(row);
 return {leadKey:lead.leadKey,phone:lead.phone,customer:lead.customer,address:lead.address,zone:lead.zone,note:lead.note,items:lead.items,couponCode:lead.couponCode};
}
export function listLeads(){
 table();cleanup();
 const rows=db().prepare("SELECT * FROM checkout_leads WHERE status<>'dismissed' ORDER BY CASE status WHEN 'abandoned' THEN 0 WHEN 'contacted' THEN 1 WHEN 'started' THEN 2 ELSE 3 END, updated_at DESC LIMIT 100").all() as unknown as Record<string,unknown>[];
 const recovered=db().prepare("SELECT COUNT(*) AS n,COALESCE(SUM(o.total),0) AS revenue FROM checkout_leads l JOIN orders o ON o.id=l.order_id WHERE l.status='recovered'").get();
 return {leads:rows.map(hydrate),stats:{recovered:Number(recovered?.n||0),recoveredRevenue:Number(recovered?.revenue||0)},settings:getRecoverySettings()};
}
export function updateLead(raw:unknown){
 const input=z.object({id:z.string().trim().min(1),action:z.enum(['contacted','dismissed'])}).parse(raw);
 return transaction(()=>{
  table();
  const row=db().prepare('SELECT * FROM checkout_leads WHERE id=?').get(input.id) as unknown as Record<string,unknown>|undefined;
  if(!row)throw new Error('Checkout lead not found.');
  if(input.action==='contacted')db().prepare("UPDATE checkout_leads SET status='contacted',contacted_at=datetime('now'),updated_at=datetime('now') WHERE id=?").run(input.id);
  else db().prepare("UPDATE checkout_leads SET status='dismissed',updated_at=datetime('now') WHERE id=?").run(input.id);
  audit('Checkout lead '+input.action,String(row.phone));
  return listLeads();
 });
}
export function markRecoveredForOrder(orderId:string,phone:string,leadKey?:string){
 table();
 const normalized=phone.replace(/^\+?88/,'');
 if(leadKey)db().prepare("UPDATE checkout_leads SET status='recovered',order_id=?,updated_at=datetime('now') WHERE lead_key=? AND status IN ('started','abandoned','contacted')").run(orderId,leadKey);
 db().prepare("UPDATE checkout_leads SET status='recovered',order_id=?,updated_at=datetime('now') WHERE phone=? AND status IN ('started','abandoned','contacted')").run(orderId,normalized);
}
function cleanup(){
 db().prepare("DELETE FROM checkout_leads WHERE status IN ('started','dismissed') AND updated_at<datetime('now','-7 days')").run();
 db().prepare("DELETE FROM checkout_leads WHERE status IN ('abandoned','contacted','recovered') AND updated_at<datetime('now','-90 days')").run();
}
export async function sweepAbandoned(){
 const settings=getRecoverySettings();
 if(!settings.enabled)return {abandoned:0,recovered:0};
 table();cleanup();
 let recovered=0,abandoned=0;
 const started=db().prepare("SELECT * FROM checkout_leads WHERE status='started' AND updated_at<=datetime('now','-'||?||' minutes')").all(settings.delayMinutes) as unknown as Record<string,unknown>[];
 for(const row of started){
  const order=db().prepare("SELECT id FROM orders WHERE phone=? AND created_at>=datetime(?,'-5 minutes') ORDER BY created_at DESC LIMIT 1").get(String(row.phone),String(row.created_at));
  if(order){db().prepare("UPDATE checkout_leads SET status='recovered',order_id=?,updated_at=datetime('now') WHERE id=?").run(String(order.id),String(row.id));recovered++;continue;}
  db().prepare("UPDATE checkout_leads SET status='abandoned',updated_at=datetime('now') WHERE id=?").run(String(row.id));
  abandoned++;
  if(settings.telegramAlert){
   try{await sendAbandonedAlert(hydrate({...row,status:'abandoned'}));db().prepare("UPDATE checkout_leads SET alerted_at=datetime('now') WHERE id=?").run(String(row.id));}catch{}
  }
 }
 return {abandoned,recovered};
}
let sweepStarted=false;
export function startRecoverySweep(){
 if(sweepStarted)return;
 sweepStarted=true;
 const run=()=>{sweepAbandoned().catch(()=>{});};
 setTimeout(run,30000).unref?.();
 setInterval(run,5*60*1000).unref?.();
}
