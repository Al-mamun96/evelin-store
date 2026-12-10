import {guard,readJson,failure} from '@/lib/admin-api';
import {createReturn,markRefundPaid} from '@/lib/returns';
export async function POST(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json({order:createReturn(await readJson(request))});}catch(error){return failure(error);}}
export async function PATCH(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json({order:markRefundPaid(await readJson(request))});}catch(error){return failure(error);}}
