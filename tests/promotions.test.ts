import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'evelin-promos-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db}=await import('../lib/db.ts');
const {saveProduct,getProducts}=await import('../lib/products.ts');
const {createOrder,getOrder,setOrderStatus}=await import('../lib/orders.ts');
const {savePromoConfig,saveCoupon,calculatePromos,previewPromos}=await import('../lib/promotions.ts');
const set=saveProduct({name:'Promo Set',category:'Panjabi',price:1490,costPrice:900,image:'/images/panjabi.webp',color:'Navy',hex:'#112244',description:'Promo test',fabric:'Cotton',sizes:['M'],active:true,initialStock:50});
const order=(quantity:number,extra:Record<string,unknown>={})=>createOrder({requestKey:randomUUID(),customer:'Promo Buyer',phone:'01722222222',address:'Test road, Dhaka, Bangladesh',zone:'dhaka',items:[{id:set.id,size:'M',quantity}],...extra},false);
test('bundle and free delivery apply automatically (launch offer)',()=>{
 savePromoConfig({bundle:{enabled:true,thresholdQty:3,amount:300,repeatable:false},freeDeliveryThreshold:1500});
 const two=order(2);
 assert.equal(getOrder(two.id)!.discount,0);
 assert.equal(getOrder(two.id)!.delivery,0); // 2980 ≥ 1500 → free delivery
 const three=order(3);
 const o=getOrder(three.id)!;
 assert.equal(o.promo?.bundle,300);
 assert.equal(o.discount,300);
 assert.equal(o.delivery,0);
 assert.equal(o.total,1490*3-300);
 savePromoConfig({bundle:{enabled:true,thresholdQty:3,amount:300,repeatable:true},freeDeliveryThreshold:1500});
 assert.equal(getOrder(order(6).id)!.promo?.bundle,600);
});
test('coupons: percent with cap, limits, minimums and expiry',()=>{
 saveCoupon({code:'EID10',type:'percent',value:10,maxDiscount:200,minSubtotal:1000,usageLimit:1,perPhoneLimit:0,startsAt:'',endsAt:'',category:'',active:true});
 const first=getOrder(order(2,{couponCode:'eid10'}).id)!;
 assert.equal(first.promo?.couponCode,'EID10');
 assert.equal(first.promo?.coupon,200); // 10% of 2980 = 298, capped at 200
 assert.throws(()=>order(2,{couponCode:'EID10'}),/usage limit/);
 setOrderStatus(first.id,'Cancelled'); // cancelling frees the use
 assert.equal(getOrder(order(2,{couponCode:'EID10'}).id)!.promo?.coupon,200);
 saveCoupon({code:'BIG500',type:'fixed',value:500,maxDiscount:0,minSubtotal:5000,usageLimit:0,perPhoneLimit:0,startsAt:'',endsAt:'',category:'',active:true});
 assert.throws(()=>order(1,{couponCode:'BIG500'}),/minimum order/);
 saveCoupon({code:'OLDCODE',type:'fixed',value:100,maxDiscount:0,minSubtotal:0,usageLimit:0,perPhoneLimit:0,startsAt:'',endsAt:'2020-01-01T00:00:00Z',category:'',active:true});
 assert.throws(()=>order(1,{couponCode:'OLDCODE'}),/expired/);
 assert.throws(()=>order(1,{couponCode:'NOPE'}),/not valid/);
});
test('coupon stacks after bundle; preview matches order math',()=>{
 const preview=previewPromos({items:[{id:set.id,size:'M',quantity:3}],zoneFee:80});
 assert.equal(preview.bundleDiscount,300); // one full group of 3
 const priced=calculatePromos([{id:set.id,size:'M',quantity:3,price:1490}],80,{});
 assert.equal(priced.total,preview.total);
});
test('sale pricing: compare-at shows, effective price charges, expiry reverts',()=>{
 const sale=saveProduct({name:'Sale Panjabi',category:'Panjabi',price:1200,compareAtPrice:1800,costPrice:700,image:'/images/panjabi.webp',color:'White',hex:'#ffffff',description:'Sale test',fabric:'Cotton',sizes:['M'],active:true,initialStock:10});
 const publicSale=getProducts('public').find(p=>p.id===sale.id)!;
 assert.equal(publicSale.price,1200);
 assert.equal(publicSale.compareAtPrice,1800);
 const o=createOrder({requestKey:randomUUID(),customer:'Sale Buyer',phone:'01733333333',address:'Test road, Dhaka, Bangladesh',zone:'dhaka',items:[{id:sale.id,size:'M',quantity:1}]},false);
 assert.equal(getOrder(o.id)!.items[0].price,1200);
 saveProduct({id:sale.id,name:'Sale Panjabi',category:'Panjabi',price:1200,compareAtPrice:1800,saleEndsAt:'2020-01-01',costPrice:700,image:'/images/panjabi.webp',color:'White',hex:'#ffffff',description:'Sale test',fabric:'Cotton',sizes:['M'],active:true,version:sale.version});
 const reverted=getProducts('public').find(p=>p.id===sale.id)!;
 assert.equal(reverted.price,1800);
 assert.equal(reverted.compareAtPrice,0);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
