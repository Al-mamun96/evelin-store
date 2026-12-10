import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
export type TimelineEvent={at:string;kind:string;title:string;detail:string;actor:string};
let ready=false;
function tables(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS order_notes(id INTEGER PRIMARY KEY,order_id TEXT NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT(datetime('now')));`);
 ready=true;
}
export function addOrderNote(raw:unknown){
 tables();
 const input=z.object({orderId:z.string().trim().min(1),note:z.string().trim().min(1).max(1000)}).parse(raw);
 return transaction(()=>{
  const order=db().prepare('SELECT id FROM orders WHERE id=?').get(input.orderId);
  if(!order)throw new Error('Order not found.');
  db().prepare('INSERT INTO order_notes(order_id,note) VALUES (?,?)').run(input.orderId,input.note);
  audit('Order note added',input.orderId,input.note.slice(0,120));
  return {ok:true};
 });
}
function splitActor(detail:string){
 const match=detail.match(/^\[([^\]]+)\]\s*/);
 return match?{actor:match[1],detail:detail.slice(match[0].length)}:{actor:'',detail};
}
export function orderTimeline(orderId:string):TimelineEvent[]{
 tables();
 const events:TimelineEvent[]=[];
 const order=db().prepare('SELECT id,source,created_at FROM orders WHERE id=?').get(orderId) as {id:string;source:string;created_at:string}|undefined;
 if(!order)return events;
 events.push({at:order.created_at,kind:'created',title:order.source==='Admin'?'Manual order created':'Order placed on website',detail:'',actor:''});
 try{
  const lead=db().prepare("SELECT id FROM checkout_leads WHERE order_id=? AND status='recovered'").get(orderId);
  if(lead)events.push({at:order.created_at,kind:'recovered',title:'Recovered from an abandoned checkout',detail:'Customer completed this order after leaving checkout.',actor:''});
 }catch{}
 const activity=db().prepare('SELECT action,detail,created_at FROM activity WHERE target=? ORDER BY id').all(orderId) as unknown as {action:string;detail:string;created_at:string}[];
 for(const row of activity){
  if(row.action==='Order created'||row.action==='Order note added')continue;
  const {actor,detail}=splitActor(row.detail);
  events.push({at:row.created_at,kind:'activity',title:row.action,detail,actor});
 }
 try{
  const sms=db().prepare('SELECT event,status,response,created_at FROM sms_log WHERE order_id=? ORDER BY id').all(orderId) as unknown as {event:string;status:string;response:string;created_at:string}[];
  for(const row of sms)events.push({at:row.created_at,kind:'sms',title:row.status==='sent'?'SMS sent — '+row.event:'SMS failed — '+row.event,detail:row.status==='sent'?'':row.response,actor:''});
 }catch{}
 const notes=db().prepare('SELECT note,created_at FROM order_notes WHERE order_id=? ORDER BY id').all(orderId) as unknown as {note:string;created_at:string}[];
 for(const row of notes)events.push({at:row.created_at,kind:'note',title:'Internal note',detail:row.note,actor:''});
 return events.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
}
