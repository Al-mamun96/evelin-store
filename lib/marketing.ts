import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
import {encryptSecret,decryptSecret,hashForMeta} from './crypto.ts';
import type {Order} from './orders.ts';
export type MarketingSettings={pixelId:string;capiConfigured:boolean;testEventCode:string;browserPixel:boolean;capi:boolean;purchaseOnDelivery:boolean};
export type TrackingContext={ip?:string;userAgent?:string;fbp?:string;fbc?:string;eventSourceUrl?:string};
type Stored={pixelId:string;capiToken:string;testEventCode:string;browserPixel:boolean;capi:boolean;purchaseOnDelivery:boolean};
const DEFAULTS:Stored={pixelId:'',capiToken:'',testEventCode:'',browserPixel:true,capi:true,purchaseOnDelivery:false};
function stored():Stored{
 const row=db().prepare("SELECT value FROM settings WHERE key='marketing'").get();
 if(!row)return {...DEFAULTS};
 try{return {...DEFAULTS,...JSON.parse(String(row.value))};}catch{return {...DEFAULTS};}
}
export function getMarketingSettings():MarketingSettings{
 const s=stored();
 return {pixelId:s.pixelId,capiConfigured:!!s.capiToken,testEventCode:s.testEventCode,browserPixel:s.browserPixel,capi:s.capi,purchaseOnDelivery:s.purchaseOnDelivery};
}
export function saveMarketingSettings(raw:unknown){
 const input=z.object({pixelId:z.string().trim().regex(/^\d{5,30}$/,'Pixel ID must be numbers only.').or(z.literal('')),capiToken:z.string().trim().max(1000).optional(),clearToken:z.boolean().optional(),testEventCode:z.string().trim().max(60).default(''),browserPixel:z.boolean(),capi:z.boolean(),purchaseOnDelivery:z.boolean()}).parse(raw);
 return transaction(()=>{
  const old=stored();
  const next:Stored={pixelId:input.pixelId,capiToken:input.clearToken?'':input.capiToken?encryptSecret(input.capiToken):old.capiToken,testEventCode:input.testEventCode,browserPixel:input.browserPixel,capi:input.capi,purchaseOnDelivery:input.purchaseOnDelivery};
  db().prepare("INSERT INTO settings(key,value) VALUES ('marketing',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(next));
  audit('Marketing settings updated','Meta Pixel');
  return getMarketingSettings();
 });
}
function capiToken(){const s=stored();if(!s.capiToken)return '';try{return decryptSecret(s.capiToken);}catch{return '';}}
export function buildPurchaseEvent(order:Order,context:TrackingContext={}){
 const phone='880'+order.phone.replace(/^\+?88/,'').replace(/^0/,'');
 const [firstName,...rest]=order.customer.trim().split(/\s+/);
 const userData:Record<string,unknown>={ph:[hashForMeta(phone)],external_id:[hashForMeta(phone)]};
 if(firstName)userData.fn=[hashForMeta(firstName)];
 if(rest.length)userData.ln=[hashForMeta(rest.join(' '))];
 if(context.ip)userData.client_ip_address=context.ip;
 if(context.userAgent)userData.client_user_agent=context.userAgent;
 if(context.fbp)userData.fbp=context.fbp;
 if(context.fbc)userData.fbc=context.fbc;
 return {
  event_name:'Purchase',
  event_time:Math.floor(Date.now()/1000),
  event_id:order.id,
  action_source:'website',
  event_source_url:context.eventSourceUrl||'',
  user_data:userData,
  custom_data:{currency:'BDT',value:order.total,order_id:order.id,content_type:'product',contents:order.items.map(i=>({id:i.id,quantity:i.quantity,item_price:i.price})),num_items:order.items.reduce((s,i)=>s+i.quantity,0)}
 };
}
export async function sendCapiPurchase(order:Order,context:TrackingContext={}){
 const s=stored(),token=capiToken();
 if(!s.capi||!s.pixelId||!token)return {sent:false,reason:'not-configured'};
 const payload:Record<string,unknown>={data:[buildPurchaseEvent(order,context)]};
 if(s.testEventCode)payload.test_event_code=s.testEventCode;
 const response=await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(s.pixelId)}/events?access_token=${encodeURIComponent(token)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000),cache:'no-store'});
 const result=await response.json().catch(()=>({})) as {events_received?:number;error?:{message?:string}};
 if(!response.ok||result.error)throw new Error(result.error?.message||'Meta rejected the conversion event.');
 return {sent:true,eventsReceived:result.events_received||0};
}
export async function firePurchaseForOrder(order:Order,context:TrackingContext={},phase:'order'|'delivered'='order'){
 const s=stored();
 if(phase==='order'&&s.purchaseOnDelivery)return {sent:false,reason:'waiting-for-delivery'};
 if(phase==='delivered'&&!s.purchaseOnDelivery)return {sent:false,reason:'already-sent-at-order'};
 try{return await sendCapiPurchase(order,context);}catch(error){try{audit('Meta CAPI failed',order.id,error instanceof Error?error.message:'Unknown error');}catch{}return {sent:false,reason:'error'};}
}
export function channelLabel(order:Order){
 if(order.source==='Admin')return 'Manual order';
 const source=(order.utm?.source||'').toLowerCase();
 if(['facebook','instagram','meta','fb','ig'].includes(source))return 'Meta';
 if(source==='google')return 'Google';
 if(source==='tiktok')return 'TikTok';
 if(source)return source.charAt(0).toUpperCase()+source.slice(1);
 if(order.utm?.fbclid)return 'Meta';
 return 'Direct / organic';
}
