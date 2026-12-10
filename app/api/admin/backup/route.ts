import {readFileSync} from 'node:fs';
import {guard,readJson,failure} from '@/lib/admin-api';
import {backupStatus,runBackup,saveBackupSettings,backupFilePath} from '@/lib/backup-status';
// Backups contain the full store database: owner-only via the 'staff' area (only the owner holds it).
export async function GET(request:Request){
 const denied=await guard(request,'staff');if(denied)return denied;
 const download=new URL(request.url).searchParams.get('download');
 if(download){
  const path=backupFilePath(download);
  if(!path)return Response.json({error:'Backup not found.'},{status:404});
  return new Response(readFileSync(path),{headers:{'Content-Type':'application/vnd.sqlite3','Content-Disposition':'attachment; filename="'+download+'-evelin.sqlite"','Cache-Control':'no-store'}});
 }
 return Response.json(backupStatus(),{headers:{'Cache-Control':'no-store'}});
}
export async function POST(request:Request){
 const denied=await guard(request,'staff');if(denied)return denied;
 try{return Response.json(await runBackup('manual from Studio'));}catch(error){return failure(error);}
}
export async function PUT(request:Request){
 const denied=await guard(request,'staff');if(denied)return denied;
 try{return Response.json({settings:saveBackupSettings(await readJson(request))});}catch(error){return failure(error);}
}
