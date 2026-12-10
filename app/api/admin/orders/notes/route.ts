import {guard,readJson,failure} from '@/lib/admin-api';
import {addOrderNote} from '@/lib/order-timeline';
export async function POST(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json(addOrderNote(await readJson(request)));}catch(error){return failure(error);}}
