import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'evelin-csv-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db,inventory}=await import('../lib/db.ts');
const {parseCsv,toCsv}=await import('../lib/csv.ts');
const {saveProduct,getProducts,findProductBySku}=await import('../lib/products.ts');
const {importProductsCsv,exportProductsCsv,productCsvTemplate}=await import('../lib/product-csv.ts');
test('CSV parser handles quotes, commas, CRLF and BOM',()=>{
 const rows=parseCsv('\uFEFFname,note\r\n"Panjabi, Premium","He said ""soft"""\r\nPlain,Simple\n');
 assert.deepEqual(rows,[['name','note'],['Panjabi, Premium','He said "soft"'],['Plain','Simple']]);
 const round=parseCsv(toCsv([['a,b','c"d'],['x','y']]));
 assert.deepEqual(round,[['a,b','c"d'],['x','y']]);
});
test('SKU auto-generates, stays unique and backfills',()=>{
 const a=saveProduct({name:'Sku One',category:'Panjabi',price:1000,image:'/images/panjabi.webp',color:'Navy',hex:'#112244',description:'Sku test one',fabric:'Cotton',sizes:['M'],active:true});
 assert.match(a.sku||'',/^EVL-[0-9A-F]{6}$/);
 const b=saveProduct({name:'Sku Two',sku:'evl-panj-001',category:'Panjabi',price:1100,image:'/images/panjabi.webp',color:'White',hex:'#eeeeee',description:'Sku test two',fabric:'Cotton',sizes:['M'],active:true});
 assert.equal(b.sku,'EVL-PANJ-001');
 assert.throws(()=>saveProduct({name:'Sku Three',sku:'EVL-PANJ-001',category:'Panjabi',price:1200,image:'/images/panjabi.webp',color:'Black',hex:'#111111',description:'Sku test three',fabric:'Cotton',sizes:['M'],active:true}),/already used/);
 assert.equal(findProductBySku('evl-panj-001')?.id,b.id);
});
test('CSV import creates, updates by SKU, sets stock and reports row errors',()=>{
 const csv=['sku,name,category,price,compare_at_price,cost_price,color,hex,fabric,description,sizes,stock,image,active',
 'EVL-PANJ-001,Premium Navy Panjabi,Panjabi,1590,1990,950,Navy,#112244,Cotton,"Soft, premium cotton",S|M|L,S:7|M:9|L:3,/images/panjabi.webp,yes',
 'EVL-KABLI-01,Kids Kabli Set,Kabli,1290,0,700,White,#ffffff,Cotton,Kids kabli set,2Y|4Y,2Y:5|4Y:5,/images/panjabi.webp,yes',
 'EVL-BAD-01,Broken Row,Panjabi,not-a-price,0,0,Red,#ff0000,Cotton,Broken,M,5,/images/panjabi.webp,yes'].join('\n');
 const preview=importProductsCsv({csv,updateExisting:true,dryRun:true});
 assert.equal(preview.created,1);
 assert.equal(preview.updated,1);
 assert.equal(preview.errors,1);
 assert.equal(findProductBySku('EVL-KABLI-01'),undefined);
 const result=importProductsCsv({csv,updateExisting:true,dryRun:false});
 assert.equal(result.created,1);
 assert.equal(result.updated,1);
 assert.equal(result.errors,1);
 const updated=findProductBySku('EVL-PANJ-001')!;
 assert.equal(updated.price,1590);
 assert.equal(updated.costPrice,950);
 assert.deepEqual(updated.sizes,['S','M','L']);
 const stock=Object.fromEntries(inventory().filter(i=>i.product_id===updated.id).map(i=>[i.size,i.stock]));
 assert.deepEqual(stock,{S:7,M:9,L:3});
 const kabli=findProductBySku('EVL-KABLI-01')!;
 assert.equal(kabli.category,'Kabli');
 const skipped=importProductsCsv({csv,updateExisting:false,dryRun:false});
 assert.equal(skipped.results.filter(r=>r.action==='skip').length,2);
});
test('export round-trips through import',()=>{
 const exported=exportProductsCsv();
 assert.ok(exported.includes('EVL-PANJ-001'));
 assert.ok(productCsvTemplate().startsWith('sku,name,category'));
 const before=getProducts('all').filter(p=>!p.deleted).length;
 const again=importProductsCsv({csv:exported,updateExisting:true,dryRun:false});
 assert.equal(again.errors,0);
 assert.equal(getProducts('all').filter(p=>!p.deleted).length,before);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
