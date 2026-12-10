import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {getProduct} from './products.ts';
import type {Product} from './catalog.ts';
import {effectivePrice,onSale} from './catalog.ts';
export type PromoConfig={bundle:{enabled:boolean;thresholdQty:number;amount:number;repeatable:boolean};freeDeliveryThreshold:number};
export type Coupon={id:string;code:string;type:'percent'|'fixed'|'free_delivery';value:number;maxDiscount:number;minSubtotal:number;usageLimit:number;perPhoneLimit:number;startsAt:string;endsAt:string;category:string;active:boolean;uses:number};
export type PromoBreakdown={subtotal:number;bundleDiscount:number;couponCode:string;couponDiscount:number;delivery:number;freeDelivery:boolean;total:number};
export type PromoLine={id:string;size:string;quantity:number;price:number};
const DEFAULT_CONFIG:PromoConfig={bundle:{enabled:false,thresholdQty:3,amount:300,repeatable:false},freeDeliveryThreshold:0};
let ready=false;
function tables(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS coupons(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,type TEXT NOT NULL,value INTEGER NOT NULL DEFAULT 0,max_discount INTEGER NOT NULL DEFAULT 0,min_subtotal INTEGER NOT NULL DEFAULT 0,usage_limit INTEGER NOT NULL DEFAULT 0,per_phone_limit INTEGER NOT NULL DEFAULT 0,starts_at TEXT NOT NULL DEFAULT '',ends_at TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT(datetime('now')));
 CREATE TABLE IF NOT EXISTS coupon_uses(id TEXT PRIMARY KEY,code TEXT NOT NULL,order_id TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',discount INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT(datetime('now')));`);
 ready=true;
}
export function getPromoConfig():PromoConfig{
 const row=db().prepare("SELECT value FROM settings WHERE key='promotions'").get();
 if(!row)return structuredClone(DEFAULT_CONFIG);
 try{const parsed=JSON.parse(String(row.value));return {bundle:{...DEFAULT_CONFIG.bundle,...parsed.bundle},freeDeliveryThreshold:Number(parsed.freeDeliveryThreshold)||0};}catch{return structuredClone(DEFAULT_CONFIG);}
}
const configSchema=z.object({bundle:z.object({enabled:z.boolean(),thresholdQty:z.number().int().min(2).max(100),amount:z.number().int().min(0).max(1000000),repeatable:z.boolean()}),freeDeliveryThreshold:z.number().int().min(0).max(10000000)});
export function savePromoConfig(raw:unknown){
 const config=configSchema.parse(raw);
 return transaction(()=>{db().prepare("INSERT INTO settings(key,value) VALUES ('promotions',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(config));audit('Promotions updated','automatic offers');return config;});
}
function hydrateCoupon(row:Record<string,unknown>):Coupon{
 const uses=Number(db().prepare("SELECT COUNT(*) AS n FROM coupon_uses u JOIN orders o ON o.id=u.order_id WHERE u.code=? AND o.status<>'Cancelled'").get(String(row.code))?.n||0);
 return {id:String(row.id),code:String(row.code),type:row.type as Coupon['type'],value:Number(row.value),maxDiscount:Number(row.max_discount),minSubtotal:Number(row.min_subtotal),usageLimit:Number(row.usage_limit),perPhoneLimit:Number(row.per_phone_limit),startsAt:String(row.starts_at),endsAt:String(row.ends_at),category:String(row.category),active:!!row.active,uses};
}
export function listCoupons():Coupon[]{tables();return (db().prepare('SELECT * FROM coupons ORDER BY created_at DESC').all() as unknown as Record<string,unknown>[]).map(hydrateCoupon);}
const couponSchema=z.object({id:z.string().trim().max(100).optional(),code:z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/,'Use 3–40 letters, numbers, dashes or underscores.'),type:z.enum(['percent','fixed','free_delivery']),value:z.number().int().min(0).max(1000000),maxDiscount:z.number().int().min(0).max(1000000).default(0),minSubtotal:z.number().int().min(0).max(10000000).default(0),usageLimit:z.number().int().min(0).max(1000000).default(0),perPhoneLimit:z.number().int().min(0).max(1000).default(0),startsAt:z.string().trim().max(30).default(''),endsAt:z.string().trim().max(30).default(''),category:z.string().trim().max(50).default(''),active:z.boolean().default(true)});
export function saveCoupon(raw:unknown){
 const input=couponSchema.parse(raw);
 if(input.type==='percent'&&(input.value<1||input.value>90))throw new Error('Percentage coupons must be between 1% and 90%.');
 if(input.type==='fixed'&&input.value<1)throw new Error('Fixed coupons need an amount above 0.');
 return transaction(()=>{
  tables();
  const clash=db().prepare('SELECT id FROM coupons WHERE code=? AND id<>?').get(input.code,input.id||'');
  if(clash)throw new Error('A coupon with this code already exists.');
  const id=input.id||randomUUID();
  db().prepare('INSERT INTO coupons(id,code,type,value,max_discount,min_subtotal,usage_limit,per_phone_limit,starts_at,ends_at,category,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET code=excluded.code,type=excluded.type,value=excluded.value,max_discount=excluded.max_discount,min_subtotal=excluded.min_subtotal,usage_limit=excluded.usage_limit,per_phone_limit=excluded.per_phone_limit,starts_at=excluded.starts_at,ends_at=excluded.ends_at,category=excluded.category,active=excluded.active').run(id,input.code,input.type,input.value,input.maxDiscount,input.minSubtotal,input.usageLimit,input.perPhoneLimit,input.startsAt,input.endsAt,input.category,Number(input.active));
  audit('Coupon saved',input.code);
  return listCoupons();
 });
}
export function deleteCoupon(id:string){
 return transaction(()=>{tables();const row=db().prepare('SELECT code FROM coupons WHERE id=?').get(id);if(!row)throw new Error('Coupon not found.');db().prepare('DELETE FROM coupons WHERE id=?').run(id);audit('Coupon deleted',String(row.code));return listCoupons();});
}
function couponUses(code:string,phone:string,excludeOrderId?:string){
 const base="SELECT COUNT(*) AS n FROM coupon_uses u JOIN orders o ON o.id=u.order_id WHERE u.code=? AND o.status<>'Cancelled'"+(excludeOrderId?' AND u.order_id<>?':'');
 const total=Number(db().prepare(base).get(...(excludeOrderId?[code,excludeOrderId]:[code]))?.n||0);
 const mine=phone?Number(db().prepare(base+' AND u.phone=?').get(...(excludeOrderId?[code,excludeOrderId,phone]:[code,phone]))?.n||0):0;
 return {total,mine};
}
export function calculatePromos(lines:PromoLine[],zoneFee:number,options:{couponCode?:string;phone?:string;excludeOrderId?:string}={}):PromoBreakdown{
 tables();
 const config=getPromoConfig();
 const subtotal=lines.reduce((s,l)=>s+l.price*l.quantity,0);
 const totalQty=lines.reduce((s,l)=>s+l.quantity,0);
 let bundleDiscount=0;
 if(config.bundle.enabled&&config.bundle.amount>0&&totalQty>=config.bundle.thresholdQty){
  const groups=config.bundle.repeatable?Math.floor(totalQty/config.bundle.thresholdQty):1;
  bundleDiscount=Math.min(subtotal,groups*config.bundle.amount);
 }
 let couponDiscount=0,couponCode='',freeDelivery=false;
 const code=(options.couponCode||'').trim().toUpperCase();
 if(code){
  const row=db().prepare('SELECT * FROM coupons WHERE code=?').get(code) as unknown as Record<string,unknown>|undefined;
  if(!row||!row.active)throw new Error('This coupon code is not valid.');
  const coupon=hydrateCoupon(row);
  const now=new Date().toISOString();
  if(coupon.startsAt&&now<coupon.startsAt)throw new Error('This coupon is not active yet.');
  if(coupon.endsAt&&now>coupon.endsAt)throw new Error('This coupon has expired.');
  const eligible=coupon.category?lines.filter(l=>getProduct(l.id)?.category===coupon.category).reduce((s,l)=>s+l.price*l.quantity,0):subtotal;
  if(eligible<=0)throw new Error('This coupon does not apply to the items in your bag.');
  if(eligible<coupon.minSubtotal)throw new Error('This coupon needs a minimum order of ৳'+coupon.minSubtotal+'.');
  const uses=couponUses(code,(options.phone||'').replace(/^\+?88/,''),options.excludeOrderId);
  if(coupon.usageLimit>0&&uses.total>=coupon.usageLimit)throw new Error('This coupon has reached its usage limit.');
  if(coupon.perPhoneLimit>0&&uses.mine>=coupon.perPhoneLimit)throw new Error('You have already used this coupon.');
  if(coupon.type==='percent'){const base=coupon.category?eligible:Math.max(0,subtotal-bundleDiscount);couponDiscount=Math.floor(base*coupon.value/100);if(coupon.maxDiscount>0)couponDiscount=Math.min(couponDiscount,coupon.maxDiscount);}
  if(coupon.type==='fixed')couponDiscount=Math.min(coupon.value,eligible);
  if(coupon.type==='free_delivery')freeDelivery=true;
  couponCode=code;
 }
 couponDiscount=Math.min(couponDiscount,Math.max(0,subtotal-bundleDiscount));
 const afterDiscounts=subtotal-bundleDiscount-couponDiscount;
 if(config.freeDeliveryThreshold>0&&afterDiscounts>=config.freeDeliveryThreshold)freeDelivery=true;
 const delivery=freeDelivery?0:zoneFee;
 return {subtotal,bundleDiscount,couponCode,couponDiscount,delivery,freeDelivery,total:afterDiscounts+delivery};
}
export function recordCouponUse(code:string,orderId:string,phone:string,discount:number){
 tables();
 db().prepare('INSERT INTO coupon_uses(id,code,order_id,phone,discount) VALUES (?,?,?,?,?)').run(randomUUID(),code,orderId,phone.replace(/^\+?88/,''),discount);
}
export function previewPromos(raw:unknown){
 const input=z.object({items:z.array(z.object({id:z.string().trim().min(1).max(100),size:z.string().trim().min(1).max(20),quantity:z.number().int().min(1).max(100)})).min(1).max(50),zoneFee:z.number().int().min(0).max(100000),couponCode:z.string().trim().max(40).optional(),phone:z.string().trim().max(20).optional()}).parse(raw);
 const lines:PromoLine[]=input.items.map(item=>{const product=getProduct(item.id);if(!product||product.deleted||!product.active||!product.sizes.includes(item.size))throw new Error('A selected product or size is no longer available.');return {id:item.id,size:item.size,quantity:item.quantity,price:effectivePrice(product)};});
 return calculatePromos(lines,input.zoneFee,{couponCode:input.couponCode,phone:input.phone});
}
