'use client';
import {useEffect,useState} from 'react';
import {ShieldAlert,ShieldCheck,RefreshCw,Search} from 'lucide-react';
type CourierResult={courier:string;label:string;stats?:{success:number;cancel:number;total:number;successRatio:number};error?:string;skipped?:string};
export type FraudResult={phone:string;checkedAt:string;fromCache:boolean;results:CourierResult[];totals:{success:number;cancel:number;total:number;successRatio:number};risk:'high'|'watch'|'ok'|'unknown'};
const RISK_LABEL:Record<string,string>={high:'High risk',watch:'Watch',ok:'Looks reliable',unknown:'Not enough history'};
export function FraudPanel({phone,auto=false}:{phone:string;auto?:boolean}){
 const [result,setResult]=useState<FraudResult|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const run=async(force:boolean)=>{setBusy(true);setError('');try{const r=await fetch('/api/admin/fraud-check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,force})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Fraud check failed.');setResult(data);}catch(e){setError(e instanceof Error?e.message:'Fraud check failed.');}setBusy(false);};
 useEffect(()=>{if(auto)void run(false);},[phone]);
 return <div className="courier-order-box"><div><h3><ShieldAlert size={19}/> Courier fraud check</h3>
 {!result&&!busy&&<p className="studio-hint">Check this number's delivery history across Steadfast, Pathao, RedX, Paperfly and Carrybee before confirming.</p>}
 {busy&&<p className="studio-hint">Checking courier panels…</p>}
 {error&&<p className="studio-error">{error}</p>}
 {result&&<><p><span className={'studio-pill '+(result.risk==='high'?'warning':result.risk==='ok'?'positive':'')}>{RISK_LABEL[result.risk]}</span> {result.totals.total>0?<><strong>{result.totals.successRatio}% success</strong> · {result.totals.success} delivered / {result.totals.cancel} cancelled across {result.totals.total} parcels</>:'No courier history found for this number.'}</p>
 <div>{result.results.map(r=><div className="order-line" key={r.courier}><span>{r.label}</span><span>{r.stats?r.stats.total>0?r.stats.successRatio+'% · '+r.stats.success+'/'+r.stats.total+' delivered':'No history':r.skipped||r.error||'—'}</span></div>)}</div>
 <small>Checked {new Date(result.checkedAt).toLocaleString()}{result.fromCache?' · cached':''}. History comes from courier merchant panels; a brand-new customer shows no history, which is not the same as fraud.</small></>}
 </div><div className="row-actions">{!result?<button className="studio-secondary" disabled={busy} onClick={()=>run(false)}><Search size={16}/> Check number</button>:<button className="studio-secondary" disabled={busy} onClick={()=>run(true)}><RefreshCw size={16}/> Recheck</button>}</div></div>;
}
type Settings={enabled:boolean;autoCheck:boolean;alertOnHighRisk:boolean;cacheHours:number;highRiskBelow:number;watchBelow:number;minParcels:number;credentials:Record<string,{user:string;enabled:boolean;configured:boolean}>};
const COURIER_FIELDS:[string,string,string][]=[['steadfast','Steadfast','Merchant email'],['pathao','Pathao','Merchant username'],['redx','RedX','Merchant phone (01…)'],['paperfly','Paperfly','Merchant username'],['carrybee','Carrybee','Merchant phone (01…)']];
export function FraudCheckEditor({mutate,busy}:{mutate:(url:string,body:unknown,method?:string,message?:string)=>Promise<void>;busy:boolean}){
 const [settings,setSettings]=useState<Settings|null>(null);const [passwords,setPasswords]=useState<Record<string,string>>({});const [error,setError]=useState('');const [testPhone,setTestPhone]=useState('');const [testResult,setTestResult]=useState<FraudResult|null>(null);const [testing,setTesting]=useState(false);
 useEffect(()=>{fetch('/api/admin/fraud-check').then(async r=>{const data=await r.json().catch(()=>null);if(!r.ok)throw new Error(data?.error||'Could not load fraud check settings.');setSettings(data);}).catch(e=>setError(e instanceof Error?e.message:'Could not load fraud check settings.'));},[]);
 if(!settings)return <div className="studio-empty">{error||'Loading fraud check settings…'}</div>;
 const set=(patch:Partial<Settings>)=>setSettings({...settings,...patch});
 const setCred=(c:string,patch:Partial<{user:string;enabled:boolean}>)=>setSettings({...settings,credentials:{...settings.credentials,[c]:{...settings.credentials[c],...patch}}});
 const save=async()=>{const credentials:Record<string,unknown>={};for(const [c] of COURIER_FIELDS)credentials[c]={user:settings.credentials[c].user,enabled:settings.credentials[c].enabled,...(passwords[c]?{password:passwords[c]}:{})};await mutate('/api/admin/fraud-check',{enabled:settings.enabled,autoCheck:settings.autoCheck,alertOnHighRisk:settings.alertOnHighRisk,cacheHours:settings.cacheHours,highRiskBelow:settings.highRiskBelow,watchBelow:settings.watchBelow,minParcels:settings.minParcels,credentials},'PUT','Fraud check settings saved.');setPasswords({});};
 const test=async()=>{setTesting(true);setTestResult(null);try{const r=await fetch('/api/admin/fraud-check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:testPhone,force:true})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Test failed.');setTestResult(data);}catch(e){setError(e instanceof Error?e.message:'Test failed.');}setTesting(false);};
 return <div className="studio-card"><h2><ShieldCheck size={20}/> Courier fraud check</h2>
 <p className="studio-hint">Before you confirm a COD order, see how this phone number behaved with other sellers: delivered vs cancelled parcels across Steadfast, Pathao, RedX, Paperfly and Carrybee. The check logs into each courier's merchant panel with the credentials below — use the same login you use on their websites. Passwords are stored encrypted and never shown again. Courier panels are unofficial endpoints, so a courier redesign can break a check until updated.</p>
 {error&&<p className="studio-error">{error}</p>}
 <div className="studio-form-grid">
 <label className="check-label"><input type="checkbox" checked={settings.enabled} onChange={e=>set({enabled:e.target.checked})}/> Fraud check on</label>
 <label className="check-label"><input type="checkbox" checked={settings.autoCheck} onChange={e=>set({autoCheck:e.target.checked})}/> Auto-check every new website order</label>
 <label className="check-label"><input type="checkbox" checked={settings.alertOnHighRisk} onChange={e=>set({alertOnHighRisk:e.target.checked})}/> Telegram alert for high-risk orders</label>
 <label>Cache results (hours)<input type="number" min={1} max={168} value={settings.cacheHours} onChange={e=>set({cacheHours:Number(e.target.value)||24})}/></label>
 <label>High risk below (% success)<input type="number" min={0} max={100} value={settings.highRiskBelow} onChange={e=>set({highRiskBelow:Number(e.target.value)||0})}/></label>
 <label>Watch below (% success)<input type="number" min={0} max={100} value={settings.watchBelow} onChange={e=>set({watchBelow:Number(e.target.value)||0})}/></label>
 <label>Minimum parcels to judge<input type="number" min={1} max={50} value={settings.minParcels} onChange={e=>set({minParcels:Number(e.target.value)||3})}/></label>
 </div>
 {COURIER_FIELDS.map(([c,label,userLabel])=><div className="studio-card" key={c}><h3>{label} {settings.credentials[c].configured?<span className="studio-pill positive">Connected</span>:<span className="studio-pill">Not set</span>}</h3><div className="studio-form-grid">
 <label className="check-label"><input type="checkbox" checked={settings.credentials[c].enabled} onChange={e=>setCred(c,{enabled:e.target.checked})}/> Check {label}</label>
 <label>{userLabel}<input value={settings.credentials[c].user} onChange={e=>setCred(c,{user:e.target.value})} autoComplete="off"/></label>
 <label>Password<input type="password" value={passwords[c]||''} placeholder={settings.credentials[c].configured?'Leave blank to keep saved password':''} onChange={e=>setPasswords({...passwords,[c]:e.target.value})} autoComplete="new-password"/></label>
 </div></div>)}
 <div className="row-actions"><button className="studio-primary" disabled={busy} onClick={save}>Save fraud check settings</button></div>
 <h3>Test a number</h3><div className="row-actions"><input value={testPhone} onChange={e=>setTestPhone(e.target.value)} placeholder="01XXXXXXXXX" inputMode="tel"/><button className="studio-secondary" disabled={testing||!testPhone} onClick={test}>{testing?'Checking…':'Run test check'}</button></div>
 {testResult&&<><p><span className={'studio-pill '+(testResult.risk==='high'?'warning':testResult.risk==='ok'?'positive':'')}>{RISK_LABEL[testResult.risk]}</span> {testResult.totals.total>0?<><strong>{testResult.totals.successRatio}% success</strong> · {testResult.totals.success} delivered / {testResult.totals.cancel} cancelled</>:'No history found.'}</p><div>{testResult.results.map(r=><div className="order-line" key={r.courier}><span>{r.label}</span><span>{r.stats?r.stats.total>0?r.stats.successRatio+'% · '+r.stats.success+'/'+r.stats.total:'No history':r.skipped||r.error||'—'}</span></div>)}</div></>}
 </div>;
}
