'use client';
import {useEffect,useState} from 'react';
import {Star,BadgeCheck,Check,X,Trash2,AlertTriangle} from 'lucide-react';
import {Stars} from '../stars';
type Review={id:string;product_id:string;product_name:string;phone:string;name:string;rating:number;body:string;status:string;verified:number;helpful:number;created_at:string};
type Payload={reviews:Review[];stats:{pending:number;approved:number;rejected:number;average:number};settings:{mode:string}};
export function ReviewsAdmin(){
 const [data,setData]=useState<Payload|null>(null),[filter,setFilter]=useState('pending'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function load(status=filter){try{const r=await fetch('/api/admin/reviews'+(status==='all'?'':'?status='+status),{cache:'no-store'});const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load reviews.');setData(result);}catch(e){setError(e instanceof Error?e.message:'Unable to load reviews.');}}
 useEffect(()=>{load();},[]);
 async function moderate(id:string,action:string){setBusy(true);try{const r=await fetch('/api/admin/reviews',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,action})});const result=await r.json();if(!r.ok)throw new Error(result.error||'Moderation failed.');load();}catch(e){setError(e instanceof Error?e.message:'Moderation failed.');}finally{setBusy(false);}}
 async function saveMode(mode:string){setBusy(true);try{const r=await fetch('/api/admin/reviews',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode})});if(!r.ok)throw new Error('Unable to save the setting.');load();}catch(e){setError(e instanceof Error?e.message:'Unable to save the setting.');}finally{setBusy(false);}}
 if(!data)return <div className="studio-empty">{error||'Loading reviews…'}</div>;
 return <><div className="studio-section-head"><div><h2>Product reviews</h2><p>{data.stats.pending} pending · {data.stats.approved} approved · average {data.stats.average}★</p></div></div>
 {error&&<div className="studio-error" role="alert"><AlertTriangle size={18}/>{error}</div>}
 <section className="studio-card studio-form"><h3>Moderation</h3><label>New reviews<select value={data.settings.mode} disabled={busy} onChange={e=>saveMode(e.target.value)}><option value="verified-auto">Verified buyers publish instantly, others wait for approval (recommended)</option><option value="manual">Everything waits for approval</option><option value="auto">Publish everything instantly</option></select><small>Verified = the phone number matches a delivered order containing that product.</small></label></section>
 <div className="row-actions" style={{margin:'16px 0'}}>{['pending','approved','rejected','all'].map(f=><button key={f} className={filter===f?'studio-primary':'studio-secondary'} onClick={()=>{setFilter(f);load(f);}}>{f.charAt(0).toUpperCase()+f.slice(1)}{f==='pending'&&data.stats.pending?' ('+data.stats.pending+')':''}</button>)}</div>
 {data.reviews.map(r=><section className="studio-card" key={r.id}><div className="low-stock-row"><div><strong>{r.product_name}</strong><small><Stars value={r.rating} size={13}/> {r.name} · {r.phone} · {r.created_at} UTC</small></div>{r.verified===1&&<span className="verified-badge"><BadgeCheck size={14}/> Verified buyer</span>}<span className={'studio-pill '+(r.status==='approved'?'positive':r.status==='pending'?'warning':'')}>{r.status}</span></div>
 <p style={{margin:'10px 0'}}>{r.body}</p>
 <div className="row-actions">{r.status!=='approved'&&<button className="studio-primary" disabled={busy} onClick={()=>moderate(r.id,'approved')}><Check size={15}/> Approve</button>}{r.status!=='rejected'&&<button className="studio-secondary" disabled={busy} onClick={()=>moderate(r.id,'rejected')}><X size={15}/> Reject</button>}<button className="studio-danger" disabled={busy} onClick={()=>{if(confirm('Delete this review permanently?'))moderate(r.id,'delete');}}><Trash2 size={15}/> Delete</button><span className="studio-hint">{r.helpful} helpful vote{r.helpful===1?'':'s'}</span></div></section>)}
 {!data.reviews.length&&<div className="studio-empty">No {filter==='all'?'':filter+' '}reviews.</div>}
 </>;
}
