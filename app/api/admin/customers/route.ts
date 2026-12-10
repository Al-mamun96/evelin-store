import {guard,readJson,failure} from '@/lib/admin-api';
import {listCustomers,customerDetail,saveCustomerNote} from '@/lib/customers-admin';
export async function GET(request:Request){const denied=await guard(request,'customers');if(denied)return denied;try{const url=new URL(request.url),phone=url.searchParams.get('phone');return Response.json(phone?{customer:customerDetail(phone)}:listCustomers(url.searchParams.get('q')||''),{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
export async function PUT(request:Request){const denied=await guard(request,'customers');if(denied)return denied;try{return Response.json({customer:saveCustomerNote(await readJson(request))});}catch(error){return failure(error);}}
