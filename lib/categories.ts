import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {getProducts} from './products.ts';

export type Category={id:string;name:string;version:number;description:string};

const categorySchema=z.object({name:z.string().trim().min(1).max(50),description:z.string().trim().max(600).default('')});
let migrated=false;
function migrate(){
 if(migrated)return;migrated=true;
 const columns=db().prepare('PRAGMA table_info(categories)').all() as unknown as {name:string}[];
 if(!columns.some(c=>c.name==='description'))db().exec("ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT ''");
}

export function getCategories():Category[]{
  migrate();
  return db().prepare('SELECT id,name,version,description FROM categories ORDER BY sort,rowid').all().map(row=>({id:String(row.id),name:String(row.name),version:Number(row.version),description:String(row.description||'')}));
}
export function updateCategory(raw:unknown){
  migrate();
  const input=z.object({id:z.string().trim().min(1),version:z.number().int().min(1),description:z.string().trim().max(600)}).parse(raw);
  return transaction(()=>{
    const row=db().prepare('SELECT id,name,version FROM categories WHERE id=?').get(input.id) as {id:string;name:string;version:number}|undefined;
    if(!row)throw new Error('Category not found.');
    if(Number(row.version)!==input.version)throw new Error('Category changed. Refresh and try again.');
    db().prepare('UPDATE categories SET description=?,version=version+1 WHERE id=?').run(input.description,input.id);
    audit('Category description updated',row.name);
    return getCategories().find(c=>c.id===input.id)!;
  });
}

export function saveCategory(raw:unknown){
  migrate();
  const input=categorySchema.parse(raw);
  return transaction(()=>{
    if(db().prepare('SELECT 1 FROM categories WHERE lower(name)=lower(?)').get(input.name))throw new Error('A category with this name already exists.');
    const base=input.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'category';
    const id=db().prepare('SELECT 1 FROM categories WHERE id=?').get(base)?base+'-'+randomBytes(2).toString('hex'):base;
    const sort=Number((db().prepare('SELECT COALESCE(MAX(sort),-1)+1 AS n FROM categories').get() as {n:number}).n);
    db().prepare('INSERT INTO categories (id,name,sort,description) VALUES (?,?,?,?)').run(id,input.name,sort,input.description);
    audit('Category added',input.name);
    return getCategories().find(c=>c.id===id)!;
  });
}

export function deleteCategory(id:string,version:number){
  return transaction(()=>{
    const row=db().prepare('SELECT id,name,version FROM categories WHERE id=?').get(id) as {id:string;name:string;version:number}|undefined;
    if(!row)throw new Error('Category not found.');
    if(Number(row.version)!==version)throw new Error('Category changed. Refresh and try again.');
    if(getProducts('all').some(p=>!p.deleted&&p.category===row.name))throw new Error('Move the products in this category to another category before removing it.');
    db().prepare('DELETE FROM categories WHERE id=?').run(id);
    audit('Category removed',row.name);
  });
}
