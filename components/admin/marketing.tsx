'use client';
import {useEffect,useState,FormEvent} from 'react';
import {AlertTriangle,CheckCircle2} from 'lucide-react';
import type {Mutate} from './types';
type Settings={pixelId:string;capiConfigured:boolean;testEventCode:string;browserPixel:boolean;capi:boolean;purchaseOnDelivery:boolean};
export function MarketingEditor({mutate,busy}:{mutate:Mutate;busy:boolean}){
 const [settings,setSettings]=useState<Settings|null>(null),[token,setToken]=useState(''),[error,setError]=useState('');
 useEffect(()=>{fetch('/api/admin/marketing',{cache:'no-store'}).then(async r=>{const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load marketing settings.');setSettings(result);}).catch(e=>setError(e instanceof Error?e.message:'Unable to load marketing settings.'));},[]);
 if(!settings)return <div className="studio-empty">{error||'Loading marketing settings…'}</div>;
 async function save(e:FormEvent){e.preventDefault();const result=await mutate('/api/admin/marketing',{...settings,capiToken:token||undefined},'PUT','Marketing settings saved.');if(result?.pixelId!==undefined){setSettings(result);setToken('');}}
 return <><div className="studio-section-head"><div><h2>Marketing</h2><p>Meta Pixel, Conversions API and campaign tracking for your ads.</p></div></div>
 {error&&<div className="studio-error" role="alert"><AlertTriangle size={19}/>{error}</div>}
 <form className="studio-card studio-form" onSubmit={save}><h3>Meta Pixel & Conversions API</h3>
 <label>Pixel ID<input value={settings.pixelId} onChange={e=>setSettings({...settings,pixelId:e.target.value.replace(/\D/g,'')})} placeholder="e.g. 123456789012345"/><small>Meta Events Manager → your dataset → Settings → Pixel ID (শুধু সংখ্যা)।</small></label>
 <label>Conversions API access token<input type="password" value={token} onChange={e=>setToken(e.target.value)} placeholder={settings.capiConfigured?'Token saved — paste a new one to replace':'Paste token'}/><small>Events Manager → Settings → Conversions API → Generate access token. Token encrypted থাকে, কখনো দেখানো হয় না।</small></label>
 {settings.capiConfigured&&<p className="studio-hint"><CheckCircle2 size={15}/> CAPI token configured. <button type="button" className="text-link" onClick={async()=>{const result=await mutate('/api/admin/marketing',{...settings,clearToken:true},'PUT','CAPI token removed.');if(result)setSettings(result);}}>Remove token</button></p>}
 <label>Test event code (optional)<input value={settings.testEventCode} onChange={e=>setSettings({...settings,testEventCode:e.target.value})} placeholder="TEST12345"/><small>Events Manager-এর Test Events ট্যাব থেকে নিন; testing শেষে খালি করে দিন।</small></label>
 <label className="check-label"><input type="checkbox" checked={settings.browserPixel} onChange={e=>setSettings({...settings,browserPixel:e.target.checked})}/> Browser pixel events (PageView, ViewContent, AddToCart, InitiateCheckout, Purchase)</label>
 <label className="check-label"><input type="checkbox" checked={settings.capi} onChange={e=>setSettings({...settings,capi:e.target.checked})}/> Server events (Conversions API) — ad-blocker-proof, deduplicated with the browser pixel</label>
 <label className="check-label"><input type="checkbox" checked={settings.purchaseOnDelivery} onChange={e=>setSettings({...settings,purchaseOnDelivery:e.target.checked})}/> Send Purchase only when the parcel is delivered (recommended for COD — Meta optimizes on real sales, not fake orders)</label>
 <button className="studio-primary" disabled={busy}>Save marketing settings</button>
 <p className="studio-hint">UTM tracking is always on: add <code>?utm_source=facebook&utm_campaign=eid-2026</code> to your ad links and each order shows its source and campaign in Orders and the dashboard.</p></form></>;
}
