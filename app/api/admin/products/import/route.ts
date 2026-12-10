import {guard,readJson,failure} from '@/lib/admin-api';
import {importProductsCsv} from '@/lib/product-csv';
export async function POST(request:Request){const denied=await guard(request,'products');if(denied)return denied;try{return Response.json(importProductsCsv(await readJson(request)));}catch(error){return failure(error);}}
