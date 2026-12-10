import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
export type ReviewRecord={id:string;product_id:string;order_id:string;phone:string;name:string;rating:number;body:string;status:string;verified:number;helpful:number;created_at:string};
export type ReviewSummary={average:number;count:number;distribution:number[]};
export type ReviewSettings={mode:'manual'|'verified-auto'|'auto'};
let ready=false;
function table(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,product_id TEXT NOT NULL,order_id TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL,name TEXT NOT NULL,rating INTEGER NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',verified INTEGER NOT NULL DEFAULT 0,helpful INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT(datetime('now')),updated_at TEXT NOT NULL DEFAULT(datetime('now')),UNIQUE(product_id,phone));`);
 ready=true;
}
export function getReviewSettings():ReviewSettings{
 const row=db().prepare("SELECT value FROM settings WHERE key='reviews'").get();
 if(!row)return {mode:'verified-auto'};
 try{const parsed=JSON.parse(String(row.value));return {mode:['manual','verified-auto','auto'].includes(parsed.mode)?parsed.mode:'verified-auto'};}catch{return {mode:'verified-auto'};}
}
export function saveReviewSettings(raw:unknown){
 const input=z.object({mode:z.enum(['manual','verified-auto','auto'])}).parse(raw);
 return transaction(()=>{
  db().prepare("INSERT INTO settings(key,value) VALUES ('reviews',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(input));
  audit('Review settings updated',input.mode);
  return getReviewSettings();
 });
}
function verifiedOrderId(productId:string,phone:string){
 const rows=db().prepare("SELECT id,items FROM orders WHERE phone=? AND status IN ('Delivered','Returned')").all(phone) as unknown as {id:string;items:string}[];
 for(const row of rows){try{const items=JSON.parse(row.items) as {id:string}[];if(items.some(i=>i.id===productId))return row.id;}catch{}}
 return '';
}
export function submitReview(raw:unknown){
 table();
 const input=z.object({productId:z.string().trim().min(1).max(100),name:z.string().trim().min(2).max(80),phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/,'Enter a valid Bangladesh mobile number'),rating:z.number().int().min(1).max(5),body:z.string().trim().min(3).max(2000)}).parse(raw);
 const phone=input.phone.replace(/^\+?88/,'');
 return transaction(()=>{
  const product=db().prepare('SELECT id FROM products WHERE id=? AND deleted=0 AND active=1').get(input.productId);
  if(!product)throw new Error('Product not found.');
  const orderId=verifiedOrderId(input.productId,phone);
  const verified=orderId?1:0;
  const mode=getReviewSettings().mode;
  const status=mode==='auto'||(mode==='verified-auto'&&verified)?'approved':'pending';
  const existing=db().prepare('SELECT id FROM reviews WHERE product_id=? AND phone=?').get(input.productId,phone) as {id:string}|undefined;
  if(existing)db().prepare("UPDATE reviews SET name=?,rating=?,body=?,status=?,verified=?,order_id=?,updated_at=datetime('now') WHERE id=?").run(input.name,input.rating,input.body,status,verified,orderId,existing.id);
  else db().prepare('INSERT INTO reviews(id,product_id,order_id,phone,name,rating,body,status,verified) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(),input.productId,orderId,phone,input.name,input.rating,input.body,status,verified);
  return {status,verified:!!verified};
 });
}
export function listPublicReviews(productId:string,limit=20,offset=0):ReviewRecord[]{
 table();
 return db().prepare("SELECT * FROM reviews WHERE product_id=? AND status='approved' ORDER BY created_at DESC LIMIT ? OFFSET ?").all(productId,limit,offset) as unknown as ReviewRecord[];
}
export function productRating(productId:string):ReviewSummary{
 table();
 const rows=db().prepare("SELECT rating,COUNT(*) AS n FROM reviews WHERE product_id=? AND status='approved' GROUP BY rating").all(productId) as unknown as {rating:number;n:number}[];
 const distribution=[0,0,0,0,0];let count=0,total=0;
 for(const row of rows){distribution[5-row.rating]=Number(row.n);count+=Number(row.n);total+=row.rating*Number(row.n);}
 return {average:count?Math.round(total/count*10)/10:0,count,distribution};
}
export function ratingSummaries():Record<string,{average:number;count:number}>{
 table();
 const rows=db().prepare("SELECT product_id,AVG(rating) AS average,COUNT(*) AS count FROM reviews WHERE status='approved' GROUP BY product_id").all() as unknown as {product_id:string;average:number;count:number}[];
 return Object.fromEntries(rows.map(r=>[r.product_id,{average:Math.round(Number(r.average)*10)/10,count:Number(r.count)}]));
}
export function markHelpful(id:string){
 table();
 const result=db().prepare("UPDATE reviews SET helpful=helpful+1 WHERE id=? AND status='approved'").run(id);
 if(!result.changes)throw new Error('Review not found.');
 const row=db().prepare('SELECT helpful FROM reviews WHERE id=?').get(id) as {helpful:number};
 return {helpful:Number(row.helpful)};
}
export function listReviews(filter:{status?:string;productId?:string}={}){
 table();
 const where:string[]=[],params:(string|number)[]=[];
 if(filter.status){where.push('r.status=?');params.push(filter.status);}
 if(filter.productId){where.push('r.product_id=?');params.push(filter.productId);}
 const rows=db().prepare(`SELECT r.*,COALESCE(json_extract(p.data,'$.name'),r.product_id) AS product_name FROM reviews r LEFT JOIN products p ON p.id=r.product_id${where.length?' WHERE '+where.join(' AND '):''} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 200`).all(...params) as unknown as (ReviewRecord&{product_name:string})[];
 const stats=db().prepare("SELECT status,COUNT(*) AS n,AVG(rating) AS average FROM reviews GROUP BY status").all() as unknown as {status:string;n:number;average:number}[];
 const byStatus=Object.fromEntries(stats.map(s=>[s.status,Number(s.n)]));
 const approved=stats.find(s=>s.status==='approved');
 return {reviews:rows,stats:{pending:byStatus.pending||0,approved:byStatus.approved||0,rejected:byStatus.rejected||0,average:approved?Math.round(Number(approved.average)*10)/10:0},settings:getReviewSettings()};
}
export function moderateReview(raw:unknown){
 table();
 const input=z.object({id:z.string().trim().min(1),action:z.enum(['approved','rejected','delete'])}).parse(raw);
 return transaction(()=>{
  if(input.action==='delete'){
   const result=db().prepare('DELETE FROM reviews WHERE id=?').run(input.id);
   if(!result.changes)throw new Error('Review not found.');
   audit('Review deleted',input.id);
  }else{
   const result=db().prepare("UPDATE reviews SET status=?,updated_at=datetime('now') WHERE id=?").run(input.action,input.id);
   if(!result.changes)throw new Error('Review not found.');
   audit('Review '+input.action,input.id);
  }
  return listReviews();
 });
}
