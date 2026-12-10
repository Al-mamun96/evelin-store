'use client';
import {useEffect,useState} from 'react';
import {AlertTriangle,PackageCheck,TrendingDown,Wallet} from 'lucide-react';
import {money} from '@/lib/catalog';
import type {AdminData,Mutate,Stock} from './types';
type Variant={productId:string;sku:string;name:string;color:string;size:string;stock:number;reorderAt:number;price:number;costPrice:number;sold30:number;sold90:number;dailyRate:number;daysCover:number|null;lastSaleAt:string;valueAtCost:number;valueAtRetail:number;status:string;suggestedQty:number};
type Insights={variants:Variant[];reorderList:Variant[];deadList:Variant[];totals:{units:number;valueAtCost:number;valueAtRetail:number;lowCount:number;outCount:number;deadCount:number;deadValue:number;reorderCost:number};settings:{telegramAlerts:boolean;deadStockDays:number};defaultReorder:number};
export function StockManager({data,mutate,busy}:{data:AdminData;mutate:Mutate;busy:boolean}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<'all'|'low'|'reorder'|'dead'>('all'),[selected,setSelected]=useState<Stock|null>(null),[insights,setInsights]=useState<Insights|null>(null),[error,setError]=useState('');
 async function load(){try{const r=await fetch('/api/admin/inventory',{cache:'no-store'});const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load stock insights.');setInsights(result);}catch(e){setError(e instanceof Error?e.message:'Unable to load stock insights.');}}
 useEffect(()=>{load();},[data.inventory]);
 const variants=(insights?.variants||[]).filter(v=>{
  const matches=[v.name,v.color,v.size,v.sku].join(' ').toLowerCase().includes(query.toLowerCase());
  if(!matches)return false;
  if(filter==='low')return v.status==='low'||v.status==='out';
  if(filter==='reorder')return v.suggestedQty>0;
  if(filter==='dead')return v.status==='dead';
  return true;
 });
 async function saveReorder(v:Variant,value:string){
  const reorderAt=value.trim()===''?null:Number(value);
  if(reorderAt!==null&&(!Number.isInteger(reorderAt)||reorderAt<0))return;
  await mutate('/api/admin/inventory',{action:'reorder-point',productId:v.productId,size:v.size,reorderAt},'PUT','Reorder point saved.');
  load();
 }
 return <><div className="studio-section-head"><div><h2>Stock management</h2><p>Available stock is ready to sell. Orders reserve stock automatically.</p></div></div>
 {error&&<div className="studio-error" role="alert"><AlertTriangle size={18}/>{error}</div>}
 {insights&&<><div className="kpi-grid">
 <div className="kpi-card"><span><Wallet size={15}/> Stock value (cost)</span><strong>{money(insights.totals.valueAtCost)}</strong><small>{insights.totals.units} units · {money(insights.totals.valueAtRetail)} at retail</small></div>
 <div className="kpi-card"><span><AlertTriangle size={15}/> Needs attention</span><strong>{insights.totals.outCount} out · {insights.totals.lowCount} low</strong><small>Reorder budget ≈ {money(insights.totals.reorderCost)}</small></div>
 <div className="kpi-card"><span><TrendingDown size={15}/> Dead stock</span><strong>{insights.totals.deadCount} variants</strong><small>{money(insights.totals.deadValue)} tied up · no sale in {insights.settings.deadStockDays}+ days</small></div>
 <div className="kpi-card"><span><PackageCheck size={15}/> Reorder list</span><strong>{insights.reorderList.length} variants</strong><small>Suggested quantities cover ~30 days of sales</small></div>
 </div>
 <section className="studio-card studio-form"><h3>Alerts</h3><div className="form-two"><label className="check-label"><input type="checkbox" checked={insights.settings.telegramAlerts} onChange={async e=>{await mutate('/api/admin/inventory',{telegramAlerts:e.target.checked,deadStockDays:insights.settings.deadStockDays},'PUT','Alert setting saved.');load();}}/> Telegram low-stock alerts (checked every 6 hours)</label><label>Dead-stock window<select value={insights.settings.deadStockDays} onChange={async e=>{await mutate('/api/admin/inventory',{telegramAlerts:insights.settings.telegramAlerts,deadStockDays:Number(e.target.value)},'PUT','Dead-stock window saved.');load();}}><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option><option value={180}>180 days</option></select></label></div><p className="studio-hint">Default reorder point: {insights.defaultReorder} (Store settings → low-stock threshold). Set a per-size override in the table; clear it to return to the default.</p></section>
 </>}
 <div className="row-actions" style={{margin:'16px 0'}}>{(['all','low','reorder','dead'] as const).map(f=><button key={f} className={filter===f?'studio-primary':'studio-secondary'} onClick={()=>setFilter(f)}>{f==='all'?'All stock':f==='low'?'Low & out':f==='reorder'?'Reorder list':'Dead stock'}</button>)}</div>
 <input className="studio-wide-search" aria-label="Search stock" placeholder="Search product, SKU, colour or size" value={query} onChange={e=>setQuery(e.target.value)}/>
 {selected&&<form className="studio-card studio-form stock-adjust" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);if(await mutate('/api/admin/inventory',{id:selected.product_id,size:selected.size,expectedStock:selected.stock,stock:Number(f.get('stock')),reason:f.get('reason')},'PATCH','Stock updated and recorded in history.')){setSelected(null);load();}}}><h3>Adjust stock · {data.products.find(p=>p.id===selected.product_id)?.name} / {selected.size}</h3><div className="form-two"><label>New available quantity<input name="stock" type="number" min={0} max={100000} required defaultValue={selected.stock}/></label><label>Reason<input name="reason" required minLength={2} maxLength={200} placeholder="New delivery / damaged / stock count"/></label></div><div className="row-actions"><button disabled={busy} className="studio-primary">Save stock</button><button type="button" className="studio-secondary" onClick={()=>setSelected(null)}>Cancel</button></div></form>}
 <div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Product</th><th>Size</th><th>Stock</th><th>Reorder at</th><th>Sold 30d</th><th>Days cover</th><th>Value (cost)</th><th>Status</th><th>Action</th></tr></thead><tbody>
 {variants.map(v=><tr key={v.productId+v.size}><td><strong>{v.name}</strong><small>{v.sku?v.sku+' · ':''}{v.color}{v.suggestedQty>0?' · reorder '+v.suggestedQty:''}</small></td><td>{v.size}</td><td>{v.stock}</td><td><input className="reorder-input" type="number" min={0} defaultValue={v.reorderAt} key={v.reorderAt} aria-label={'Reorder point for '+v.name+' '+v.size} onBlur={e=>{if(Number(e.target.value)!==v.reorderAt)saveReorder(v,e.target.value);}}/></td><td>{v.sold30}</td><td>{v.daysCover===null?'—':v.daysCover+'d'}</td><td>{money(v.valueAtCost)}</td><td><span className={'studio-pill '+(v.status==='ok'?'positive':'warning')}>{v.status==='out'?'Out of stock':v.status==='low'?'Low stock':v.status==='dead'?'Dead stock':'In stock'}</span></td><td><button className="studio-secondary" onClick={()=>setSelected({product_id:v.productId,size:v.size,stock:v.stock})}>Adjust</button></td></tr>)}
 </tbody></table></div>
 {!variants.length&&<div className="studio-empty">{insights?'Nothing in this view.':'Loading stock insights…'}</div>}
 {filter==='dead'&&insights&&insights.deadList.length>0&&<p className="studio-hint">Dead stock ties up {money(insights.totals.deadValue)} at cost. Consider a sale price (Promotions → compare-at pricing) or a coupon to clear it before Eid buying.</p>}
 <div className="studio-card"><h3>Recent stock history</h3><p className="studio-hint">Order reservations, returns and manual adjustments are recorded here.</p><div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Product / size</th><th>Change</th><th>Balance</th><th>Reason</th></tr></thead><tbody>{data.stockLog.slice(0,30).map(l=><tr key={l.id}><td>{data.products.find(p=>p.id===l.product_id)?.name||l.product_id}<small>Size {l.size} · {l.created_at} UTC</small></td><td>{l.delta>0?'+':''}{l.delta}</td><td>{l.balance}</td><td>{l.reason}</td></tr>)}</tbody></table></div>{!data.stockLog.length&&<p className="studio-hint">Stock changes will appear here.</p>}</div></>;
}
