import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {getProducts} from './products.ts';

export type Category={id:string;name:string;version:number;description:string;menuVisible:boolean};

const categorySchema=z.object({name:z.string().trim().min(1).max(50),description:z.string().trim().max(600).default('')});
let migrated=false;
function migrate(){
 if(migrated)return;migrated=true;
 const columns=db().prepare('PRAGMA table_info(categories)').all() as unknown as {name:string}[];
 if(!columns.some(c=>c.name==='description'))db().exec("ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT ''");
 if(!columns.some(c=>c.name==='menu_visible'))db().exec('ALTER TABLE categories ADD COLUMN menu_visible INTEGER NOT NULL DEFAULT 1');
}

export function getCategories():Category[]{
  migrate();
  return db().prepare('SELECT id,name,version,description,menu_visible FROM categories ORDER BY sort,rowid').all().map(row=>({id:String(row.id),name:String(row.name),version:Number(row.version),description:String(row.description||''),menuVisible:Number(row.menu_visible)!==0}));
}

/**
 * Update a category's name, description and/or storefront-menu visibility.
 * Renaming also moves every product that used the old name, so the sidebar
 * link and the shop filter keep matching the products.
 */
export function updateCategory(raw:unknown){
  migrate();
  const input=z.object({
    id:z.string().trim().min(1),
    version:z.number().int().min(1),
    name:z.string().trim().min(1).max(50).optional(),
    description:z.string().trim().max(600).optional(),
    menuVisible:z.boolean().optional(),
  }).parse(raw);
  return transaction(()=>{
    const row=db().prepare('SELECT id,name,version,description,menu_visible FROM categories WHERE id=?').get(input.id) as {id:string;name:string;version:number;description:string;menu_visible:number}|undefined;
    if(!row)throw new Error('Category not found.');
    if(Number(row.version)!==input.version)throw new Error('Category changed. Refresh and try again.');
    const name=input.name??row.name;
    const description=input.description??String(row.description||'');
    const menuVisible=input.menuVisible??(Number(row.menu_visible)!==0);
    if(name.toLowerCase()!==row.name.toLowerCase()&&db().prepare('SELECT 1 FROM categories WHERE lower(name)=lower(?) AND id<>?').get(name,input.id))throw new Error('A category with this name already exists.');
    db().prepare('UPDATE categories SET name=?,description=?,menu_visible=?,version=version+1 WHERE id=?').run(name,description,menuVisible?1:0,input.id);
    if(name!==row.name){
      const rows=db().prepare('SELECT id,data FROM products').all() as unknown as {id:string;data:string}[];
      for(const product of rows){
        const data=JSON.parse(product.data) as {category?:string};
        if(data.category===row.name){data.category=name;db().prepare('UPDATE products SET data=?,version=version+1 WHERE id=?').run(JSON.stringify(data),product.id);}
      }
      audit('Category renamed',row.name+' → '+name);
    }else if(menuVisible!==(Number(row.menu_visible)!==0)){
      audit(menuVisible?'Category shown in menu':'Category hidden from menu',row.name);
    }else{
      audit('Category description updated',row.name);
    }
    return getCategories().find(c=>c.id===input.id)!;
  });
}

/** Move a category one step up or down in the storefront menu order. */
export function moveCategory(raw:unknown){
  migrate();
  const input=z.object({id:z.string().trim().min(1),direction:z.enum(['up','down'])}).parse(raw);
  return transaction(()=>{
    const rows=db().prepare('SELECT id FROM categories ORDER BY sort,rowid').all() as unknown as {id:string}[];
    const index=rows.findIndex(r=>r.id===input.id);
    if(index<0)throw new Error('Category not found.');
    const target=input.direction==='up'?index-1:index+1;
    if(target<0||target>=rows.length)return getCategories();
    const [moved]=rows.splice(index,1);rows.splice(target,0,moved);
    rows.forEach((row,sort)=>db().prepare('UPDATE categories SET sort=? WHERE id=?').run(sort,row.id));
    const name=getCategories().find(c=>c.id===input.id)?.name||input.id;
    audit('Category moved '+input.direction,name);
    return getCategories();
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
