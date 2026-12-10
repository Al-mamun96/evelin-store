import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'evelin-reports-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.BACKUP_PATH=join(dir,'backups');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db}=await import('../lib/db.ts');
const {saveProduct}=await import('../lib/products.ts');
const {createOrder,setOrderStatus}=await import('../lib/orders.ts');
const {parseCsv}=await import('../lib/csv.ts');
const {buildReport}=await import('../lib/reports.ts');
const {runBackup,backupStatus,backupFilePath,saveBackupSettings}=await import('../lib/backup-status.ts');
test('reports export real order data as CSV',()=>{
 const product=saveProduct({name:'Report Panjabi',sku:'EVL-REP-001',category:'Panjabi',price:1490,costPrice:900,image:'/images/panjabi.webp',color:'Navy',hex:'#112244',description:'Report test',fabric:'Cotton',sizes:['M'],active:true,initialStock:10});
 const order=createOrder({requestKey:randomUUID(),customer:'Report Buyer',phone:'01711112224',address:'Test road, Dhaka, Bangladesh',zone:'dhaka',items:[{id:product.id,size:'M',quantity:2}]},false);
 setOrderStatus(order.id,'Confirmed');setOrderStatus(order.id,'Shipped');setOrderStatus(order.id,'Delivered');
 const orders=parseCsv(buildReport('orders',0));
 assert.equal(orders[0][0],'order_id');
 const row=orders.find(r=>r[0]===order.id)!;
 assert.equal(row[2],'Report Buyer');
 assert.equal(row[13],'1800'); // cost 2x900
 assert.equal(row[14],'1180'); // profit 2980-1800
 const sales=parseCsv(buildReport('sales',0));
 assert.ok(sales.length>=2);
 assert.equal(sales[1][2],'1'); // delivered count
 const products=parseCsv(buildReport('products',0));
 assert.ok(products.some(r=>r[0]==='EVL-REP-001'&&r[2]==='2'));
 const cod=parseCsv(buildReport('cod',0));
 const codRow=cod.find(r=>r[0]===order.id)!;
 assert.equal(codRow[11],String(order.total)); // collected = total (advance 0)
 const inventory=parseCsv(buildReport('inventory',0));
 assert.ok(inventory.some(r=>r[0]==='EVL-REP-001'&&r[4]==='8'));
 const customers=parseCsv(buildReport('customers',0));
 assert.ok(customers.some(r=>r[0]==='01711112224'));
});
test('backups run, list, download safely and prune',async()=>{
 assert.equal(backupStatus().latest,null);
 const status=await runBackup('test');
 assert.equal(status.backups.length,1);
 assert.ok(status.latest!.sizeBytes>0);
 assert.ok(status.ageHours!==null&&status.ageHours<1);
 const path=backupFilePath(status.latest!.name);
 assert.ok(path&&existsSync(path));
 assert.equal(backupFilePath('../../etc'),null);
 assert.equal(backupFilePath('evelin-does-not-exist'),null);
 saveBackupSettings({autoBackup:true,retention:1});
 await runBackup('test-2');
 assert.equal(backupStatus().backups.length,1);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
