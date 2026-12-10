import {guard,readJson,failure} from '@/lib/admin-api';
import {createExchange,updateExchange} from '@/lib/returns';
export async function POST(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json({order:createExchange(await readJson(request))});}catch(error){return failure(error);}}
export async function PATCH(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{return Response.json({order:updateExchange(await readJson(request))});}catch(error){return failure(error);}}
