import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'evelin-inventory-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db}=await import('../lib/db.ts');
const {saveProduct}=await import('../lib/products.ts');
const {createOrder,setOrderStatus}=await import('../lib/orders.ts');
const {inventoryInsights,setReorderPoint,variantsNeedingAlert}=await import('../lib/inventory-insights.ts');
const fast=saveProduct({name:'Fast Panjabi',category:'Panjabi',price:1490,costPrice:900,image:'/images/panjabi.webp',color:'Navy',hex:'#112244',description:'Fast seller',fabric:'Cotton',sizes:['M','L'],active:true,initialStock:20});
const dead=saveProduct({name:'Dead Katua',category:'Katua',price:990,costPrice:600,image:'/images/panjabi.webp',color:'Grey',hex:'#888888',description:'Never sells',fabric:'Cotton',sizes:['M'],active:true,initialStock:12});
test('insights compute velocity, cover, valuation and dead stock',()=>{
 for(let i=0;i<3;i++){
  const order=createOrder({requestKey:randomUUID(),customer:'Buyer '+i,phone:'0171111222'+i,address:'Test road, Dhaka, Bangladesh',zone:'dhaka',items:[{id:fast.id,size:'M',quantity:5}]},false);
  setOrderStatus(order.id,'Confirmed');setOrderStatus(order.id,'Shipped');setOrderStatus(order.id,'Delivered');
 }
 const insights=inventoryInsights();
 const fastM=insights.variants.find(v=>v.productId===fast.id&&v.size==='M')!;
 assert.equal(fastM.stock,5);
 assert.equal(fastM.sold30,15);
 assert.equal(fastM.dailyRate,0.5);
 assert.equal(fastM.daysCover,10);
 assert.equal(fastM.valueAtCost,4500);
 assert.ok(fastM.suggestedQty>0);
 const deadM=insights.variants.find(v=>v.productId===dead.id)!;
 assert.equal(deadM.status,'dead');
 assert.equal(deadM.valueAtCost,7200);
 assert.equal(insights.totals.deadValue,25200); // dead katua 7200 + unsold fast L 18000
 assert.ok(insights.reorderList.some(v=>v.productId===fast.id&&v.size==='M'));
 assert.ok(insights.totals.reorderCost>0);
});
test('reorder point overrides and alert selection',()=>{
 setReorderPoint({productId:fast.id,size:'L',reorderAt:25});
 const insights=inventoryInsights();
 const fastL=insights.variants.find(v=>v.productId===fast.id&&v.size==='L')!;
 assert.equal(fastL.reorderAt,25);
 assert.equal(fastL.status,'low');
 const fresh=variantsNeedingAlert(insights.variants,new Set());
 assert.ok(fresh.some(v=>v.size==='L'));
 const none=variantsNeedingAlert(insights.variants,new Set(fresh.map(v=>v.productId+':'+v.size)));
 assert.equal(none.length,0);
 setReorderPoint({productId:fast.id,size:'L',reorderAt:null});
 assert.equal(inventoryInsights().variants.find(v=>v.productId===fast.id&&v.size==='L')!.reorderAt,insights.defaultReorder);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
