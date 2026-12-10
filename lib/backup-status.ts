import {backup} from 'node:sqlite';
import {existsSync,mkdirSync,cpSync,writeFileSync,readdirSync,statSync,rmSync,chmodSync} from 'node:fs';
import {dirname,join,resolve,basename} from 'node:path';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
export type BackupInfo={name:string;createdAt:string;sizeBytes:number;uploads:number};
export type BackupSettings={autoBackup:boolean;retention:number};
function backupRoot(){return resolve(process.env.BACKUP_PATH||'./backups');}
function databasePath(){return resolve(process.env.DATABASE_PATH||'./data/evelin.sqlite');}
export function getBackupSettings():BackupSettings{
 const row=db().prepare("SELECT value FROM settings WHERE key='backup'").get();
 if(!row)return {autoBackup:true,retention:7};
 try{const parsed=JSON.parse(String(row.value));const retention=Number(parsed.retention);return {autoBackup:parsed.autoBackup!==false,retention:Number.isInteger(retention)&&retention>=1&&retention<=60?retention:7};}catch{return {autoBackup:true,retention:7};}
}
export function saveBackupSettings(raw:unknown){
 const input=z.object({autoBackup:z.boolean(),retention:z.number().int().min(1).max(60)}).parse(raw);
 return transaction(()=>{
  db().prepare("INSERT INTO settings(key,value) VALUES ('backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(input));
  audit('Backup settings updated','auto '+(input.autoBackup?'on':'off')+', keep '+input.retention);
  return getBackupSettings();
 });
}
function dirSize(path:string):number{
 let total=0;
 for(const entry of readdirSync(path,{withFileTypes:true})){
  const full=join(path,entry.name);
  total+=entry.isDirectory()?dirSize(full):statSync(full).size;
 }
 return total;
}
function countFiles(path:string):number{
 if(!existsSync(path))return 0;
 let total=0;
 for(const entry of readdirSync(path,{withFileTypes:true}))total+=entry.isDirectory()?countFiles(join(path,entry.name)):1;
 return total;
}
export function listBackups():BackupInfo[]{
 const root=backupRoot();
 if(!existsSync(root))return [];
 return readdirSync(root,{withFileTypes:true})
  .filter(entry=>entry.isDirectory()&&entry.name.startsWith('evelin-'))
  .map(entry=>{
   const full=join(root,entry.name);
   return {name:entry.name,createdAt:statSync(full).mtime.toISOString(),sizeBytes:dirSize(full),uploads:countFiles(join(full,'uploads'))};
  })
  .sort((a,b)=>b.createdAt<a.createdAt?-1:1);
}
export function backupStatus(){
 const backups=listBackups();
 const latest=backups[0]||null;
 const ageHours=latest?Math.round((Date.now()-new Date(latest.createdAt).getTime())/360000)/10:null;
 return {backups,latest,ageHours,settings:getBackupSettings(),root:backupRoot()};
}
export async function runBackup(reason='manual'){
 const root=backupRoot();
 const directory=join(root,'evelin-'+new Date().toISOString().replace(/[:.]/g,'-'));
 mkdirSync(directory,{recursive:true,mode:0o700});
 await backup(db(),join(directory,'evelin.sqlite'));
 chmodSync(join(directory,'evelin.sqlite'),0o600);
 const uploads=join(dirname(databasePath()),'uploads');
 if(existsSync(uploads))cpSync(uploads,join(directory,'uploads'),{recursive:true});
 writeFileSync(join(directory,'README.txt'),'Evelin backup\nContains a consistent SQLite snapshot and uploaded product/banner photos.\nKeep SETTINGS_ENCRYPTION_KEY (or SESSION_SECRET when using fallback) separately in secure storage.\nStop the app before restoring this folder into its data volume. See project README.\n',{mode:0o600});
 const {retention}=getBackupSettings();
 const all=listBackups();
 for(const old of all.slice(retention))rmSync(join(root,old.name),{recursive:true,force:true});
 audit('Backup created',basename(directory),reason);
 return backupStatus();
}
export function backupFilePath(name:string):string|null{
 if(!/^evelin-[A-Za-z0-9-]+$/.test(name))return null;
 const path=join(backupRoot(),name,'evelin.sqlite');
 return existsSync(path)?path:null;
}
let sweepStarted=false;
export function startBackupSweep(){
 if(sweepStarted)return;sweepStarted=true;
 const tick=async()=>{
  try{
   if(!getBackupSettings().autoBackup)return;
   const {ageHours}=backupStatus();
   if(ageHours===null||ageHours>=24)await runBackup('automatic daily');
  }catch{}
 };
 setTimeout(tick,120000);
 setInterval(tick,6*60*60*1000);
}
