import {db} from './db.ts';
import {returnsInWindow} from './returns.ts';
function channelOf(o:OrderRow){
 if(o.source==='Admin')return 'Manual order';
 let utm:{source?:string;fbclid?:string}={};try{utm=JSON.parse(o.utm||'{}');}catch{}
 const source=(utm.source||'').toLowerCase();
 if(['facebook','instagram','meta','fb','ig'].includes(source)||utm.fbclid)return 'Meta';
 if(source==='google')return 'Google';
 if(source==='tiktok')return 'TikTok';
 if(source)return source.charAt(0).toUpperCase()+source.slice(1);
 return 'Direct / organic';
}
export type AnalyticsRange=1|7|30|0;
export type DayPoint={label:string;orders:number;revenue:number};
export type Analytics={
 range:AnalyticsRange;
 totals:{orders:number;delivered:number;cancelled:number;pending:number;revenue:number;aov:number;returnRate:number;codPending:number;codCollected:number;newCustomers:number;repeatCustomers:number;unitsSold:number;cogs:number;grossProfit:number;margin:number;hasCosts:boolean;advances:number;returnedValue:number;deliveryCollected:number;refunds:number;netRevenue:number};
 previous:{orders:number;revenue:number}|null;
 daily:DayPoint[];
 funnel:{status:string;count:number}[];
 topProducts:{name:string;quantity:number;revenue:number;profit:number}[];
 topSizes:{size:string;quantity:number}[];
 courier:{group:string;count:number}[];
 zones:{zone:string;orders:number;revenue:number}[];
 returnReasons:{reason:string;count:number}[];
 sources:{channel:string;orders:number;revenue:number}[];
 campaigns:{campaign:string;orders:number;revenue:number}[];
};
type OrderRow={id:string;status:string;total:number;subtotal:number;discount:number;delivery:number;advance:number;phone:string;items:string;zone_label:string;created_at:string;source:string;utm:string};
const DHAKA_OFFSET_MS=6*60*60*1000;
function dhakaDayStart(daysAgo:number,now=new Date()){
 const dhaka=new Date(now.getTime()+DHAKA_OFFSET_MS);
 dhaka.setUTCHours(0,0,0,0);
 return new Date(dhaka.getTime()-daysAgo*86400000-DHAKA_OFFSET_MS);
}
function stamp(date:Date){return date.toISOString().slice(0,19).replace('T',' ');}
function dhakaLabel(date:Date){return new Date(date.getTime()+DHAKA_OFFSET_MS).toISOString().slice(5,10);}
function ordersBetween(from:string|null,to:string|null):OrderRow[]{
 const where:string[]=[],params:string[]=[];
 if(from){where.push('created_at>=?');params.push(from);}
 if(to){where.push('created_at<?');params.push(to);}
 return db().prepare('SELECT id,status,total,subtotal,discount,delivery,advance,phone,items,zone_label,created_at,source,utm FROM orders'+(where.length?' WHERE '+where.join(' AND '):'')).all(...params) as unknown as OrderRow[];
}
function courierGroup(status:string|null){
 if(status==='delivered')return 'Delivered';
 if(status==='cancelled'||status==='partial_delivered')return 'Returned / cancelled';
 if(!status)return 'In review';
 return 'On the way';
}
export function analytics(range:AnalyticsRange):Analytics{
 const now=new Date();
 const start=range===0?null:dhakaDayStart(range-1,now);
 const startStamp=start?stamp(start):null;
 const orders=ordersBetween(startStamp,null);
 const delivered=orders.filter(o=>o.status==='Delivered'||o.status==='Returned');
 const revenue=delivered.reduce((s,o)=>s+o.total,0);
 const courierRows=db().prepare("SELECT c.state,c.delivery_status,o.status,o.total,o.advance,o.created_at FROM courier c JOIN orders o ON o.id=c.order_id").all() as unknown as {state:string;delivery_status:string|null;status:string;total:number;advance:number;created_at:string}[];
 const inWindow=(created:string)=>!startStamp||created>=startStamp;
 const returned=courierRows.filter(c=>inWindow(c.created_at)&&(c.delivery_status==='cancelled'||c.delivery_status==='partial_delivered'||(c.state==='booked'&&c.status==='Cancelled'))).length;
 const windowReturns=returnsInWindow(startStamp);
 const refunds=windowReturns.reduce((s,r)=>s+r.refund_total,0);
 const deliveredIds=new Set(delivered.map(o=>o.id));
 const orderReturns=returnsInWindow(null).filter(r=>deliveredIds.has(r.order_id));
 const returnedFromDelivered=new Set(orderReturns.map(r=>r.order_id)).size;
 const codPending=courierRows.filter(c=>c.state==='booked'&&!['Delivered','Cancelled'].includes(c.status)).reduce((s,c)=>s+(c.total-c.advance),0);
 const firstSeen=new Map<string,string>();
 for(const row of db().prepare('SELECT phone,MIN(created_at) AS first_at FROM orders GROUP BY phone').all() as unknown as {phone:string;first_at:string}[])firstSeen.set(row.phone,row.first_at);
 const windowPhones=new Set(orders.map(o=>o.phone));
 const newCustomers=[...windowPhones].filter(phone=>inWindow(firstSeen.get(phone)||'')).length;
 const productMap=new Map<string,{quantity:number;revenue:number;profit:number}>(),sizeMap=new Map<string,number>(),costOf=new Map<string,number>(),nameOf=new Map<string,string>();
 let unitsSold=0,cogs=0,goodsRevenue=0;
 for(const order of delivered){
  goodsRevenue+=order.subtotal-order.discount;
  for(const item of JSON.parse(order.items) as {id:string;name:string;size:string;quantity:number;price:number;cost?:number}[]){
   const cost=(item.cost??0)*item.quantity;cogs+=cost;costOf.set(item.id+':'+item.size,item.cost??0);nameOf.set(item.id+':'+item.size,item.name);
   const entry=productMap.get(item.name)||{quantity:0,revenue:0,profit:0};entry.quantity+=item.quantity;entry.revenue+=item.price*item.quantity;entry.profit+=item.price*item.quantity-cost;productMap.set(item.name,entry);
   sizeMap.set(item.size,(sizeMap.get(item.size)||0)+item.quantity);unitsSold+=item.quantity;
  }
 }
 for(const ret of orderReturns){
  for(const item of ret.items){
   const key=item.id+':'+item.size,cost=(costOf.get(key)||0)*item.quantity,goods=item.price*item.quantity;
   goodsRevenue-=goods;unitsSold-=item.quantity;
   if(ret.condition==='resellable')cogs-=cost;
   const entry=productMap.get(nameOf.get(key)||'');
   if(entry){entry.quantity-=item.quantity;entry.revenue-=goods;entry.profit-=ret.condition==='resellable'?goods-cost:goods;}
   sizeMap.set(item.size,(sizeMap.get(item.size)||0)-item.quantity);
  }
 }
 const grossProfit=goodsRevenue-cogs;
 const returnedOrders=courierRows.filter(c=>inWindow(c.created_at)&&(c.delivery_status==='cancelled'||c.delivery_status==='partial_delivered'||(c.state==='booked'&&c.status==='Cancelled')));
 const daily:DayPoint[]=[];
 if(range===1){
  const today=dhakaDayStart(0,now);
  for(let block=0;block<8;block++){
   const from=new Date(today.getTime()+block*3*3600000),to=new Date(from.getTime()+3*3600000);
   const inBlock=orders.filter(o=>o.created_at>=stamp(from)&&o.created_at<stamp(to));
   daily.push({label:String(block*3).padStart(2,'0')+':00',orders:inBlock.length,revenue:inBlock.filter(o=>o.status==='Delivered'||o.status==='Returned').reduce((s,o)=>s+o.total,0)});
  }
 }else{
  const days=range===0?30:range;
  for(let offset=days-1;offset>=0;offset--){
   const from=dhakaDayStart(offset,now),to=dhakaDayStart(offset-1,now);
   const inDay=orders.filter(o=>o.created_at>=stamp(from)&&o.created_at<stamp(to));
   daily.push({label:dhakaLabel(from),orders:inDay.length,revenue:inDay.filter(o=>o.status==='Delivered'||o.status==='Returned').reduce((s,o)=>s+o.total,0)});
  }
 }
 const zoneMap=new Map<string,{orders:number;revenue:number}>();
 for(const order of orders){const entry=zoneMap.get(order.zone_label||'Unknown')||{orders:0,revenue:0};entry.orders++;if(order.status==='Delivered'||order.status==='Returned')entry.revenue+=order.total;zoneMap.set(order.zone_label||'Unknown',entry);}
 const courierMap=new Map<string,number>();
 for(const row of courierRows.filter(c=>c.state==='booked'))courierMap.set(courierGroup(row.delivery_status),(courierMap.get(courierGroup(row.delivery_status))||0)+1);
 let previous:Analytics['previous']=null;
 if(range>0&&start){
  const prevOrders=ordersBetween(stamp(new Date(start.getTime()-range*86400000)),startStamp);
  previous={orders:prevOrders.length,revenue:prevOrders.filter(o=>o.status==='Delivered'||o.status==='Returned').reduce((s,o)=>s+o.total,0)};
 }
 return {
  range,
  totals:{
   orders:orders.length,
   delivered:delivered.length,
   cancelled:orders.filter(o=>o.status==='Cancelled').length,
   pending:orders.filter(o=>o.status==='Pending').length,
   revenue,
   aov:delivered.length?Math.round(revenue/delivered.length):0,
   returnRate:delivered.length+returned?Math.round((returned+returnedFromDelivered)/(delivered.length+returned)*1000)/10:0,
   codPending,
   codCollected:revenue,
   newCustomers,
   repeatCustomers:windowPhones.size-newCustomers,
   unitsSold,
   cogs,
   grossProfit,
   margin:goodsRevenue?Math.round(grossProfit/goodsRevenue*1000)/10:0,
   hasCosts:cogs>0,
   advances:orders.filter(o=>o.status!=='Cancelled').reduce((s,o)=>s+o.advance,0),
   returnedValue:returnedOrders.reduce((s,c)=>s+c.total,0),
   deliveryCollected:delivered.reduce((s,o)=>s+o.delivery,0),
   refunds,
   netRevenue:revenue-refunds
  },
  previous,
  daily,
  funnel:['Pending','Confirmed','Shipped','Delivered','Returned','Cancelled'].map(status=>({status,count:orders.filter(o=>o.status===status).length})),
  topProducts:[...productMap.entries()].map(([name,v])=>({name,...v})).sort((a,b)=>b.revenue-a.revenue).slice(0,5),
  topSizes:[...sizeMap.entries()].map(([size,quantity])=>({size,quantity})).sort((a,b)=>b.quantity-a.quantity).slice(0,5),
  courier:['Delivered','On the way','In review','Returned / cancelled'].map(group=>({group,count:courierMap.get(group)||0})),
  zones:[...zoneMap.entries()].map(([zone,v])=>({zone,...v})).sort((a,b)=>b.orders-a.orders).slice(0,5),
  returnReasons:[...windowReturns.reduce((map,r)=>map.set(r.reason,(map.get(r.reason)||0)+1),new Map<string,number>()).entries()].map(([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count).slice(0,5),
  sources:[...orders.reduce((map,o)=>{const channel=channelOf(o);const entry=map.get(channel)||{orders:0,revenue:0};entry.orders++;if(o.status==='Delivered'||o.status==='Returned')entry.revenue+=o.total;return map.set(channel,entry);},new Map<string,{orders:number;revenue:number}>()).entries()].map(([channel,v])=>({channel,...v})).sort((a,b)=>b.orders-a.orders),
  campaigns:[...orders.reduce((map,o)=>{let campaign='';try{campaign=JSON.parse(o.utm||'{}').campaign||'';}catch{}if(!campaign)return map;const entry=map.get(campaign)||{orders:0,revenue:0};entry.orders++;if(o.status==='Delivered'||o.status==='Returned')entry.revenue+=o.total;return map.set(campaign,entry);},new Map<string,{orders:number;revenue:number}>()).entries()].map(([campaign,v])=>({campaign,...v})).sort((a,b)=>b.orders-a.orders).slice(0,5)
 };
}
