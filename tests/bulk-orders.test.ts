import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'evelin-bulk-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db}=await import('../lib/db.ts');
const {saveProduct}=await import('../lib/products.ts');
const {createOrder,getOrder,setOrderStatus,listOrders,exportOrders}=await import('../lib/orders.ts');
const {saveCourier}=await import('../lib/steadfast.ts');
const {bulkOrderAction}=await import('../lib/bulk-orders.ts');
const product=saveProduct({name:'Bulk Test Panjabi',category:'Panjabi',price:1500,image:'/images/panjabi.webp',color:'White',hex:'#ffffff',description:'Testing bulk orders',fabric:'Cotton',sizes:['M'],active:true,initialStock:50});
const order=(phone='01711111111')=>createOrder({requestKey:randomUUID(),customer:'Bulk Buyer',phone,address:'House 1, Road 2, Dhaka',zone:'dhaka',items:[{id:product.id,size:'M',quantity:1}]},true);
const day=(offset:number)=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10);
test('order filters by date and courier state',()=>{
 const recent=order(),old=order('01722222222');
 db().prepare('UPDATE orders SET created_at=? WHERE id=?').run(day(10)+' 10:00:00',old.id);
 assert.equal(listOrders(1,'','All',{from:day(2)}).total,1);
 assert.equal(listOrders(1,'','All',{to:day(2)}).total,1);
 assert.equal(listOrders(1,'','All',{courier:'not-booked'}).total,2);
 db().prepare("INSERT INTO courier(order_id,state,consignment_id,tracking_code,delivery_status) VALUES (?,'booked','333','T-333','in_transit')").run(recent.id);
 assert.equal(listOrders(1,'','All',{courier:'booked'}).total,1);
 assert.equal(listOrders(1,'','All',{courier:'on-the-way'}).total,1);
 assert.equal(listOrders(1,'','All',{courier:'delivered'}).total,0);
});
test('bulk confirm and ship isolate failures',async()=>{
 const a=order(),b=order(),c=order();setOrderStatus(c.id,'Confirmed');setOrderStatus(c.id,'Shipped');setOrderStatus(c.id,'Delivered');
 const confirmed=await bulkOrderAction({action:'confirm',ids:[a.id,b.id,c.id,'EV-MISSING']});
 assert.deepEqual(confirmed.done.sort(),[a.id,b.id].sort());
 assert.equal(confirmed.failed.length,2);
 assert.equal(getOrder(a.id)!.status,'Confirmed');
 const shipped=await bulkOrderAction({action:'ship',ids:[a.id,b.id]});
 assert.equal(shipped.done.length,2);
 assert.equal(getOrder(b.id)!.status,'Shipped');
 await assert.rejects(()=>bulkOrderAction({action:'confirm',ids:[]}));
});
test('bulk booking books confirmed orders and reports the rest',async()=>{
 saveCourier({apiKey:'test-api-value',secretKey:'test-secret-value',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false});
 const ready=order(),pending=order();setOrderStatus(ready.id,'Confirmed');
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url)=>{calls++;assert.ok(String(url).endsWith('/create_order'));return Response.json({status:200,consignment:{invoice:ready.id,consignment_id:777,tracking_code:'TRACK-777',status:'in_review'}});};
 try{
  const result=await bulkOrderAction({action:'book',ids:[ready.id,pending.id]});
  assert.deepEqual(result.done,[ready.id]);
  assert.equal(result.failed.length,1);
  assert.match(result.failed[0].error,/Confirm/);
  assert.equal(getOrder(ready.id)!.courier?.consignment_id,'777');
  assert.equal(calls,1);
  const again=await bulkOrderAction({action:'book',ids:[ready.id]});
  assert.match(again.failed[0].error,/Already booked/);
 }finally{globalThis.fetch=original;}
});
test('CSV export includes header, totals and quoted addresses',()=>{
 const csv=exportOrders('','All',{});
 const lines=csv.split('\n');
 assert.match(lines[0],/^Order,Date \(UTC\),Customer,Phone,Address/);
 assert.ok(lines.length>=3);
 assert.ok(csv.includes('"House 1, Road 2, Dhaka"'));
 assert.ok(csv.includes('COD due'));
 assert.equal(exportOrders('01722222222').split('\n').length,2);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
