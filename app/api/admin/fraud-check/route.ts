import {guard,readJson,failure} from '@/lib/admin-api';
import {publicFraudSettings,saveFraudSettings,checkPhone} from '@/lib/fraud-check';
export async function GET(request:Request){const denied=await guard(request,'settings');if(denied)return denied;try{return Response.json(publicFraudSettings());}catch(error){return failure(error);}}
export async function PUT(request:Request){const denied=await guard(request,'settings');if(denied)return denied;try{return Response.json(saveFraudSettings(await readJson(request)));}catch(error){return failure(error);}}
export async function POST(request:Request){const denied=await guard(request,'orders');if(denied)return denied;try{const body=await readJson(request) as {phone?:string;force?:boolean};return Response.json(await checkPhone(String(body?.phone||''),!!body?.force));}catch(error){return failure(error);}}
