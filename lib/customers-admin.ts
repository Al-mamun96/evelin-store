import {z} from 'zod';
import {db,audit} from './db.ts';
import {getOrder} from './orders.ts';
export type CustomerSummary={phone:string;name:string;orders:number;delivered:number;returned:number;cancelled:number;spent:number;codDue:number;firstOrder:string;lastOrder:string;risk:'high'|'watch'|'ok';registered:boolean;email:string;note:string};
export type CustomerDetail=CustomerSummary&{history:{id:string;status:string;total:number;created_at:string;courierStatus:string|null}[]};
function notesTable(){db().exec("CREATE TABLE IF NOT EXISTS customer_notes(phone TEXT PRIMARY KEY,note TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT(datetime('now')))");db().exec("CREATE TABLE IF NOT EXISTS returns(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,items TEXT NOT NULL,reason TEXT NOT NULL,condition TEXT NOT NULL DEFAULT 'resellable',refund_goods INTEGER NOT NULL DEFAULT 0,refund_delivery INTEGER NOT NULL DEFAULT 0,refund_total INTEGER NOT NULL DEFAULT 0,refund_method TEXT NOT NULL DEFAULT '',refund_ref TEXT NOT NULL DEFAULT '',refund_status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT(datetime('now')))");}
function registeredByPhone(){
 const map=new Map<string,{name:string;email:string}>();
 const exists=db().prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='customers'").get();
 if(!exists)return map;
 for(const row of db().prepare("SELECT name,email,phone FROM customers WHERE phone<>''").all() as unknown as {name:string;email:string;phone:string}[])map.set(row.phone,{name:row.name,email:row.email});
 return map;
}
function summaries():CustomerSummary[]{
 notesTable();
 const registered=registeredByPhone();
 const notes=new Map<string,string>();
 for(const row of db().prepare('SELECT phone,note FROM customer_notes').all() as unknown as {phone:string;note:string}[])notes.set(row.phone,row.note);
 const rows=db().prepare(`SELECT o.phone,o.customer,o.status,o.total,o.advance,o.created_at,c.state AS courier_state,c.delivery_status,EXISTS(SELECT 1 FROM returns r WHERE r.order_id=o.id) AS has_return FROM orders o LEFT JOIN courier c ON c.order_id=o.id ORDER BY o.created_at ASC`).all() as unknown as {phone:string;customer:string;status:string;total:number;advance:number;created_at:string;courier_state:string|null;delivery_status:string|null;has_return:number}[];
 const byPhone=new Map<string,CustomerSummary>();
 for(const row of rows){
  const entry=byPhone.get(row.phone)||{phone:row.phone,name:row.customer,orders:0,delivered:0,returned:0,cancelled:0,spent:0,codDue:0,firstOrder:row.created_at,lastOrder:row.created_at,risk:'ok' as const,registered:registered.has(row.phone),email:registered.get(row.phone)?.email||'',note:notes.get(row.phone)||''};
  entry.name=row.customer;entry.orders++;entry.lastOrder=row.created_at;
  if(row.status==='Delivered'||row.status==='Returned'){entry.delivered++;entry.spent+=row.total;}
  if(row.status==='Cancelled')entry.cancelled++;
  if(row.has_return||row.status==='Returned'||row.delivery_status==='cancelled'||row.delivery_status==='partial_delivered'||(row.courier_state==='booked'&&row.status==='Cancelled'))entry.returned++;
  if(row.courier_state==='booked'&&!['Delivered','Cancelled'].includes(row.status))entry.codDue+=row.total-row.advance;
  byPhone.set(row.phone,entry);
 }
 for(const entry of byPhone.values())entry.risk=entry.returned>=2||(entry.orders>=3&&entry.returned/entry.orders>=0.5)?'high':entry.returned===1?'watch':'ok';
 return [...byPhone.values()].sort((a,b)=>b.lastOrder.localeCompare(a.lastOrder));
}
export function listCustomers(query=''){
 const q=query.trim().toLowerCase().slice(0,100);
 const all=summaries();
 return {customers:q?all.filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(q)):all,total:all.length};
}
export function customerDetail(phone:string):CustomerDetail{
 const summary=summaries().find(c=>c.phone===phone);
 if(!summary)throw new Error('Customer not found.');
 const ids=db().prepare('SELECT id FROM orders WHERE phone=? ORDER BY created_at DESC LIMIT 50').all(phone) as unknown as {id:string}[];
 return {...summary,history:ids.map(r=>{const order=getOrder(String(r.id))!;return {id:order.id,status:order.status,total:order.total,created_at:order.created_at,courierStatus:order.courier?.delivery_status||null};})};
}
export function saveCustomerNote(raw:unknown){
 const input=z.object({phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/),note:z.string().trim().max(1000)}).parse(raw);
 const phone=input.phone.replace(/^\+?88/,'');
 notesTable();
 db().prepare("INSERT INTO customer_notes(phone,note) VALUES (?,?) ON CONFLICT(phone) DO UPDATE SET note=excluded.note,updated_at=datetime('now')").run(phone,input.note);
 audit('Customer note updated',phone);
 return customerDetail(phone);
}
