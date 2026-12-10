import {z} from 'zod';
import {db,transaction,audit,inventory} from './db.ts';
import {getProducts} from './products.ts';
import {getSettings} from './store-settings.ts';
import {sendTelegramText} from './telegram.ts';
export type VariantInsight={productId:string;sku:string;name:string;color:string;size:string;stock:number;reorderAt:number;price:number;costPrice:number;sold30:number;sold90:number;dailyRate:number;daysCover:number|null;lastSaleAt:string;valueAtCost:number;valueAtRetail:number;status:'out'|'low'|'ok'|'dead';suggestedQty:number};
export type InventorySettings={telegramAlerts:boolean;deadStockDays:number};
let ready=false;
function tables(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS reorder_points(product_id TEXT NOT NULL,size TEXT NOT NULL,reorder_at INTEGER NOT NULL,PRIMARY KEY(product_id,size));
 CREATE TABLE IF NOT EXISTS stock_alerts(product_id TEXT NOT NULL,size TEXT NOT NULL,alerted_at TEXT NOT NULL DEFAULT(datetime('now')),PRIMARY KEY(product_id,size));`);
 ready=true;
}
export function getInventorySettings():InventorySettings{
 const row=db().prepare("SELECT value FROM settings WHERE key='inventory'").get();
 if(!row)return {telegramAlerts:true,deadStockDays:60};
 try{const parsed=JSON.parse(String(row.value));return {telegramAlerts:parsed.telegramAlerts!==false,deadStockDays:[30,60,90,180].includes(parsed.deadStockDays)?parsed.deadStockDays:60};}catch{return {telegramAlerts:true,deadStockDays:60};}
}
export function saveInventorySettings(raw:unknown){
 const input=z.object({telegramAlerts:z.boolean(),deadStockDays:z.number().int().min(7).max(365)}).parse(raw);
 return transaction(()=>{
  db().prepare("INSERT INTO settings(key,value) VALUES ('inventory',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(input));
  audit('Inventory settings updated','alerts '+(input.telegramAlerts?'on':'off')+', dead-stock '+input.deadStockDays+'d');
  return getInventorySettings();
 });
}
export function setReorderPoint(raw:unknown){
 tables();
 const input=z.object({productId:z.string().trim().min(1),size:z.string().trim().min(1),reorderAt:z.number().int().min(0).max(100000).nullable()}).parse(raw);
 return transaction(()=>{
  if(input.reorderAt===null)db().prepare('DELETE FROM reorder_points WHERE product_id=? AND size=?').run(input.productId,input.size);
  else db().prepare('INSERT INTO reorder_points(product_id,size,reorder_at) VALUES (?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET reorder_at=excluded.reorder_at').run(input.productId,input.size,input.reorderAt);
  audit('Reorder point updated',input.productId,input.size+': '+(input.reorderAt===null?'default':input.reorderAt));
  return {ok:true};
 });
}
type SaleRow={created_at:string;items:string};
function salesByVariant(){
 const rows=db().prepare("SELECT created_at,items FROM orders WHERE status<>'Cancelled' AND created_at>=datetime('now','-90 days')").all() as unknown as SaleRow[];
 const map=new Map<string,{sold30:number;sold90:number;lastSaleAt:string}>();
 const cutoff30=Date.now()-30*86400000;
 for(const row of rows){
  let items:{id:string;size:string;quantity:number}[]=[];try{items=JSON.parse(row.items);}catch{continue;}
  const at=new Date(row.created_at.replace(' ','T')+'Z').getTime();
  for(const item of items){
   const key=item.id+':'+item.size;
   const entry=map.get(key)||{sold30:0,sold90:0,lastSaleAt:''};
   entry.sold90+=item.quantity;
   if(at>=cutoff30)entry.sold30+=item.quantity;
   if(row.created_at>entry.lastSaleAt)entry.lastSaleAt=row.created_at;
   map.set(key,entry);
  }
 }
 return map;
}
export function inventoryInsights(){
 tables();
 const settings=getSettings(),invSettings=getInventorySettings();
 const defaultReorder=settings.lowStockThreshold??5;
 const overrides=new Map((db().prepare('SELECT product_id,size,reorder_at FROM reorder_points').all() as unknown as {product_id:string;size:string;reorder_at:number}[]).map(r=>[r.product_id+':'+r.size,Number(r.reorder_at)]));
 const sales=salesByVariant();
 const stockMap=new Map(inventory().map(i=>[i.product_id+':'+i.size,i.stock]));
 const deadCutoff=Date.now()-invSettings.deadStockDays*86400000;
 const variants:VariantInsight[]=[];
 for(const p of getProducts('all')){
  if(p.deleted)continue;
  for(const size of p.sizes){
   const key=p.id+':'+size,stock=stockMap.get(key)||0;
   const sale=sales.get(key)||{sold30:0,sold90:0,lastSaleAt:''};
   const reorderAt=overrides.get(key)??defaultReorder;
   const dailyRate=Math.round(sale.sold30/30*100)/100;
   const daysCover=dailyRate>0?Math.floor(stock/dailyRate):null;
   const lastSaleTime=sale.lastSaleAt?new Date(sale.lastSaleAt.replace(' ','T')+'Z').getTime():0;
   const dead=stock>0&&!overrides.has(key)&&(!sale.lastSaleAt||lastSaleTime<deadCutoff)&&sale.sold90===0;
   const status:VariantInsight['status']=stock===0?'out':dead?'dead':stock<=reorderAt?'low':'ok';
   const needsReorder=(stock<=reorderAt||(daysCover!==null&&daysCover<14))&&(sale.sold30>0||stock===0||overrides.has(key));
   const suggestedQty=needsReorder?Math.max(1,Math.ceil(dailyRate*30)-stock,stock===0?Math.max(reorderAt,1):0):0;
   variants.push({productId:p.id,sku:p.sku||'',name:p.name,color:p.color,size,stock,reorderAt,price:p.price,costPrice:p.costPrice||0,sold30:sale.sold30,sold90:sale.sold90,dailyRate,daysCover,lastSaleAt:sale.lastSaleAt,valueAtCost:stock*(p.costPrice||0),valueAtRetail:stock*p.price,status,suggestedQty});
  }
 }
 const reorderList=variants.filter(v=>v.suggestedQty>0).sort((a,b)=>(a.daysCover??999)-(b.daysCover??999));
 const deadList=variants.filter(v=>v.status==='dead').sort((a,b)=>b.valueAtCost-a.valueAtCost);
 return {
  variants,reorderList,deadList,
  totals:{units:variants.reduce((s,v)=>s+v.stock,0),valueAtCost:variants.reduce((s,v)=>s+v.valueAtCost,0),valueAtRetail:variants.reduce((s,v)=>s+v.valueAtRetail,0),lowCount:variants.filter(v=>v.status==='low').length,outCount:variants.filter(v=>v.status==='out').length,deadCount:deadList.length,deadValue:deadList.reduce((s,v)=>s+v.valueAtCost,0),reorderCost:reorderList.reduce((s,v)=>s+v.suggestedQty*v.costPrice,0)},
  settings:invSettings,defaultReorder
 };
}
export function variantsNeedingAlert(variants:VariantInsight[],alerted:Set<string>){
 return variants.filter(v=>(v.status==='low'||v.status==='out')&&!alerted.has(v.productId+':'+v.size));
}
export async function runLowStockAlerts(){
 tables();
 const settings=getInventorySettings();
 if(!settings.telegramAlerts)return {sent:false,reason:'disabled'};
 const {variants}=inventoryInsights();
 const alerted=new Set((db().prepare('SELECT product_id,size FROM stock_alerts').all() as unknown as {product_id:string;size:string}[]).map(r=>r.product_id+':'+r.size));
 for(const v of variants){
  const key=v.productId+':'+v.size;
  if(v.stock>v.reorderAt&&alerted.has(key))db().prepare('DELETE FROM stock_alerts WHERE product_id=? AND size=?').run(v.productId,v.size);
 }
 const fresh=variantsNeedingAlert(variants,alerted);
 if(!fresh.length)return {sent:false,reason:'none'};
 const lines=fresh.slice(0,20).map(v=>'• '+v.name+' ('+v.size+') — '+v.stock+' left'+(v.daysCover!==null?', ~'+v.daysCover+' days cover':'')+', reorder '+v.suggestedQty);
 const text='⚠️ Low stock at '+(getSettings().storeName||'Evelin')+':\n'+lines.join('\n')+(fresh.length>20?'\n…and '+(fresh.length-20)+' more variants.':'');
 const sent=await sendTelegramText(text).catch(()=>false);
 if(sent)for(const v of fresh)db().prepare("INSERT INTO stock_alerts(product_id,size) VALUES (?,?) ON CONFLICT(product_id,size) DO UPDATE SET alerted_at=datetime('now')").run(v.productId,v.size);
 return {sent,count:fresh.length};
}
let sweepStarted=false;
export function startLowStockSweep(){
 if(sweepStarted)return;sweepStarted=true;
 const tick=()=>{void runLowStockAlerts().catch(()=>{});};
 setTimeout(tick,60000);
 setInterval(tick,6*60*60*1000);
}
