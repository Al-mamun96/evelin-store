import {guard,readJson,failure,requireActor} from '@/lib/admin-api';
import {listStaff,createStaff,updateStaff,resetStaffPassword,deleteStaff,changeOwnPassword} from '@/lib/staff';
export async function GET(request:Request){const denied=await guard(request,'staff');if(denied)return denied;return Response.json({staff:listStaff()},{headers:{'Cache-Control':'no-store'}});}
export async function POST(request:Request){
 const denied=await guard(request);if(denied)return denied;
 try{
  const body=await readJson(request) as {action?:string};
  if(body.action==='change-password'){const actor=await requireActor();return Response.json(await changeOwnPassword(actor,body));}
  const ownerDenied=await guard(request,'staff');if(ownerDenied)return ownerDenied;
  switch(body.action){
   case 'create':return Response.json({staff:await createStaff(body)});
   case 'update':return Response.json({staff:updateStaff(body)});
   case 'reset-password':return Response.json({staff:await resetStaffPassword(body)});
   case 'delete':return Response.json({staff:deleteStaff(body)});
   default:throw new Error('Unknown staff action.');
  }
 }catch(error){return failure(error);}
}
