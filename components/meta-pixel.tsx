'use client';
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
declare global{interface Window{fbq?:(...args:unknown[])=>void;_fbq?:unknown;}}
function fbq(...args:unknown[]){if(typeof window!=='undefined'&&window.fbq)window.fbq(...args);}
export function trackViewContent(p:{id:string;name:string;price:number;category:string}){fbq('track','ViewContent',{content_ids:[p.id],content_name:p.name,content_category:p.category,content_type:'product',value:p.price,currency:'BDT'});}
export function trackAddToCart(p:{id:string;name:string;price:number},quantity:number){fbq('track','AddToCart',{content_ids:[p.id],content_name:p.name,content_type:'product',value:p.price*quantity,currency:'BDT',contents:[{id:p.id,quantity}]});}
export function trackInitiateCheckout(value:number,items:{id:string;quantity:number}[]){fbq('track','InitiateCheckout',{value,currency:'BDT',content_type:'product',contents:items.map(i=>({id:i.id,quantity:i.quantity})),num_items:items.reduce((s,i)=>s+i.quantity,0)});}
export function trackPurchase(orderId:string,total:number,items:{id:string;quantity:number;price:number}[]){fbq('track','Purchase',{value:total,currency:'BDT',content_type:'product',contents:items.map(i=>({id:i.id,quantity:i.quantity,item_price:i.price})),num_items:items.reduce((s,i)=>s+i.quantity,0)},{eventID:orderId});}
export function readUtm(){
 try{
  const raw=JSON.parse(localStorage.getItem('evelin-utm')||'{}');
  const cookie=(name:string)=>document.cookie.split('; ').find(c=>c.startsWith(name+'='))?.split('=')[1]||'';
  return {source:raw.source||'',medium:raw.medium||'',campaign:raw.campaign||'',content:raw.content||'',term:raw.term||'',fbclid:raw.fbclid||'',fbp:cookie('_fbp'),fbc:cookie('_fbc'),landingPage:raw.landingPage||''};
 }catch{return {source:'',medium:'',campaign:'',content:'',term:'',fbclid:'',fbp:'',fbc:'',landingPage:''};}
}
export function MetaPixel({pixelId}:{pixelId:string}){
 const pathname=usePathname();
 useEffect(()=>{
  try{
   const params=new URLSearchParams(window.location.search);
   const utm={source:params.get('utm_source')||'',medium:params.get('utm_medium')||'',campaign:params.get('utm_campaign')||'',content:params.get('utm_content')||'',term:params.get('utm_term')||'',fbclid:params.get('fbclid')||'',landingPage:window.location.pathname};
   if(utm.source||utm.campaign||utm.fbclid)localStorage.setItem('evelin-utm',JSON.stringify(utm));
  }catch{}
  if(!pixelId)return;
  if(!window.fbq){
   const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(script);
   const stub=function(...args:unknown[]){const f=stub as unknown as {queue:unknown[][]};f.queue=f.queue||[];f.queue.push(args);};
   window.fbq=stub as (...args:unknown[])=>void;window._fbq=window.fbq;
   window.fbq('init',pixelId);
  }
  window.fbq('track','PageView');
 },[pixelId,pathname]);
 return null;
}
