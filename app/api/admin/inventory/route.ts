import {guard,readJson,failure} from '@/lib/admin-api';
import {adjustStock} from '@/lib/products';
import {inventoryInsights,setReorderPoint,saveInventorySettings} from '@/lib/inventory-insights';
export async function GET(request:Request){const denied=await guard(request,'stock');if(denied)return denied;return Response.json(inventoryInsights(),{headers:{'Cache-Control':'no-store'}});}
export async function PATCH(request:Request){const denied=await guard(request,'stock');if(denied)return denied;try{adjustStock(await readJson(request));return Response.json({ok:true});}catch(error){return failure(error);}}
export async function PUT(request:Request){
 const denied=await guard(request,'stock');if(denied)return denied;
 try{
  const body=await readJson(request) as {action?:string};
  if(body.action==='reorder-point')return Response.json(setReorderPoint(body));
  return Response.json({settings:saveInventorySettings(body)});
 }catch(error){return failure(error);}
}
