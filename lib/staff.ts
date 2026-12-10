import {randomBytes,randomUUID,scrypt,timingSafeEqual,createHmac,createHash} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,audit} from './db.ts';
export type Role='owner'|'manager'|'staff';
export type Actor={id:string;name:string;role:Role};
export const PERMISSIONS:Record<Role,string[]>={owner:['*'],manager:['dashboard','orders','customers','abandoned','products','categories','stock','reviews','homepage','pages','promotions','settings','guide'],staff:['orders','abandoned','customers','reviews','guide']};
export function canAccess(role:Role,area:string){return PERMISSIONS[role].includes('*')||PERMISSIONS[role].includes(area);}
function sign(payload:string){return createHmac('sha256',process.env.SESSION_SECRET!).update(payload).digest('hex');}
function same(a:string,b:string){return timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());}
export function sessionCookieValue(actor:Actor){
 const expires=String(Date.now()+8*60*60*1000);
 const encoded=Buffer.from(JSON.stringify(actor)).toString('base64url');
 return expires+'.'+encoded+'.'+sign(expires+'.'+encoded);
}
export function parseSessionCookie(value:string):Actor|null{
 const parts=value.split('.');
 if(parts.length===2){
  const [expires,signature]=parts;
  return Number(expires)>Date.now()&&!!signature&&same(signature,sign(expires))?{id:'owner',name:'Owner',role:'owner'}:null;
 }
 if(parts.length!==3)return null;
 const [expires,encoded,signature]=parts;
 if(!(Number(expires)>Date.now()&&!!signature&&same(signature,sign(expires+'.'+encoded))))return null;
 try{
  const actor=JSON.parse(Buffer.from(encoded,'base64url').toString()) as Actor;
  if(!actor.id||!actor.name||!['owner','manager','staff'].includes(actor.role))return null;
  return {id:String(actor.id),name:String(actor.name),role:actor.role};
 }catch{return null;}
}
export type StaffRecord={id:string;name:string;username:string;role:Exclude<Role,'owner'>;active:number;created_at:string;last_login_at:string};
let ready=false;
function table(){
 if(ready)return;
 db().exec(`CREATE TABLE IF NOT EXISTS staff(id TEXT PRIMARY KEY,name TEXT NOT NULL,username TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'staff',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT(datetime('now')),last_login_at TEXT NOT NULL DEFAULT '');`);
 ready=true;
}
const derive=(value:string,salt:string)=>new Promise<Buffer>((resolve,reject)=>scrypt(value,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(key)));
async function hashPassword(value:string){const salt=randomBytes(16).toString('hex');return `scrypt$${salt}$${(await derive(value,salt)).toString('hex')}`;}
async function verifyPassword(value:string,encoded:string){
 const parts=encoded.split('$');
 if(parts[0]!=='scrypt'||!/^[a-f0-9]{32}$/.test(parts[1]||'')||!/^[a-f0-9]{128}$/.test(parts[2]||''))return false;
 const derived=await derive(value,parts[1]);
 return timingSafeEqual(derived,Buffer.from(parts[2],'hex'));
}
const staffInput=z.object({name:z.string().trim().min(2).max(80),username:z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/,'Username: 3-30 lowercase letters, numbers, dots or dashes.'),role:z.enum(['manager','staff']),password:z.string().min(10,'Password must be at least 10 characters.').max(200)});
export async function createStaff(raw:unknown){
 table();
 const input=staffInput.parse(raw);
 if(input.username==='owner')throw new Error('That username is reserved.');
 const hash=await hashPassword(input.password);
 return transaction(()=>{
  const id=randomUUID();
  try{db().prepare('INSERT INTO staff(id,name,username,password_hash,role) VALUES (?,?,?,?,?)').run(id,input.name,input.username,hash,input.role);}catch{throw new Error('That username is already taken.');}
  audit('Staff account created',input.username,input.role);
  return listStaff();
 });
}
export function listStaff():StaffRecord[]{
 table();
 return db().prepare('SELECT id,name,username,role,active,created_at,last_login_at FROM staff ORDER BY created_at').all() as unknown as StaffRecord[];
}
export function updateStaff(raw:unknown){
 table();
 const input=z.object({id:z.string().trim().min(1),name:z.string().trim().min(2).max(80).optional(),role:z.enum(['manager','staff']).optional(),active:z.boolean().optional()}).parse(raw);
 return transaction(()=>{
  const row=db().prepare('SELECT * FROM staff WHERE id=?').get(input.id) as unknown as StaffRecord|undefined;
  if(!row)throw new Error('Staff account not found.');
  db().prepare('UPDATE staff SET name=?,role=?,active=? WHERE id=?').run(input.name??row.name,input.role??row.role,input.active===undefined?row.active:input.active?1:0,input.id);
  audit('Staff account updated',row.username,(input.role||row.role)+(input.active===false?' · deactivated':''));
  return listStaff();
 });
}
export async function resetStaffPassword(raw:unknown){
 table();
 const input=z.object({id:z.string().trim().min(1),password:z.string().min(10,'Password must be at least 10 characters.').max(200)}).parse(raw);
 const hash=await hashPassword(input.password);
 return transaction(()=>{
  const result=db().prepare('UPDATE staff SET password_hash=? WHERE id=?').run(hash,input.id);
  if(!result.changes)throw new Error('Staff account not found.');
  audit('Staff password reset',input.id);
  return listStaff();
 });
}
export function deleteStaff(raw:unknown){
 table();
 const input=z.object({id:z.string().trim().min(1)}).parse(raw);
 return transaction(()=>{
  const row=db().prepare('SELECT username FROM staff WHERE id=?').get(input.id) as {username:string}|undefined;
  if(!row)throw new Error('Staff account not found.');
  db().prepare('DELETE FROM staff WHERE id=?').run(input.id);
  audit('Staff account deleted',row.username);
  return listStaff();
 });
}
export async function verifyStaffLogin(username:string,password:string):Promise<Actor|null>{
 table();
 const row=db().prepare('SELECT * FROM staff WHERE username=? AND active=1').get(username.toLowerCase()) as unknown as (StaffRecord&{password_hash:string})|undefined;
 if(!row)return null;
 if(!await verifyPassword(password,row.password_hash))return null;
 db().prepare("UPDATE staff SET last_login_at=datetime('now') WHERE id=?").run(row.id);
 return {id:row.id,name:row.name,role:row.role};
}
export async function changeOwnPassword(actor:Actor,raw:unknown){
 table();
 const input=z.object({current:z.string().min(1),next:z.string().min(10,'Password must be at least 10 characters.').max(200)}).parse(raw);
 if(actor.role==='owner')throw new Error('The owner password is set in the server environment (ADMIN_PASSWORD).');
 const row=db().prepare('SELECT password_hash FROM staff WHERE id=?').get(actor.id) as {password_hash:string}|undefined;
 if(!row||!await verifyPassword(input.current,row.password_hash))throw new Error('Current password is incorrect.');
 const hash=await hashPassword(input.next);
 db().prepare('UPDATE staff SET password_hash=? WHERE id=?').run(hash,actor.id);
 audit('Staff password changed',actor.name);
 return {ok:true};
}
