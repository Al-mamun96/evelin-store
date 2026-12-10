'use client';
import {useEffect,useState,FormEvent} from 'react';
import {MessageSquare,Send,CheckCircle2,AlertTriangle} from 'lucide-react';
type Settings={provider:string;apiKeyConfigured:boolean;senderId:string;genericUrl:string;genericMethod:string;events:Record<string,boolean>;templates:Record<string,string>};
type Log={id:string;order_id:string;phone:string;event:string;message:string;status:string;response:string;created_at:string};
const EVENT_LABELS:Record<string,string>={placed:'Order placed',confirmed:'Order confirmed',shipped:'Shipped / courier booked',delivered:'Delivered',cancelled:'Cancelled',refund:'Refund paid'};
function parts(message:string){const unicode=/[^\x00-\x7F]/.test(message);const length=[...message].length;return unicode?(length<=70?1:Math.ceil(length/67)):(length<=160?1:Math.ceil(length/153));}
export function SmsEditor(){
 const [settings,setSettings]=useState<Settings|null>(null),[log,setLog]=useState<Log[]>([]),[apiKey,setApiKey]=useState(''),[testPhone,setTestPhone]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 async function load(){try{const r=await fetch('/api/admin/sms',{cache:'no-store'});const result=await r.json();if(!r.ok)throw new Error(result.error||'Unable to load SMS settings.');setSettings(result.settings);setLog(result.log);}catch(e){setError(e instanceof Error?e.message:'Unable to load SMS settings.');}}
 useEffect(()=>{load();},[]);
 async function call(body:unknown,method:string,success:string){setBusy(true);setMessage('');setError('');try{const r=await fetch('/api/admin/sms',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw new Error(result.error||'SMS request failed.');if(result.sent===false)throw new Error(result.error||'SMS could not be sent.');setMessage(success);if(result.settings)setSettings(result.settings);load();return result;}catch(e){setError(e instanceof Error?e.message:'SMS request failed.');}finally{setBusy(false);}}
 if(!settings)return <section className="studio-card"><h3><MessageSquare size={18}/> Customer SMS</h3><p className="studio-hint">{error||'Loading SMS settings…'}</p></section>;
 return <section className="studio-card"><h3><MessageSquare size={18}/> Customer SMS</h3>
 {message&&<div className="studio-success">{message}</div>}{error&&<div className="studio-error" role="alert"><AlertTriangle size={17}/>{error}</div>}
 <form className="studio-form" onSubmit={async(e:FormEvent)=>{e.preventDefault();await call({...settings,apiKey:apiKey||undefined},'PUT','SMS settings saved.');setApiKey('');}}>
 <div className="form-two"><label>SMS provider<select value={settings.provider} onChange={e=>setSettings({...settings,provider:e.target.value})}><option value="bulksmsbd">BulkSMSBD</option><option value="ssl">SSL Wireless</option><option value="generic">Other gateway (custom URL)</option></select></label><label>Sender ID / masking<input value={settings.senderId} onChange={e=>setSettings({...settings,senderId:e.target.value})} placeholder="EVELIN"/></label></div>
 <label>API key / token<input type="password" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder={settings.apiKeyConfigured?'Key saved — paste a new one to replace':'Paste API key'}/><small>{settings.provider==='bulksmsbd'?'bulksmsbd.net dashboard → API key. IP whitelist বন্ধ রাখুন।':settings.provider==='ssl'?'SSL Wireless ISMS Plus portal থেকে API token; server IP whitelist করতে হবে।':'আপনার gateway-এর API key।'} Key encrypted থাকে।</small></label>
 {settings.apiKeyConfigured&&<p className="studio-hint"><CheckCircle2 size={15}/> API key configured.</p>}
 {settings.provider==='generic'&&<><label>Gateway URL<input value={settings.genericUrl} onChange={e=>setSettings({...settings,genericUrl:e.target.value})} placeholder="https://gateway.example.com/send?key={apiKey}&to={number}&msg={message}"/><small>Placeholders: {'{number}'} {'{message}'} {'{apiKey}'} {'{senderId}'} — POST পাঠালে JSON body যাবে।</small></label><label>Method<select value={settings.genericMethod} onChange={e=>setSettings({...settings,genericMethod:e.target.value})}><option>POST</option><option>GET</option></select></label></>}
 <h3 style={{marginTop:20}}>Send SMS when</h3>
 {Object.keys(EVENT_LABELS).map(event=><label className="check-label" key={event}><input type="checkbox" checked={!!settings.events[event]} onChange={e=>setSettings({...settings,events:{...settings.events,[event]:e.target.checked}})}/> {EVENT_LABELS[event]}</label>)}
 <h3 style={{marginTop:20}}>Message templates</h3>
 <p className="studio-hint">Variables: {'{name}'} {'{orderId}'} {'{total}'} {'{due}'} {'{tracking}'} {'{refund}'} {'{method}'} {'{store}'}. Bangla SMS: প্রতি part 70 অক্ষর।</p>
 {Object.keys(EVENT_LABELS).map(event=><label key={event}>{EVENT_LABELS[event]}<textarea rows={2} value={settings.templates[event]} onChange={e=>setSettings({...settings,templates:{...settings.templates,[event]:e.target.value}})}/><small>{[...settings.templates[event]].length} characters · {parts(settings.templates[event])} SMS part(s)</small></label>)}
 <button className="studio-primary" disabled={busy}>Save SMS settings</button></form>
 <div className="studio-form" style={{marginTop:20}}><h3>Test SMS</h3><div className="form-two"><label>Your mobile number<input value={testPhone} onChange={e=>setTestPhone(e.target.value)} placeholder="01XXXXXXXXX"/></label><button className="studio-secondary" disabled={busy||!testPhone} onClick={()=>call({action:'test',phone:testPhone},'POST','Test SMS sent. Check your phone.')}><Send size={15}/> Send test</button></div></div>
 <h3 style={{marginTop:20}}>Recent SMS</h3>
 {log.map(entry=><div className="low-stock-row" key={entry.id}><div><strong>{entry.phone} · {entry.event}</strong><small>{entry.message}</small><small>{entry.created_at} UTC{entry.order_id?' · '+entry.order_id:''}{entry.status==='failed'?' · '+entry.response:''}</small></div><span className={'studio-pill '+(entry.status==='sent'?'positive':'warning')}>{entry.status}</span></div>)}
 {!log.length&&<p className="studio-hint">No SMS sent yet.</p>}
 </section>;
}
