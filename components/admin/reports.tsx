'use client';
import {useEffect,useState} from 'react';
import {Download,FileSpreadsheet,DatabaseBackup,ShieldAlert,ShieldCheck} from 'lucide-react';
import type {Mutate} from './types';
const REPORTS:{type:string;label:string;detail:string}[]=[
 {type:'sales',label:'Sales by day',detail:'Orders, gross, refunds, net revenue and profit per day'},
 {type:'orders',label:'Orders',detail:'Every order with totals, COD due, profit and channel'},
 {type:'products',label:'Product performance',detail:'Units, revenue, profit and return rate per product'},
 {type:'customers',label:'Customers',detail:'Spend, order count and return rate per phone'},
 {type:'cod',label:'COD reconciliation',detail:'Cash to collect vs collected, refunds paid — match with courier payouts'},
 {type:'inventory',label:'Inventory',detail:'Stock, days cover, valuation and reorder suggestions'}
];
export function ReportsCard({range}:{range:number}){
 return <section className="studio-card"><h3><FileSpreadsheet size={18}/> Reports (CSV)</h3><p className="studio-hint">Downloads use the period selected above ({range===0?'all time':range===1?'today':'last '+range+' days'}). Open in Excel or Google Sheets for your own analysis or accountant.</p>
 {REPORTS.map(r=><div className="low-stock-row" key={r.type}><div><strong>{r.label}</strong><small>{r.detail}</small></div><a className="studio-secondary" href={'/api/admin/reports?type='+r.type+'&range='+range}><Download size={15}/> CSV</a></div>)}
 </section>;
}
type BackupStatus={backups:{name:string;createdAt:string;sizeBytes:number;uploads:number}[];latest:{name:string;createdAt:string;sizeBytes:number;uploads:number}|null;ageHours:number|null;settings:{autoBackup:boolean;retention:number}};
function sizeLabel(bytes:number){return bytes>1048576?(bytes/1048576).toFixed(1)+' MB':Math.round(bytes/1024)+' KB';}
export function BackupCard({mutate,busy}:{mutate:Mutate;busy:boolean}){
 const [status,setStatus]=useState<BackupStatus|null>(null),[error,setError]=useState('');
 async function load(){try{const r=await fetch('/api/admin/backup',{cache:'no-store'});const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load backup status.');setStatus(result);}catch(e){setError(e instanceof Error?e.message:'Unable to load backup status.');}}
 useEffect(()=>{load();},[]);
 if(error)return <section className="studio-card"><h3><DatabaseBackup size={18}/> Backups</h3><p className="studio-hint">{error} (Owner only.)</p></section>;
 if(!status)return <section className="studio-card"><h3><DatabaseBackup size={18}/> Backups</h3><p className="studio-hint">Loading backup status…</p></section>;
 const healthy=status.ageHours!==null&&status.ageHours<48;
 return <section className="studio-card studio-form"><h3><DatabaseBackup size={18}/> Backups</h3>
 {status.latest?<p className="studio-hint">{healthy?<ShieldCheck size={15}/>:<ShieldAlert size={15}/>} Last backup {status.ageHours!==null&&status.ageHours<1?'under an hour':status.ageHours+' hours'} ago · {sizeLabel(status.latest.sizeBytes)} · {status.latest.uploads} photos included. {healthy?'Your store data is protected.':'Take a fresh backup now.'}</p>:<p className="studio-error"><ShieldAlert size={16}/> No backup yet. Take one now — it protects every order, product and photo.</p>}
 <div className="row-actions"><button type="button" className="studio-primary" disabled={busy} onClick={async()=>{const result=await mutate('/api/admin/backup',{},'POST','Backup saved.');if(result)load();}}>Back up now</button>{status.latest&&<a className="studio-secondary" href={'/api/admin/backup?download='+status.latest.name}><Download size={15}/> Download database copy</a>}</div>
 <div className="form-two"><label className="check-label"><input type="checkbox" checked={status.settings.autoBackup} onChange={async e=>{await mutate('/api/admin/backup',{autoBackup:e.target.checked,retention:status.settings.retention},'PUT','Backup setting saved.');load();}}/> Automatic daily backup</label><label>Keep last<select value={status.settings.retention} onChange={async e=>{await mutate('/api/admin/backup',{autoBackup:status.settings.autoBackup,retention:Number(e.target.value)},'PUT','Retention saved.');load();}}><option value={3}>3 backups</option><option value={7}>7 backups</option><option value={14}>14 backups</option><option value={30}>30 backups</option></select></label></div>
 {status.backups.length>0&&<>{status.backups.slice(0,7).map(b=><div className="low-stock-row" key={b.name}><div><strong>{new Date(b.createdAt).toLocaleString('en-GB',{timeZone:'Asia/Dhaka'})}</strong><small>{sizeLabel(b.sizeBytes)} · {b.uploads} photos</small></div><a className="studio-secondary" href={'/api/admin/backup?download='+b.name}><Download size={14}/></a></div>)}</>}
 <p className="studio-hint">To restore: stop the app, replace the data volume contents with a backup folder (database + uploads), then start again. Keep your encryption key stored separately — backups cannot unlock courier/SMS secrets without it. Download a copy to your own drive weekly for off-site safety.</p>
 </section>;
}
