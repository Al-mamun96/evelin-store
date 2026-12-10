'use client';
import {useEffect,useState,FormEvent} from 'react';
import {UserCog,KeyRound,AlertTriangle,CheckCircle2} from 'lucide-react';
type Staff={id:string;name:string;username:string;role:string;active:number;created_at:string;last_login_at:string};
export function StaffAdmin({actor}:{actor?:{name:string;role:string}}){
 const isOwner=actor?.role==='owner';
 const [staff,setStaff]=useState<Staff[]>([]),[form,setForm]=useState({name:'',username:'',role:'staff',password:''}),[passwords,setPasswords]=useState({current:'',next:''}),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 async function load(){if(!isOwner)return;try{const r=await fetch('/api/admin/staff',{cache:'no-store'});const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load staff.');setStaff(result.staff);}catch(e){setError(e instanceof Error?e.message:'Unable to load staff.');}}
 useEffect(()=>{load();},[]);
 async function call(body:unknown,success:string){setBusy(true);setMessage('');setError('');try{const r=await fetch('/api/admin/staff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw new Error(result.error||'Staff action failed.');if(result.staff)setStaff(result.staff);setMessage(success);return true;}catch(e){setError(e instanceof Error?e.message:'Staff action failed.');return false;}finally{setBusy(false);}}
 return <><div className="studio-section-head"><div><h2>Staff & roles</h2><p>{isOwner?'Give your team their own logins — no more sharing the owner password.':'Your account and password.'}</p></div></div>
 {message&&<div className="studio-success"><CheckCircle2 size={18}/>{message}</div>}{error&&<div className="studio-error" role="alert"><AlertTriangle size={18}/>{error}</div>}
 <section className="studio-card"><h3>Roles</h3><p className="studio-hint"><strong>Owner</strong> — everything, including staff accounts and gateway credentials. <strong>Manager</strong> — runs the shop: dashboard, orders, products, promotions, settings; cannot touch courier/SMS/Meta credentials or staff accounts. <strong>Staff</strong> — order handling: orders, abandoned checkouts, customers, reviews; no prices, profit or settings. Every action is recorded with the staff member's name in the activity log.</p></section>
 {isOwner&&<><section className="studio-card"><h3><UserCog size={18}/> Team members</h3>
 {staff.map(s=><div className="low-stock-row" key={s.id}><div><strong>{s.name}</strong><small>@{s.username} · {s.role} · {s.active?'active':'deactivated'}{s.last_login_at?' · last sign-in '+s.last_login_at+' UTC':''}</small></div>
 <div className="row-actions"><select value={s.role} disabled={busy} onChange={e=>call({action:'update',id:s.id,role:e.target.value},'Role updated.')}><option value="staff">Staff</option><option value="manager">Manager</option></select>
 <button className="studio-secondary" disabled={busy} onClick={()=>{const password=prompt('New password for '+s.name+' (at least 10 characters):');if(password)call({action:'reset-password',id:s.id,password},'Password reset. Share it with '+s.name+' privately.');}}>Reset password</button>
 <button className="studio-secondary" disabled={busy} onClick={()=>call({action:'update',id:s.id,active:!s.active},s.active?'Account deactivated.':'Account activated.')}>{s.active?'Deactivate':'Activate'}</button>
 <button className="studio-danger" disabled={busy} onClick={()=>{if(confirm('Delete '+s.name+' permanently?'))call({action:'delete',id:s.id},'Account deleted.');}}>Delete</button></div></div>)}
 {!staff.length&&<p className="studio-hint">No staff accounts yet. Add your first team member below.</p>}</section>
 <form className="studio-card studio-form" onSubmit={async(e:FormEvent)=>{e.preventDefault();if(await call({action:'create',...form},'Staff account created for '+form.name+'.'))setForm({name:'',username:'',role:'staff',password:''});}}><h3>Add a team member</h3>
 <div className="form-two"><label>Full name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required placeholder="e.g. Rahim Uddin"/></label><label>Username<input value={form.username} onChange={e=>setForm({...form,username:e.target.value.toLowerCase()})} required placeholder="rahim"/></label></div>
 <div className="form-two"><label>Role<select value={form.role} onChange={e=>setForm({...form,role:e.target.value})}><option value="staff">Staff — orders only</option><option value="manager">Manager — runs the shop</option></select></label><label>Temporary password<input value={form.password} onChange={e=>setForm({...form,password:e.target.value})} required placeholder="At least 10 characters"/></label></div>
 <button className="studio-primary" disabled={busy}>Create account</button><p className="studio-hint">Share the username and temporary password privately (in person or WhatsApp). They can change it after signing in.</p></form></>}
 {!isOwner&&<form className="studio-card studio-form" onSubmit={async(e:FormEvent)=>{e.preventDefault();if(await call({action:'change-password',...passwords},'Password changed.'))setPasswords({current:'',next:''});}}><h3><KeyRound size={18}/> Change my password</h3>
 <p className="studio-hint">Signed in as {actor?.name} ({actor?.role}).</p>
 <label>Current password<input type="password" value={passwords.current} onChange={e=>setPasswords({...passwords,current:e.target.value})} required/></label>
 <label>New password<input type="password" value={passwords.next} onChange={e=>setPasswords({...passwords,next:e.target.value})} required placeholder="At least 10 characters"/></label>
 <button className="studio-primary" disabled={busy}>Change password</button></form>}
 </>;
}
