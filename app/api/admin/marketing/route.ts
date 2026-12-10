import {guard,readJson,failure} from '@/lib/admin-api';
import {getMarketingSettings,saveMarketingSettings} from '@/lib/marketing';
export async function GET(request:Request){const denied=await guard(request,'marketing');if(denied)return denied;return Response.json(getMarketingSettings(),{headers:{'Cache-Control':'no-store'}});}
export async function PUT(request:Request){const denied=await guard(request,'marketing');if(denied)return denied;try{return Response.json(saveMarketingSettings(await readJson(request)));}catch(error){return failure(error);}}
