import {guard,readJson,failure,requireArea} from '@/lib/admin-api';
import {getSmsSettings,saveSmsSettings,sendManualSms,sendTestSms,listSmsLog} from '@/lib/sms';
export async function GET(request:Request){const denied=await guard(request,'notifications');if(denied)return denied;return Response.json({settings:getSmsSettings(),log:listSmsLog(undefined,30)},{headers:{'Cache-Control':'no-store'}});}
export async function PUT(request:Request){const denied=await guard(request,'notifications');if(denied)return denied;try{return Response.json({settings:saveSmsSettings(await readJson(request))});}catch(error){return failure(error);}}
export async function POST(request:Request){
 const denied=await guard(request,'orders');if(denied)return denied;
 try{
  const body=await readJson(request) as {action?:string};
  if(body.action==='test'){await requireArea('notifications');return Response.json(await sendTestSms(body));}
  return Response.json(await sendManualSms(body));
 }catch(error){return failure(error);}
}
