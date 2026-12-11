import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit,changeStock} from './db.ts';
import {getProduct} from './products.ts';
import {effectivePrice} from './catalog.ts';
import {calculatePromos,recordCouponUse,type PromoBreakdown} from './promotions.ts';
import {markRecoveredForOrder} from './checkouts.ts';
import {autoCheckOrder} from './fraud-check.ts';
import {firePurchaseForOrder} from './marketing.ts';
import {fireOrderSms} from './sms.ts';
import {orderTimeline,type TimelineEvent} from './order-timeline.ts';
export type OrderPromo={bundle:number;couponCode:string;coupon:number;freeDelivery:boolean};
export type OrderUtm={source:string;medium:string;campaign:string;content:string;term:string;fbclid:string;fbp:string;fbc:string;ip:string;userAgent:string;landingPage:string};
import {deliveryFor} from './store-settings.ts';
export type OrderItem={id:string;size:string;quantity:number;name:string;price:number;color:string;cost?:number;sku?:string};
export type Order={id:string;request_key:string;customer:string;phone:string;address:string;zone:string;zone_label:string;note:string;items:OrderItem[];subtotal:number;delivery:number;discount:number;advance:number;total:number;status:string;created_at:string;version:number;source:string;courier?:Courier;promo?:OrderPromo;utm?:OrderUtm;sms?:import('./sms.ts').SmsRecord[];timeline?:TimelineEvent[];returns?:import('./returns.ts').ReturnRecord[];exchanges?:import('./returns.ts').ExchangeRecord[]};
export type Courier={order_id:string;state:string;consignment_id:string|null;tracking_code:string|null;delivery_status:string|null;message:string;updated_at:string};
export const orderSchema=z.object({
 requestKey:z.string().uuid(),customer:z.string().trim().min(2).max(100),phone:z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/,'Enter a valid Bangladesh mobile number'),address:z.string().trim().min(10).max(500),zone:z.string().min(1).max(30),note:z.string().trim().max(500).default(''),items:z.array(z.object({id:z.string(),size:z.string(),quantity:z.number().int().min(1).max(100)})).min(1).max(50)
});
const adminSchema=orderSchema.extend({version:z.number().int().optional(),discount:z.number().int().min(0).max(10000000).default(0),advance:z.number().int().min(0).max(10000000).default(0),delivery:z.number().int().min(0).max(10000).optional(),couponCode:z.string().trim().max(40).optional(),skipPromos:z.boolean().optional(),leadKey:z.string().uuid().optional(),utm:z.object({source:z.string().trim().max(80).default(''),medium:z.string().trim().max(80).default(''),campaign:z.string().trim().max(120).default(''),content:z.string().trim().max(120).default(''),term:z.string().trim().max(120).default(''),fbclid:z.string().trim().max(300).default(''),fbp:z.string().trim().max(200).default(''),fbc:z.string().trim().max(300).default(''),landingPage:z.string().trim().max(300).default('')}).optional()});
export function getOrder(id:string):Order|undefined{const row=db().prepare('SELECT * FROM orders WHERE id=?').get(id);if(!row)return;const courier=db().prepare('SELECT * FROM courier WHERE order_id=?').get(id);const items=(JSON.parse(String(row.items)) as OrderItem[]).map(item=>({...item,cost:item.cost??0}));let promo:OrderPromo={bundle:0,couponCode:'',coupon:0,freeDelivery:false};try{if(row.promo)promo={...promo,...JSON.parse(String(row.promo))};}catch{}let utm:OrderUtm={source:'',medium:'',campaign:'',content:'',term:'',fbclid:'',fbp:'',fbc:'',ip:'',userAgent:'',landingPage:''};try{if(row.utm)utm={...utm,...JSON.parse(String(row.utm))};}catch{}return {...row,items,promo,utm,sms:attachedSms(id),timeline:orderTimeline(id),courier:courier?{...courier}:undefined,returns:attachedReturns(id),exchanges:attachedExchanges(id)} as unknown as Order;}
function attachedSms(id:string){db().exec("CREATE TABLE IF NOT EXISTS sms_log(id TEXT PRIMARY KEY,order_id TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL,event TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL,response TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')))");return db().prepare('SELECT * FROM sms_log WHERE order_id=? ORDER BY created_at DESC LIMIT 20').all(id);}
function attachedReturns(id:string){db().exec("CREATE TABLE IF NOT EXISTS returns(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,items TEXT NOT NULL,reason TEXT NOT NULL,condition TEXT NOT NULL DEFAULT 'resellable',refund_goods INTEGER NOT NULL DEFAULT 0,refund_delivery INTEGER NOT NULL DEFAULT 0,refund_total INTEGER NOT NULL DEFAULT 0,refund_method TEXT NOT NULL DEFAULT '',refund_ref TEXT NOT NULL DEFAULT '',refund_status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT(datetime('now')))");return (db().prepare('SELECT * FROM returns WHERE order_id=? ORDER BY created_at DESC').all(id) as unknown as Record<string,unknown>[]).map(r=>({...r,items:JSON.parse(String(r.items))}));}
function attachedExchanges(id:string){db().exec("CREATE TABLE IF NOT EXISTS exchanges(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,replacement_order_id TEXT NOT NULL DEFAULT '',item_id TEXT NOT NULL,from_size TEXT NOT NULL,to_size TEXT NOT NULL,quantity INTEGER NOT NULL,fee INTEGER NOT NULL DEFAULT 0,reason TEXT NOT NULL DEFAULT 'Wrong size',status TEXT NOT NULL DEFAULT 'requested',old_condition TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT(datetime('now')))");return db().prepare('SELECT * FROM exchanges WHERE order_id=? ORDER BY created_at DESC').all(id);}
export type OrderFilters={from?:string;to?:string;courier?:string};
function orderClause(q:string,status:string,filters:OrderFilters){
 const params:(string|number)[]=[];const where:string[]=[];
 if(q){where.push('(id LIKE ? OR customer LIKE ? OR phone LIKE ?)');params.push(...Array(3).fill('%'+q.slice(0,100)+'%'));}
 if(status!=='All'){where.push('status=?');params.push(status);}
 if(filters.from){where.push('created_at>=?');params.push(filters.from+' 00:00:00');}
 if(filters.to){where.push('created_at<=?');params.push(filters.to+' 23:59:59');}
 if(filters.courier==='booked')where.push("id IN (SELECT order_id FROM courier WHERE state='booked')");
 if(filters.courier==='not-booked')where.push("id NOT IN (SELECT order_id FROM courier WHERE state='booked')");
 if(filters.courier==='on-the-way')where.push("id IN (SELECT order_id FROM courier WHERE state='booked' AND delivery_status NOT IN ('delivered','cancelled','partial_delivered'))");
 if(filters.courier==='delivered')where.push("id IN (SELECT order_id FROM courier WHERE delivery_status='delivered')");
 if(filters.courier==='returned')where.push("id IN (SELECT order_id FROM courier WHERE delivery_status IN ('cancelled','partial_delivered'))");
 return {clause:where.length?' WHERE '+where.join(' AND '):'',params};
}
export function listOrders(page=1,q='',status='All',filters:OrderFilters={}){
 const {clause,params}=orderClause(q,status,filters);
 const total=Number(db().prepare('SELECT COUNT(*) AS n FROM orders'+clause).get(...params)!.n);
 const ids=db().prepare('SELECT id FROM orders'+clause+' ORDER BY rowid DESC LIMIT 20 OFFSET ?').all(...params,(Math.max(1,page)-1)*20);
 return {orders:ids.map(r=>getOrder(String(r.id))!),total,page};
}
const csvCell=(value:unknown)=>{const text=String(value??'');return /[",\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
export function exportOrders(q='',status='All',filters:OrderFilters={}){
 const {clause,params}=orderClause(q,status,filters);
 const ids=db().prepare('SELECT id FROM orders'+clause+' ORDER BY rowid DESC LIMIT 1000').all(...params);
 const header=['Order','Date (UTC)','Customer','Phone','Address','Zone','Items','Subtotal','Discount','Delivery','Advance','Total','COD due','Status','Consignment','Courier status'];
 const lines=[header.join(',')];
 for(const row of ids){const o=getOrder(String(row.id))!;lines.push([o.id,o.created_at,o.customer,o.phone,o.address,o.zone_label||o.zone,o.items.map(i=>i.name+' ('+i.size+') x'+i.quantity).join('; '),o.subtotal,o.discount,o.delivery,o.advance,o.total,o.total-o.advance,o.status,o.courier?.consignment_id||'',o.courier?.delivery_status||''].map(csvCell).join(','));}
 return lines.join('\n');
}
function reserve(items:z.infer<typeof orderSchema>['items'],reason:string,old:OrderItem[]=[],admin=false){
 const merged=new Map<string,{id:string;size:string;quantity:number}>();
 for(const item of items){const key=item.id+':'+item.size;merged.set(key,{...item,quantity:item.quantity+(merged.get(key)?.quantity||0)});}
 return [...merged.values()].map(item=>{
  const product=getProduct(item.id),previous=old.find(i=>i.id===item.id&&i.size===item.size);
  if(item.quantity>(admin?100:10))throw new Error('Quantity exceeds the allowed limit.');
  if(!product||(!previous&&(product.deleted||!product.active||!product.sizes.includes(item.size))))throw new Error('A selected product or size is no longer available.');
  if(previous&&(product.deleted||!product.active||!product.sizes.includes(item.size))&&item.quantity>previous.quantity)throw new Error('Cannot increase a retired product. Choose an available product.');
  changeStock(item.id,item.size,-item.quantity,reason);
  return {...item,name:previous?.name||product.name,price:previous?.price??effectivePrice(product),color:previous?.color||product.color,cost:previous?.cost??product.costPrice??0,sku:previous?.sku||product.sku||''};
 });
}
export function createOrder(raw:unknown,admin=false,context:{ip?:string;userAgent?:string;eventSourceUrl?:string}={}){
 const input=adminSchema.parse(raw);
 const result=transaction(()=>{
  const previous=db().prepare('SELECT id,total FROM orders WHERE request_key=?').get(input.requestKey);
  if(previous)return {id:String(previous.id),total:Number(previous.total)};
  const id='EV-'+randomBytes(5).toString('hex').toUpperCase();
  const items=reserve(input.items,'Order '+id,[],admin),zone=deliveryFor(input.zone);
  const subtotal=items.reduce((s,i)=>s+i.price*i.quantity,0);
  const promo:PromoBreakdown=admin&&input.skipPromos?{subtotal,bundleDiscount:0,couponCode:'',couponDiscount:0,delivery:zone.fee,freeDelivery:false,total:subtotal+zone.fee}:calculatePromos(items,zone.fee,{couponCode:input.couponCode,phone:input.phone});
  const delivery=admin&&input.delivery!==undefined?input.delivery:promo.delivery,discount=promo.bundleDiscount+promo.couponDiscount+(admin?input.discount:0),advance=admin?input.advance:0,total=subtotal+delivery-discount;
  if(total<0||advance>total)throw new Error('Discount or advance exceeds the order total.');
  const expected=(raw as {expectedTotal?:number}).expectedTotal;
  if(!admin&&expected!==undefined&&expected!==total)throw new Error('A price or delivery charge has changed. Refresh checkout to review the new total.');
  const promoRecord:OrderPromo={bundle:promo.bundleDiscount,couponCode:promo.couponCode,coupon:promo.couponDiscount,freeDelivery:promo.freeDelivery};
  const utmRecord:OrderUtm={source:input.utm?.source||'',medium:input.utm?.medium||'',campaign:input.utm?.campaign||'',content:input.utm?.content||'',term:input.utm?.term||'',fbclid:input.utm?.fbclid||'',fbp:input.utm?.fbp||'',fbc:input.utm?.fbc||(input.utm?.fbclid?'fb.1.'+Date.now()+'.'+input.utm.fbclid:''),ip:context.ip||'',userAgent:context.userAgent||'',landingPage:input.utm?.landingPage||''};
  db().prepare('INSERT INTO orders (id,request_key,customer,phone,address,zone,zone_label,note,items,subtotal,delivery,discount,advance,total,source,promo,utm) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,input.requestKey,input.customer,input.phone.replace(/^\+?88/,''),input.address,input.zone,zone.name,input.note,JSON.stringify(items),subtotal,delivery,discount,advance,total,admin?'Admin':'Website',JSON.stringify(promoRecord),JSON.stringify(utmRecord));
  if(promo.couponCode)recordCouponUse(promo.couponCode,id,input.phone,promo.couponDiscount);
  try{markRecoveredForOrder(id,input.phone,input.leadKey);}catch{}
  audit('Order created',id,admin?'Manual order':'Website order');return {id,total};
 });
 if(!admin){const placed=getOrder(result.id);if(placed){void firePurchaseForOrder(placed,{ip:context.ip,userAgent:context.userAgent,fbp:placed.utm?.fbp,fbc:placed.utm?.fbc,eventSourceUrl:context.eventSourceUrl});fireOrderSms(placed,'placed');void autoCheckOrder({id:placed.id,phone:placed.phone,customer:placed.customer,total:placed.total});}}
 return result;
}
export function editOrder(id:string,raw:unknown){const input=adminSchema.parse(raw);return transaction(()=>{
 const old=getOrder(id);if(!old)throw new Error('Order not found.');
 if(old.version!==input.version)throw new Error('This order changed in another tab. Refresh before saving.');
 if(!['Pending','Confirmed'].includes(old.status)||old.courier&&old.courier.state!=='failed')throw new Error('This order is locked after courier submission or dispatch. Resolve the parcel with Steadfast before changing delivery details.');
 for(const i of old.items)changeStock(i.id,i.size,i.quantity,'Edit reversal '+id);
 const items=reserve(input.items,'Order edited '+id,old.items,true),zone=input.zone===old.zone?{name:old.zone_label||old.zone,fee:old.delivery}:deliveryFor(input.zone);
 const subtotal=items.reduce((s,i)=>s+i.price*i.quantity,0);
 let promo:PromoBreakdown={subtotal,bundleDiscount:0,couponCode:'',couponDiscount:0,delivery:zone.fee,freeDelivery:false,total:subtotal+zone.fee};
 try{promo=calculatePromos(items,zone.fee,{couponCode:old.promo?.couponCode||undefined,phone:input.phone,excludeOrderId:id});}catch{promo=calculatePromos(items,zone.fee,{phone:input.phone,excludeOrderId:id});}
 const delivery=input.delivery??promo.delivery,discount=promo.bundleDiscount+promo.couponDiscount+input.discount,total=subtotal+delivery-discount;
 if(total<0||input.advance>total)throw new Error('Discount or advance exceeds the order total.');
 const promoRecord:OrderPromo={bundle:promo.bundleDiscount,couponCode:promo.couponCode,coupon:promo.couponDiscount,freeDelivery:promo.freeDelivery};
 db().prepare('UPDATE orders SET customer=?,phone=?,address=?,zone=?,zone_label=?,note=?,items=?,subtotal=?,delivery=?,discount=?,advance=?,total=?,promo=?,version=version+1 WHERE id=?').run(input.customer,input.phone.replace(/^\+?88/,''),input.address,input.zone,zone.name,input.note,JSON.stringify(items),subtotal,delivery,discount,input.advance,total,JSON.stringify(promoRecord),id);
 audit('Order edited',id,'Customer, items or delivery updated');return getOrder(id)!;
});}
export function setOrderStatus(id:string,status:string,version?:number,receivedReturn=false){const result=transaction(()=>{
 const order=getOrder(id);if(!order)throw new Error('Order not found.');
 if(version!==undefined&&order.version!==version)throw new Error('Order changed. Refresh before updating.');
 if(status===order.status)return;
 const transitions:Record<string,string[]>={Pending:['Confirmed','Cancelled'],Confirmed:['Shipped','Cancelled'],Shipped:['Delivered','Cancelled'],Delivered:[],Cancelled:[]};
 if(!transitions[order.status]?.includes(status))throw new Error('This status change is not allowed.');
 if(status==='Cancelled'&&order.courier&&order.courier.state!=='failed'&&!(receivedReturn&&order.courier.delivery_status==='cancelled'))throw new Error('For a booked parcel, sync courier status and confirm the returned goods are received before cancelling and restocking.');
 if(status==='Cancelled'&&order.status==='Shipped'&&!receivedReturn)throw new Error('Confirm that returned goods have been received before restocking.');
 if(status==='Cancelled')for(const item of order.items)changeStock(item.id,item.size,item.quantity,'Order cancelled '+id);
 db().prepare('UPDATE orders SET status=?,version=version+1 WHERE id=?').run(status,id);audit('Order status',id,order.status+' → '+status);
 if(status==='Delivered'){const delivered=getOrder(id);if(delivered)void firePurchaseForOrder(delivered,{ip:delivered.utm?.ip,userAgent:delivered.utm?.userAgent,fbp:delivered.utm?.fbp,fbc:delivered.utm?.fbc},'delivered');}
});
 const smsEvent=status==='Confirmed'?'confirmed':status==='Shipped'?'shipped':status==='Delivered'?'delivered':status==='Cancelled'?'cancelled':undefined;
 if(smsEvent){const updated=getOrder(id);if(updated)fireOrderSms(updated,smsEvent);}
 return result;
}
