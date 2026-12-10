import {redirect} from 'next/navigation';
import {isAdmin} from '@/lib/auth';
import {getOrder} from '@/lib/orders';
import {getSettings} from '@/lib/store-settings';
import {PrintButton} from '@/components/admin/print';
import {InvoiceBody} from '@/components/admin/invoice-body';
export const metadata={title:'Order Invoices',robots:{index:false,follow:false}};
export default async function Invoices({searchParams}:{searchParams:Promise<{ids?:string}>}){
 if(!await isAdmin())redirect('/admin');
 const {ids=''}=await searchParams,s=getSettings();
 const orders=ids.split(',').map(id=>id.trim()).filter(Boolean).slice(0,50).map(id=>getOrder(id)).filter(Boolean);
 return <div className="invoice-root"><div className="invoice-actions"><a href="/admin">← Back to admin</a><PrintButton/></div>{!orders.length&&<p>No orders selected.</p>}{orders.map(order=><article className="invoice-page" key={order!.id}><InvoiceBody order={order!} s={s}/></article>)}</div>;
}
