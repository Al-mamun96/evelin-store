import {notFound,redirect} from 'next/navigation';
import {isAdmin} from '@/lib/auth';
import {getOrder} from '@/lib/orders';
import {getSettings} from '@/lib/store-settings';
import {PrintButton} from '@/components/admin/print';
import {InvoiceBody} from '@/components/admin/invoice-body';
export const metadata={title:'Order Invoice',robots:{index:false,follow:false}};
export default async function Invoice({params}:{params:Promise<{id:string}>}){if(!await isAdmin())redirect('/admin');const {id}=await params,order=getOrder(id),s=getSettings();if(!order)notFound();return <article className="invoice-root"><div className="invoice-actions"><a href="/admin">← Back to admin</a><PrintButton/></div><InvoiceBody order={order} s={s}/></article>;}
