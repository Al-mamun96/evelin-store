import {z} from 'zod';
import {db,transaction,changeStock,inventory,audit} from './db.ts';
import {parseCsv,toCsv} from './csv.ts';
import {getProducts,getProduct,saveProduct,findProductBySku} from './products.ts';
import {getCategories,saveCategory} from './categories.ts';
export const CSV_COLUMNS=['sku','name','category','price','compare_at_price','cost_price','color','hex','fabric','description','sizes','stock','image','active'] as const;
export function exportProductsCsv(){
 const stock=new Map(inventory().map(i=>[i.product_id+':'+i.size,i.stock]));
 const rows:unknown[][]=[[...CSV_COLUMNS]];
 for(const p of getProducts('all')){
  if(p.deleted)continue;
  rows.push([p.sku||'',p.name,p.category,p.price,p.compareAtPrice||0,p.costPrice||0,p.color,p.hex,p.fabric,p.description,p.sizes.join('|'),p.sizes.map(s=>s+':'+(stock.get(p.id+':'+s)||0)).join('|'),p.image,p.active?'yes':'no']);
 }
 return toCsv(rows);
}
type RowResult={row:number;sku:string;name:string;action:'create'|'update'|'skip'|'error';message:string};
function parseStock(value:string,sizes:string[]):Record<string,number>{
 const out:Record<string,number>={};
 const trimmed=value.trim();
 if(!trimmed)return out;
 if(/^\d+$/.test(trimmed)){for(const size of sizes)out[size]=Number(trimmed);return out;}
 for(const part of trimmed.split('|')){
  const [size,qty]=part.split(':').map(s=>s.trim());
  if(size&&/^\d+$/.test(qty||''))out[size]=Number(qty);
 }
 return out;
}
function parseActive(value:string,fallback:boolean){
 const v=value.trim().toLowerCase();
 if(['yes','true','1','published','active'].includes(v))return true;
 if(['no','false','0','draft','inactive'].includes(v))return false;
 return fallback;
}
function parseNumber(value:string,label:string){
 const cleaned=value.replace(/[৳,\s]/g,'');
 if(!/^\d+$/.test(cleaned))throw new Error(label+' must be a whole number.');
 return Number(cleaned);
}
export function importProductsCsv(raw:unknown){
 const input=z.object({csv:z.string().min(1).max(500000),updateExisting:z.boolean().default(true),dryRun:z.boolean().default(false)}).parse(raw);
 const rows=parseCsv(input.csv);
 if(rows.length<2)throw new Error('The CSV needs a header row and at least one product row.');
 const headers=rows[0].map(h=>h.trim().toLowerCase().replace(/[\s-]+/g,'_'));
 const column=(...names:string[])=>{for(const name of names){const index=headers.indexOf(name);if(index>=0)return index;}return -1;};
 const idx={sku:column('sku'),name:column('name','product_name','title'),category:column('category'),price:column('price'),compareAt:column('compare_at_price','compareatprice','regular_price'),cost:column('cost_price','costprice','cost'),color:column('color','colour'),hex:column('hex','color_hex','colour_hex'),fabric:column('fabric'),description:column('description','details'),sizes:column('sizes','size'),stock:column('stock','quantity','qty'),image:column('image','image_url','photo'),active:column('active','published','status')};
 if(idx.name<0||idx.price<0)throw new Error('The CSV must have name and price columns. Download the template from the Products tab.');
 const results:RowResult[]=[];
 let created=0,updated=0;
 const knownCategories=new Set(getCategories().map(c=>c.name.toLowerCase()));
 for(let r=1;r<rows.length;r++){
  const cells=rows[r],get=(i:number)=>i>=0?(cells[i]||'').trim():'';
  const sku=get(idx.sku).toUpperCase(),name=get(idx.name);
  try{
   if(!name)throw new Error('Name is empty.');
   const existing=sku?findProductBySku(sku):undefined;
   if(existing&&!input.updateExisting){results.push({row:r+1,sku,name,action:'skip',message:'SKU exists and update is off.'});continue;}
   const price=parseNumber(get(idx.price),'Price');
   const category=get(idx.category)||existing?.category||'General';
   const sizes=(get(idx.sizes)?get(idx.sizes).split(/[|;]/).map(s=>s.trim()).filter(Boolean):existing?.sizes||['S','M','L','XL']);
   const stock=parseStock(get(idx.stock),sizes);
   const payload={
    ...(existing?{id:existing.id,version:existing.version}:{}),
    sku:sku||existing?.sku||'',
    name,
    category,
    price,
    compareAtPrice:get(idx.compareAt)?parseNumber(get(idx.compareAt),'Compare-at price'):existing?.compareAtPrice||0,
    costPrice:get(idx.cost)?parseNumber(get(idx.cost),'Cost price'):existing?.costPrice||0,
    color:get(idx.color)||existing?.color||'White',
    hex:/^#[0-9a-fA-F]{6}$/.test(get(idx.hex))?get(idx.hex):existing?.hex||'#e4ddce',
    fabric:get(idx.fabric)||existing?.fabric||'',
    description:get(idx.description)||existing?.description||(name+' — quality modest wear from Evelin.'),
    sizes,
    image:get(idx.image)||existing?.image||'/images/panjabi.webp',
    badge:existing?.badge||'',sizeGuide:existing?.sizeGuide||'',gallery:existing?.gallery||[],variations:existing?.variations||[],showVariations:existing?.showVariations!==false,saleEndsAt:existing?.saleEndsAt||'',
    active:parseActive(get(idx.active),existing?!!existing.active:true),
    initialStock:0
   };
   if(input.dryRun){
    results.push({row:r+1,sku:payload.sku,name,action:existing?'update':'create',message:existing?'Will update '+existing.sku+'.':'Will create a new product.'});
    if(existing)updated++;else created++;
    continue;
   }
   const product=transaction(()=>{
    if(!knownCategories.has(category.toLowerCase())){try{saveCategory({name:category});}catch{}knownCategories.add(category.toLowerCase());}
    const saved=saveProduct(payload);
    const current=new Map(inventory().filter(i=>i.product_id===saved.id).map(i=>[i.size,i.stock]));
    for(const [size,target] of Object.entries(stock)){
     if(!saved.sizes.includes(size))continue;
     const delta=target-(current.get(size)||0);
     if(delta!==0)changeStock(saved.id,size,delta,'CSV import');
    }
    return saved;
   });
   results.push({row:r+1,sku:product.sku||sku,name,action:existing?'update':'create',message:existing?'Updated.':'Created with SKU '+(product.sku||'')+'.'});
   if(existing)updated++;else created++;
  }catch(error){
   results.push({row:r+1,sku,name,action:'error',message:error instanceof Error?error.message.replace(/^\[.*\]$/,'Check this row values.'):'Import failed for this row.'});
  }
 }
 if(!input.dryRun)audit('Products CSV import',created+' created, '+updated+' updated',results.filter(r=>r.action==='error').length+' errors');
 return {created,updated,errors:results.filter(r=>r.action==='error').length,results};
}
export function productCsvTemplate(){
 return toCsv([[...CSV_COLUMNS],['EVL-PANJ-001','Premium Navy Panjabi','Panjabi',1490,1890,900,'Navy','#112244','Premium cotton','Soft premium cotton panjabi with band collar.','S|M|L|XL','S:10|M:20|L:15|XL:5','/images/panjabi.webp','yes']]);
}
