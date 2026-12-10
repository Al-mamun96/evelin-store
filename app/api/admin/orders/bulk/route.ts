import {guard,readJson,failure} from '@/lib/admin-api';
import {bulkOrderAction} from '@/lib/bulk-orders';
export async function POST(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json(await bulkOrderAction(await readJson(request)));}catch(error){return failure(error);}}
