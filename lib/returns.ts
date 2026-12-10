import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit,changeStock} from './db.ts';
import {getOrder,setOrderStatus,createOrder,type Order} from './orders.ts';
import {getProduct} from './products.ts';
import {fireOrderSms} from './sms.ts';
import {deliveryFor} from './store-settings.ts';
export const RETURN_REASONS=['Wrong size','Colour or fabric mismatch','Damaged or defective','Customer refused at door','Changed mind','Seller mistake','Other'] as const;
export type ReturnItem={id:string;size:string;quantity:number;price:number};
export type ReturnRecord={id:string;order_id:string;items:ReturnItem[];reason:string;condition:string;refund_goods:number;refund_delivery:number;refund_total:number;refund_method:string;refund_ref:string;refund_status:string;created_at:string};
export type ExchangeRecord={id:string;order_id:string;replacement_order_id:string;item_id:string;from_size:string;to_size:string;quantity:number;fee:number;reason:string;status:string;old_condition:string;created_at:string};
let ready=false;
function tables(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS returns(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,items TEXT NOT NULL,reason TEXT NOT NULL,condition TEXT NOT NULL DEFAULT 'resellable',refund_goods INTEGER NOT NULL DEFAULT 0,refund_delivery INTEGER NOT NULL DEFAULT 0,refund_total INTEGER NOT NULL DEFAULT 0,refund_method TEXT NOT NULL DEFAULT '',refund_ref TEXT NOT NULL DEFAULT '',refund_status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT(datetime('now')));
 CREATE TABLE IF NOT EXISTS exchanges(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,replacement_order_id TEXT NOT NULL DEFAULT '',item_id TEXT NOT NULL,from_size TEXT NOT NULL,to_size TEXT NOT NULL,quantity INTEGER NOT NULL,fee INTEGER NOT NULL DEFAULT 0,reason TEXT NOT NULL DEFAULT 'Wrong size',status TEXT NOT NULL DEFAULT 'requested',old_condition TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')));`);
 ready=true;
}
function hydrateReturn(row:Record<string,unknown>):ReturnRecord{return {...row,items:JSON.parse(String(row.items))} as unknown as ReturnRecord;}
export function orderReturns(orderId:string):ReturnRecord[]{tables();return (db().prepare('SELECT * FROM returns WHERE order_id=? ORDER BY created_at DESC').all(orderId) as unknown as Record<string,unknown>[]).map(hydrateReturn);}
export function orderExchanges(orderId:string):ExchangeRecord[]{tables();return db().prepare('SELECT * FROM exchanges WHERE order_id=? ORDER BY created_at DESC').all(orderId) as unknown as ExchangeRecord[];}
export function remainingQuantities(order:Order){
 const remaining=new Map<string,number>();
 for(const item of order.items)remaining.set(item.id+':'+item.size,(remaining.get(item.id+':'+item.size)||0)+item.quantity);
 for(const ret of orderReturns(order.id))for(const item of ret.items)remaining.set(item.id+':'+item.size,(remaining.get(item.id+':'+item.size)||0)-item.quantity);
 for(const ex of orderExchanges(order.id))if(ex.status!=='cancelled')remaining.set(ex.item_id+':'+ex.from_size,(remaining.get(ex.item_id+':'+ex.from_size)||0)-ex.quantity);
 return remaining;
}
const returnInput=z.object({orderId:z.string().trim().min(1).max(100),items:z.array(z.object({id:z.string().trim().min(1).max(100),size:z.string().trim().min(1).max(20),quantity:z.number().int().min(1).max(100)})).min(1).max(50),reason:z.enum(RETURN_REASONS),condition:z.enum(['resellable','damaged']).default('resellable'),refundDelivery:z.boolean().default(false),refundMethod:z.string().trim().max(30).default('')});
export function createReturn(raw:unknown){
 const input=returnInput.parse(raw);
 return transaction(()=>{
  tables();
  const order=getOrder(input.orderId);
  if(!order)throw new Error('Order not found.');
  if(order.status!=='Delivered')throw new Error('Returns can be processed for delivered orders only.');
  const remaining=remainingQuantities(order);
  const items:ReturnItem[]=[];
  for(const item of input.items){
   const line=order.items.find(i=>i.id===item.id&&i.size===item.size);
   if(!line)throw new Error('That item is not part of this order.');
   if(item.quantity>(remaining.get(item.id+':'+item.size)||0))throw new Error('Return quantity exceeds what the customer still has for '+line.name+' ('+item.size+').');
   items.push({id:item.id,size:item.size,quantity:item.quantity,price:line.price});
  }
  const refundGoods=items.reduce((s,i)=>s+i.price*i.quantity,0);
  const deliveryAlreadyRefunded=orderReturns(order.id).some(r=>r.refund_delivery>0);
  const refundDelivery=input.refundDelivery&&!deliveryAlreadyRefunded?order.delivery:0;
  const refundTotal=refundGoods+refundDelivery;
  const id='RT-'+randomUUID().slice(0,8).toUpperCase();
  db().prepare('INSERT INTO returns(id,order_id,items,reason,condition,refund_goods,refund_delivery,refund_total,refund_method,refund_status) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,order.id,JSON.stringify(items),input.reason,input.condition,refundGoods,refundDelivery,refundTotal,input.refundMethod,refundTotal>0?'pending':'none');
  if(input.condition==='resellable')for(const item of items)changeStock(item.id,item.size,item.quantity,'Return received ('+input.reason+') '+id);
  const after=remainingQuantities(order);
  if([...after.values()].every(q=>q<=0))db().prepare("UPDATE orders SET status='Returned',version=version+1 WHERE id=?").run(order.id);
  audit('Return processed',order.id,id+' · '+input.reason+' · refund '+refundTotal);
  return getOrder(order.id)!;
 });
}
export function markRefundPaid(raw:unknown){
 const input=z.object({returnId:z.string().trim().min(1).max(100),method:z.string().trim().min(1).max(30),ref:z.string().trim().max(100).default('')}).parse(raw);
 const result=transaction(()=>{
  tables();
  const row=db().prepare('SELECT * FROM returns WHERE id=?').get(input.returnId) as unknown as ReturnRecord|undefined;
  if(!row)throw new Error('Return not found.');
  if(row.refund_status!=='pending')throw new Error('This refund is not pending.');
  db().prepare("UPDATE returns SET refund_status='paid',refund_method=?,refund_ref=? WHERE id=?").run(input.method,input.ref,input.returnId);
  audit('Refund paid',row.order_id,input.returnId+' · '+input.method+(input.ref?' · '+input.ref:''));
  return getOrder(row.order_id)!;
 });
 fireOrderSms(result,'refund',{refund:result.returns?.find(r=>r.id===input.returnId)?.refund_total||0,method:input.method});
 return result;
}
const exchangeInput=z.object({orderId:z.string().trim().min(1).max(100),itemId:z.string().trim().min(1).max(100),fromSize:z.string().trim().min(1).max(20),toSize:z.string().trim().min(1).max(20),quantity:z.number().int().min(1).max(100),fee:z.number().int().min(0).max(100000),reason:z.enum(RETURN_REASONS).default('Wrong size')});
export function createExchange(raw:unknown){
 const input=exchangeInput.parse(raw);
 tables();
 const order=getOrder(input.orderId);
 if(!order)throw new Error('Order not found.');
 if(order.status!=='Delivered')throw new Error('Size exchanges are for delivered orders.');
 const line=order.items.find(i=>i.id===input.itemId&&i.size===input.fromSize);
 if(!line)throw new Error('That item is not part of this order.');
 if(input.toSize===input.fromSize)throw new Error('Choose a different size for the exchange.');
 const product=getProduct(input.itemId);
 if(!product||!product.sizes.includes(input.toSize))throw new Error('The replacement size is not available for this product.');
 if(input.quantity>(remainingQuantities(order).get(input.itemId+':'+input.fromSize)||0))throw new Error('Exchange quantity exceeds what the customer still has.');
 const goodsValue=line.price*input.quantity,zoneFee=deliveryFor(order.zone).fee;
 if(input.fee>goodsValue+zoneFee)throw new Error('Exchange fee cannot exceed the item value plus delivery.');
 const replacement=createOrder({requestKey:randomUUID(),customer:order.customer,phone:order.phone,address:order.address,zone:order.zone,note:'Size exchange for '+order.id+': collect '+input.quantity+'× old size '+input.fromSize+' at the doorstep.',items:[{id:input.itemId,size:input.toSize,quantity:input.quantity}],discount:goodsValue+zoneFee-input.fee,advance:0,skipPromos:true},true);
 try{
  setOrderStatus(replacement.id,'Confirmed');
  return transaction(()=>{
   const id='EX-'+randomUUID().slice(0,8).toUpperCase();
   db().prepare('INSERT INTO exchanges(id,order_id,replacement_order_id,item_id,from_size,to_size,quantity,fee,reason) VALUES (?,?,?,?,?,?,?,?,?)').run(id,order.id,replacement.id,input.itemId,input.fromSize,input.toSize,input.quantity,input.fee,input.reason);
   audit('Size exchange created',order.id,id+' · '+input.fromSize+' → '+input.toSize+' · replacement '+replacement.id);
   return getOrder(order.id)!;
  });
 }catch(error){
  try{setOrderStatus(replacement.id,'Cancelled');}catch{}
  throw error;
 }
}
export function updateExchange(raw:unknown){
 const input=z.object({exchangeId:z.string().trim().min(1).max(100),action:z.enum(['old-received','complete','cancel']),condition:z.enum(['resellable','damaged']).default('resellable')}).parse(raw);
 return transaction(()=>{
  tables();
  const ex=db().prepare('SELECT * FROM exchanges WHERE id=?').get(input.exchangeId) as unknown as ExchangeRecord|undefined;
  if(!ex)throw new Error('Exchange not found.');
  if(input.action==='old-received'){
   if(ex.status!=='requested')throw new Error('The old item was already handled for this exchange.');
   if(input.condition==='resellable')changeStock(ex.item_id,ex.from_size,ex.quantity,'Exchange old size received '+ex.id);
   db().prepare("UPDATE exchanges SET status='old_received',old_condition=? WHERE id=?").run(input.condition,ex.id);
   audit('Exchange old item received',ex.order_id,ex.id+' · '+input.condition);
  }
  if(input.action==='complete'){
   if(ex.status!=='old_received')throw new Error('Mark the old item received before completing the exchange.');
   db().prepare("UPDATE exchanges SET status='completed' WHERE id=?").run(ex.id);
   audit('Exchange completed',ex.order_id,ex.id);
  }
  if(input.action==='cancel'){
   if(ex.status!=='requested')throw new Error('Only a requested exchange can be cancelled.');
   const replacement=getOrder(ex.replacement_order_id);
   if(replacement&&['Shipped','Delivered'].includes(replacement.status))throw new Error('The replacement parcel is already on its way; it cannot be cancelled here.');
   if(replacement&&replacement.status!=='Cancelled')setOrderStatus(replacement.id,'Cancelled');
   db().prepare("UPDATE exchanges SET status='cancelled' WHERE id=?").run(ex.id);
   audit('Exchange cancelled',ex.order_id,ex.id);
  }
  return getOrder(ex.order_id)!;
 });
}
export function returnsInWindow(fromStamp:string|null){
 tables();
 const rows=(fromStamp?db().prepare('SELECT * FROM returns WHERE created_at>=?').all(fromStamp):db().prepare('SELECT * FROM returns').all()) as unknown as Record<string,unknown>[];
 return rows.map(hydrateReturn);
}
