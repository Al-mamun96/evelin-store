import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'evelin-categories-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='test-secret-test-secret-test-secret';
const {getCategories,saveCategory,updateCategory,moveCategory,deleteCategory}=await import('../lib/categories.ts');
const {db}=await import('../lib/db.ts');

test('categories seed visible and in menu order',()=>{
 const categories=getCategories();
 assert.ok(categories.length>=1);
 assert.ok(categories.every(c=>c.menuVisible));
});

test('add, hide, reorder and rename a category',()=>{
 const added=saveCategory({name:'Kids Panjabi'});
 assert.equal(added.menuVisible,true);
 assert.equal(getCategories().at(-1)?.name,'Kids Panjabi');

 const hidden=updateCategory({id:added.id,version:added.version,menuVisible:false});
 assert.equal(hidden.menuVisible,false);

 const before=getCategories().map(c=>c.name);
 moveCategory({id:added.id,direction:'up'});
 const after=getCategories().map(c=>c.name);
 assert.equal(after.indexOf('Kids Panjabi'),before.indexOf('Kids Panjabi')-1);

 const current=getCategories().find(c=>c.id===added.id)!;
 const renamed=updateCategory({id:added.id,version:current.version,name:'Kids Collection'});
 assert.equal(renamed.name,'Kids Collection');
});

test('renaming moves products that used the old category name',()=>{
 const target=saveCategory({name:'Rename Me'});
 db().prepare('INSERT INTO products (id,data) VALUES (?,?)').run('rename-test-product',JSON.stringify({id:'rename-test-product',name:'Test',category:'Rename Me',price:100,sizes:['M']}));
 updateCategory({id:target.id,version:target.version,name:'Renamed'});
 const row=db().prepare('SELECT data FROM products WHERE id=?').get('rename-test-product') as {data:string};
 assert.equal(JSON.parse(row.data).category,'Renamed');
});

test('duplicate names and stale versions are rejected',()=>{
 const first=getCategories()[0];
 assert.throws(()=>saveCategory({name:first.name.toLowerCase()}),/already exists/);
 assert.throws(()=>updateCategory({id:first.id,version:first.version+99,menuVisible:false}),/changed/);
});

test('delete still blocked while products use the category',()=>{
 const used=getCategories().find(c=>c.name==='Renamed')!;
 assert.throws(()=>deleteCategory(used.id,used.version),/Move the products/);
});
