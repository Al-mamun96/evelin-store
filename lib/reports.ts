import {db} from './db.ts';
import {toCsv} from './csv.ts';
import {inventoryInsights} from './inventory-insights.ts';
import {returnsInWindow} from './returns.ts';
export type ReportRange=1|7|30|0;
const DHAKA_OFFSET_MS=6*60*60*1000;
function dhakaDayStart(daysAgo:number,now=new Date()){
 const dhaka=new Date(now.getTime()+DHAKA_OFFSET_MS);
 dhaka.setUTCHours(0,0,0,0);
 return new Date(dhaka.getTime()-daysAgo*86400000-DHAKA_OFFSET_MS);
}
function stamp(date:Date){return date.toISOString().slice(0,19).replace('T',' ');}
function dhakaDate(utc:string){return new Date(new Date(utc.replace(' ','T')+'Z').getTime()+DHAKA_OFFSET_MS).toISOString().slice(0,10);}
function windowFor(range:ReportRange){
 if(range===0)return {from:null as string|null,to:null as string|null};
 return {from:stamp(dhakaDayStart(range-1)),to:stamp(dhakaDayStart(-1))};
}
type Row={id:string;customer:string;phone:string;zone_label:string;zone:string;status:string;subtotal:number;discount:number;delivery:number;advance:number;total:number;items:string;source:string;utm:string;created_at:string};
function ordersIn(range:ReportRange):Row[]{
 const {from,to}=windowFor(range);
 const where:string[]=[],params:string[]=[];
 if(from){where.push('created_at>=?');params.push(from);}
 if(to){where.push('created_at<?');params.push(to);}
 return db().prepare('SELECT id,customer,phone,zone_label,zone,status,subtotal,discount,delivery,advance,total,items,source,utm,created_at FROM orders'+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY created_at').all(...params) as unknown as Row[];
}
type Item={id:string;name:string;size:string;quantity:number;price:number;cost?:number;sku?:string};
function itemsOf(row:Row):Item[]{try{return JSON.parse(row.items);}catch{return[];}}
function channelOf(row:Row){
 if(row.source==='Admin')return 'Manual order';
 let utm:{source?:string;fbclid?:string;campaign?:string}={};try{utm=JSON.parse(row.utm||'{}');}catch{}
 const source=(utm.source||'').toLowerCase();
 if(['facebook','instagram','meta','fb','ig'].includes(source)||utm.fbclid)return 'Meta';
 if(source==='google')return 'Google';
 if(source==='tiktok')return 'TikTok';
 if(source)return source.charAt(0).toUpperCase()+source.slice(1);
 return 'Direct / organic';
}
function campaignOf(row:Row){try{return JSON.parse(row.utm||'{}').campaign||'';}catch{return '';}}
export function salesReport(range:ReportRange){
 const orders=ordersIn(range);
 const {from,to}=windowFor(range);
 const refunds=returnsInWindow(from).filter(r=>!to||r.created_at<to);
 const refundByDay=new Map<string,number>();
 for(const r of refunds)refundByDay.set(dhakaDate(r.created_at),(refundByDay.get(dhakaDate(r.created_at))||0)+r.refund_total);
 const days=new Map<string,{orders:number;delivered:number;gross:number;discounts:number;delivery:number;cogs:number}>();
 for(const o of orders){
  const day=dhakaDate(o.created_at);
  const entry=days.get(day)||{orders:0,delivered:0,gross:0,discounts:0,delivery:0,cogs:0};
  entry.orders++;
  if(o.status==='Delivered'||o.status==='Returned'){
   entry.delivered++;
   entry.gross+=o.subtotal;entry.discounts+=o.discount;entry.delivery+=o.delivery;
   entry.cogs+=itemsOf(o).reduce((s,i)=>s+(i.cost||0)*i.quantity,0);
  }
  days.set(day,entry);
 }
 const rows:unknown[][]=[['date','orders','delivered','gross_sales_bdt','discounts_bdt','delivery_collected_bdt','refunds_bdt','net_revenue_bdt','cogs_bdt','gross_profit_bdt']];
 for(const day of [...days.keys()].sort()){
  const d=days.get(day)!,refund=refundByDay.get(day)||0;
  const net=d.gross-d.discounts+d.delivery-refund;
  rows.push([day,d.orders,d.delivered,d.gross,d.discounts,d.delivery,refund,net,d.cogs,net-d.delivery-d.cogs]);
 }
 return toCsv(rows);
}
export function ordersReport(range:ReportRange){
 const orders=ordersIn(range);
 const courier=new Map((db().prepare('SELECT order_id,delivery_status,consignment_id FROM courier').all() as unknown as {order_id:string;delivery_status:string;consignment_id:string}[]).map(c=>[c.order_id,c]));
 const rows:unknown[][]=[['order_id','date','customer','phone','zone','status','items','subtotal_bdt','discount_bdt','delivery_bdt','advance_bdt','total_bdt','cod_due_bdt','cost_bdt','profit_bdt','channel','campaign','courier_status','consignment']];
 for(const o of orders){
  const items=itemsOf(o),cost=items.reduce((s,i)=>s+(i.cost||0)*i.quantity,0);
  const c=courier.get(o.id);
  rows.push([o.id,dhakaDate(o.created_at),o.customer,o.phone,o.zone_label||o.zone,o.status,items.reduce((s,i)=>s+i.quantity,0),o.subtotal,o.discount,o.delivery,o.advance,o.total,['Delivered','Returned'].includes(o.status)?0:o.total-o.advance,cost,o.subtotal-o.discount-cost,channelOf(o),campaignOf(o),c?.delivery_status||'',c?.consignment_id||'']);
 }
 return toCsv(rows);
}
export function productsReport(range:ReportRange){
 const orders=ordersIn(range).filter(o=>o.status!=='Cancelled');
 const {from,to}=windowFor(range);
 const returnedQty=new Map<string,number>();
 for(const r of returnsInWindow(from).filter(r=>!to||r.created_at<to))for(const item of r.items)returnedQty.set(item.id,(returnedQty.get(item.id)||0)+item.quantity);
 const map=new Map<string,{sku:string;name:string;units:number;revenue:number;cost:number}>();
 for(const o of orders)for(const i of itemsOf(o)){
  const entry=map.get(i.id)||{sku:i.sku||'',name:i.name,units:0,revenue:0,cost:0};
  entry.units+=i.quantity;entry.revenue+=i.price*i.quantity;entry.cost+=(i.cost||0)*i.quantity;
  map.set(i.id,entry);
 }
 const rows:unknown[][]=[['sku','product','units_sold','revenue_bdt','cost_bdt','profit_bdt','units_returned','return_rate_pct']];
 for(const [id,p] of [...map.entries()].sort((a,b)=>b[1].revenue-a[1].revenue)){
  const returned=returnedQty.get(id)||0;
  rows.push([p.sku,p.name,p.units,p.revenue,p.cost,p.revenue-p.cost,returned,p.units?Math.round(returned/p.units*1000)/10:0]);
 }
 return toCsv(rows);
}
export function customersReport(range:ReportRange){
 const orders=ordersIn(range);
 const map=new Map<string,{name:string;orders:number;delivered:number;returned:number;spent:number;last:string}>();
 for(const o of orders){
  const entry=map.get(o.phone)||{name:o.customer,orders:0,delivered:0,returned:0,spent:0,last:''};
  entry.orders++;entry.name=o.customer;
  if(o.status==='Delivered'){entry.delivered++;entry.spent+=o.total;}
  if(o.status==='Returned'||o.status==='Cancelled')entry.returned++;
  if(o.created_at>entry.last)entry.last=o.created_at;
  map.set(o.phone,entry);
 }
 const rows:unknown[][]=[['phone','name','orders','delivered','returned_or_cancelled','return_rate_pct','total_spent_bdt','last_order']];
 for(const [phone,c] of [...map.entries()].sort((a,b)=>b[1].spent-a[1].spent))rows.push([phone,c.name,c.orders,c.delivered,c.returned,c.orders?Math.round(c.returned/c.orders*1000)/10:0,c.spent,dhakaDate(c.last)]);
 return toCsv(rows);
}
export function codReport(range:ReportRange){
 const orders=ordersIn(range).filter(o=>o.status!=='Cancelled');
 const courier=new Map((db().prepare('SELECT order_id,delivery_status,consignment_id FROM courier').all() as unknown as {order_id:string;delivery_status:string;consignment_id:string}[]).map(c=>[c.order_id,c]));
 const {from,to}=windowFor(range);
 const refundByOrder=new Map<string,number>();
 for(const r of returnsInWindow(from).filter(r=>!to||r.created_at<to))if(r.refund_status==='paid')refundByOrder.set(r.order_id,(refundByOrder.get(r.order_id)||0)+r.refund_total);
 const rows:unknown[][]=[['order_id','date','customer','phone','zone','order_status','courier_status','consignment','total_bdt','advance_bdt','cod_to_collect_bdt','collected_bdt','refund_paid_bdt']];
 for(const o of orders){
  const delivered=o.status==='Delivered'||o.status==='Returned';
  const c=courier.get(o.id);
  rows.push([o.id,dhakaDate(o.created_at),o.customer,o.phone,o.zone_label||o.zone,o.status,c?.delivery_status||'',c?.consignment_id||'',o.total,o.advance,o.total-o.advance,delivered?o.total-o.advance:0,refundByOrder.get(o.id)||0]);
 }
 return toCsv(rows);
}
export function inventoryReport(){
 const {variants}=inventoryInsights();
 const rows:unknown[][]=[['sku','product','colour','size','stock','reorder_at','sold_30d','sold_90d','days_cover','price_bdt','cost_bdt','value_at_cost_bdt','value_at_retail_bdt','status','suggested_reorder_qty']];
 for(const v of variants)rows.push([v.sku,v.name,v.color,v.size,v.stock,v.reorderAt,v.sold30,v.sold90,v.daysCover??'',v.price,v.costPrice,v.valueAtCost,v.valueAtRetail,v.status,v.suggestedQty]);
 return toCsv(rows);
}
export const REPORT_TYPES=['sales','orders','products','customers','cod','inventory'] as const;
export type ReportType=typeof REPORT_TYPES[number];
export function buildReport(type:ReportType,range:ReportRange){
 switch(type){
  case 'sales':return salesReport(range);
  case 'orders':return ordersReport(range);
  case 'products':return productsReport(range);
  case 'customers':return customersReport(range);
  case 'cod':return codReport(range);
  case 'inventory':return inventoryReport();
 }
}
