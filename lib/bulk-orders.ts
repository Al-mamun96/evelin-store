import {z} from 'zod';
import {audit} from './db.ts';
import {getOrder,setOrderStatus} from './orders.ts';
import {bookCourier} from './steadfast.ts';
export type BulkResult={action:string;done:string[];failed:{id:string;error:string}[]};
const inputSchema=z.object({action:z.enum(['confirm','ship','book']),ids:z.array(z.string().trim().min(1).max(100)).min(1).max(100)});
export async function bulkOrderAction(raw:unknown):Promise<BulkResult>{
 const input=inputSchema.parse(raw);
 const done:string[]=[],failed:{id:string;error:string}[]=[];
 for(const id of [...new Set(input.ids)]){
  try{
   const order=getOrder(id);
   if(!order)throw new Error('Order not found.');
   if(input.action==='confirm'){if(order.status!=='Pending')throw new Error('Only pending orders can be confirmed.');setOrderStatus(id,'Confirmed');}
   if(input.action==='ship'){if(order.status!=='Confirmed')throw new Error('Only confirmed orders can be marked shipped.');setOrderStatus(id,'Shipped');}
   if(input.action==='book'){if(order.status!=='Confirmed')throw new Error('Confirm the order before booking.');if(order.courier?.state==='booked')throw new Error('Already booked with Steadfast.');await bookCourier(id);}
   done.push(id);
  }catch(error){failed.push({id,error:error instanceof Error?error.message:'Action failed.'});}
  if(input.action==='book')await new Promise(resolve=>setTimeout(resolve,150));
 }
 audit('Bulk order action',input.action,done.length+' done, '+failed.length+' failed');
 return {action:input.action,done,failed};
}
