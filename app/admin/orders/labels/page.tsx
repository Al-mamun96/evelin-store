import {redirect} from 'next/navigation';
import {isAdmin} from '@/lib/auth';
import {getOrder} from '@/lib/orders';
import {getSettings} from '@/lib/store-settings';
import {money} from '@/lib/catalog';
import {PrintButton} from '@/components/admin/print';
export const metadata={title:'Dispatch Labels',robots:{index:false,follow:false}};
export default async function Labels({searchParams}:{searchParams:Promise<{ids?:string}>}){
 if(!await isAdmin())redirect('/admin');
 const {ids=''}=await searchParams,s=getSettings();
 const selected=ids.split(',').map(id=>id.trim()).filter(Boolean).slice(0,50).map(id=>getOrder(id)).filter(Boolean);
 const booked=selected.filter(o=>o!.courier?.state==='booked'),skipped=selected.length-booked.length;
 return <div className="labels-root"><div className="invoice-actions"><a href="/admin">← Back to admin</a><PrintButton/></div>
 <p className="labels-note">{booked.length} label{booked.length===1?'':'s'} ready{skipped?` · ${skipped} selected order(s) skipped (not booked with Steadfast yet)`:''}. Sized for 4×6 inch label printers; on A4 each label prints on its own page.</p>
 {booked.map(o=><article className="dispatch-label" key={o!.id}>
  <header><strong>{s.storeName}</strong><span>{o!.id}</span></header>
  <div className="label-cod">COD {money(o!.total-o!.advance)}</div>
  <div className="label-to"><strong>{o!.customer}</strong><span>{o!.phone}</span><p>{o!.address}</p><p>{o!.zone_label||o!.zone}</p></div>
  <div className="label-items">{o!.items.map(i=><p key={i.id+i.size}>{i.name} · {i.color} · {i.size} × {i.quantity}</p>)}</div>
  <footer><p>Consignment #{o!.courier!.consignment_id||'—'}</p><p>Tracking {o!.courier!.tracking_code||o!.id}</p><p>Steadfast · {o!.created_at} UTC</p></footer>
 </article>)}
 {!booked.length&&<p>No booked parcels selected. Book orders with Steadfast first, then print labels.</p>}
 </div>;
}
