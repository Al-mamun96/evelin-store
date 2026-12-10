import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import type {Product} from './catalog.ts';
import {effectivePrice,onSale} from './catalog.ts';
import {db,transaction,audit,changeStock} from './db.ts';
import {ratingSummaries} from './product-reviews.ts';
import {imagePath} from './store-settings.ts';
const variationSchema=z.object({id:z.string().regex(/^[a-z0-9-]{1,40}$/),label:z.string().trim().min(1).max(60),image:imagePath});
export const productSchema=z.object({
 id:z.string().regex(/^[a-z0-9-]{1,100}$/).optional(),sku:z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{1,39}$/,'SKU: letters, numbers, dots, dashes or underscores.').or(z.literal('')).optional(),name:z.string().trim().min(2).max(120),category:z.string().trim().min(1).max(50),price:z.number().int().min(1).max(1000000),image:imagePath,color:z.string().trim().min(1).max(50),hex:z.string().regex(/^#[0-9a-fA-F]{6}$/),description:z.string().trim().min(5).max(4000),seoTitle:z.string().trim().max(70).default(''),seoDescription:z.string().trim().max(200).default(''),seoKeywords:z.string().trim().max(300).default(''),fabric:z.string().trim().max(200),sizes:z.array(z.string().trim().min(1).max(20)).min(1).max(40).refine(s=>new Set(s).size===s.length,'Sizes must be unique.'),costPrice:z.number().int().min(0).max(1000000).default(0),compareAtPrice:z.number().int().min(0).max(1000000).default(0),saleEndsAt:z.string().trim().max(30).default(''),badge:z.string().trim().max(30).default(''),sizeGuide:z.string().trim().max(3000).default(''),gallery:z.array(imagePath).max(8).default([]),variations:z.array(variationSchema).max(12).default([]),showVariations:z.boolean().default(true),active:z.boolean(),version:z.number().int().min(1).optional(),initialStock:z.number().int().min(0).max(100000).default(0)
});
function hydrate(row:Record<string,unknown>):Product{const data=JSON.parse(String(row.data));return {...data,id:String(row.id),sku:String(data.sku||''),seoTitle:String(data.seoTitle||''),seoDescription:String(data.seoDescription||''),seoKeywords:String(data.seoKeywords||''),costPrice:Number(data.costPrice)||0,compareAtPrice:Number(data.compareAtPrice)||0,saleEndsAt:String(data.saleEndsAt||''),gallery:Array.isArray(data.gallery)?data.gallery:[],variations:Array.isArray(data.variations)?data.variations:[],showVariations:data.showVariations!==false,active:!!row.active,deleted:!!row.deleted,version:Number(row.version)};}
export function getProducts(mode:'public'|'admin'|'all'='public'):Product[]{const products=db().prepare('SELECT * FROM products '+(mode==='public'?'WHERE deleted=0 AND active=1':mode==='admin'?'WHERE deleted=0':'')+' ORDER BY rowid DESC').all().map(hydrate);if(mode!=='public')for(const product of products){if(!product.sku){product.sku=generateSku();const row=db().prepare('SELECT data FROM products WHERE id=?').get(product.id);if(row){const data=JSON.parse(String(row.data));data.sku=product.sku;db().prepare('UPDATE products SET data=? WHERE id=?').run(JSON.stringify(data),product.id);}}}if(mode==='public'){const ratings=ratingSummaries();for(const product of products){delete product.costPrice;product.price=effectivePrice(product);if(!onSale(product))product.compareAtPrice=0;if(ratings[product.id])product.rating=ratings[product.id];}}return products;}
export function getProduct(id:string):Product|undefined{const row=db().prepare('SELECT * FROM products WHERE id=?').get(id);return row?hydrate(row):undefined;}
function generateSku(){
 for(let attempt=0;attempt<20;attempt++){
  const sku='EVL-'+randomBytes(3).toString('hex').toUpperCase();
  if(!db().prepare("SELECT 1 FROM products WHERE json_extract(data,'$.sku')=?").get(sku))return sku;
 }
 return 'EVL-'+Date.now().toString(36).toUpperCase();
}
export function findProductBySku(sku:string):Product|undefined{
 const row=db().prepare("SELECT * FROM products WHERE deleted=0 AND json_extract(data,'$.sku')=?").get(sku.trim().toUpperCase());
 return row?hydrate(row):undefined;
}
export function saveProduct(raw:unknown){const input=productSchema.parse(raw);return transaction(()=>{
 const previous=input.id?getProduct(input.id):undefined;
 if(input.id&&(!previous||previous.deleted))throw new Error('Product not found.');
 if(previous&&input.version!==previous.version)throw new Error('Product changed in another tab. Refresh before saving.');
 const id=previous?.id||((input.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'product')+'-'+randomBytes(3).toString('hex'));
 const {initialStock,version,...fields}=input;
 let sku=(input.sku||'').trim().toUpperCase();
 if(!sku)sku=previous?.sku||generateSku();
 const clash=db().prepare("SELECT id FROM products WHERE deleted=0 AND id<>? AND json_extract(data,'$.sku')=?").get(id,sku);
 if(clash)throw new Error('SKU '+sku+' is already used by another product.');
 const product={...fields,sku,id,version:(previous?.version||0)+1};
 db().prepare('INSERT INTO products (id,data,active,version) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,active=excluded.active,version=excluded.version').run(id,JSON.stringify(product),Number(input.active),product.version);
 for(const size of input.sizes){const exists=db().prepare('SELECT 1 FROM inventory WHERE product_id=? AND size=?').get(id,size);if(!exists){db().prepare('INSERT INTO inventory VALUES (?,?,0)').run(id,size);changeStock(id,size,initialStock,'Initial stock');}}
 // Retain removed variants for historical order refunds; they are no longer sellable.
 audit(previous?'Product edited':'Product created',id,input.name);return getProduct(id)!;
});}
export function archiveProduct(id:string,version:number,restore=false){return transaction(()=>{const product=getProduct(id);if(!product)throw new Error('Product not found');if(product.version!==version)throw new Error('Product changed. Refresh and try again.');db().prepare('UPDATE products SET deleted=?,active=?,version=version+1 WHERE id=?').run(restore?0:1,0,id);audit(restore?'Product restored as draft':'Product deleted',id,product.name);});}
export function adjustStock(raw:unknown){const input=z.object({id:z.string(),size:z.string(),stock:z.number().int().min(0).max(100000),expectedStock:z.number().int().min(0),reason:z.string().trim().min(2).max(200)}).parse(raw);return transaction(()=>{const product=getProduct(input.id);if(!product||product.deleted||!product.sizes.includes(input.size))throw new Error('Active product variant not found.');const row=db().prepare('SELECT stock FROM inventory WHERE product_id=? AND size=?').get(input.id,input.size);if(!row||row.stock!==input.expectedStock)throw new Error('Stock changed after you opened this page. Refresh before updating.');changeStock(input.id,input.size,input.stock-Number(row.stock),input.reason);audit('Stock adjusted',input.id,input.size+': '+input.reason);});}
