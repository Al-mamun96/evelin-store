import {randomUUID} from 'node:crypto';
import {guard,readJson,failure,requireArea} from '@/lib/admin-api';
import {listLeads,updateLead,saveRecoverySettings} from '@/lib/checkouts';
import {db} from '@/lib/db';
import {createOrder} from '@/lib/orders';
export async function GET(request:Request){const denied=await guard(request,'abandoned');if(denied)return denied;return Response.json(listLeads(),{headers:{'Cache-Control':'no-store'}});}
export async function PATCH(request:Request){const denied=await guard(request,'abandoned');if(denied)return denied;try{return Response.json(updateLead(await readJson(request)));}catch(error){return failure(error);}}
export async function PUT(request:Request){const denied=await guard(request,'abandoned');if(denied)return denied;try{await requireArea('settings');return Response.json({settings:saveRecoverySettings(await readJson(request))});}catch(error){return failure(error);}}
export async function POST(request:Request){
 const denied=await guard(request,'abandoned');if(denied)return denied;
 try{
  const body=await readJson(request) as {id?:string};
  const row=db().prepare("SELECT * FROM checkout_leads WHERE id=? AND status IN ('started','abandoned','contacted')").get(String(body.id||'')) as unknown as Record<string,unknown>|undefined;
  if(!row)throw new Error('Checkout lead not found or already handled.');
  if(!row.customer||String(row.address).length<10)throw new Error('This lead is missing a name or full address. Call the customer first, then create the order manually.');
  const order=createOrder({requestKey:randomUUID(),customer:String(row.customer),phone:String(row.phone),address:String(row.address),zone:String(row.zone)||'dhaka',note:String(row.note),items:JSON.parse(String(row.items)),couponCode:String(row.coupon_code)||undefined,leadKey:String(row.lead_key)},true);
  return Response.json({order,...listLeads()});
 }catch(error){return failure(error);}
}
