import {NextResponse} from 'next/server';
import {ZodError} from 'zod';
import {getActor,validOrigin} from './auth';
import {canAccess,type Actor} from './staff';
import {setAuditActor} from './db';
export async function guard(request:Request,area?:string|string[]){
 const actor=await getActor();
 if(!actor||(request.method!=='GET'&&!validOrigin(request)))return NextResponse.json({error:'Please sign in again.'},{status:401});
 setAuditActor(actor.name);
 if(area){
  const areas=Array.isArray(area)?area:[area];
  if(!areas.some(a=>canAccess(actor.role,a)))return NextResponse.json({error:'Your role does not allow this action. Ask the store owner if you need access.'},{status:403});
 }
 return undefined;
}
export async function requireActor():Promise<Actor>{
 const actor=await getActor();
 if(!actor)throw new Error('Please sign in again.');
 return actor;
}
export async function requireArea(area:string|string[]){
 const actor=await requireActor();
 const areas=Array.isArray(area)?area:[area];
 if(!areas.some(a=>canAccess(actor.role,a)))throw new Error('Your role does not allow this action. Ask the store owner if you need access.');
 return actor;
}
export async function readJson(request:Request){const text=await request.text();if(text.length>100000)throw new Error('This request is too large.');try{return JSON.parse(text);}catch{throw new Error('Please check your form and try again.');}}
export function failure(error:unknown){const message=error instanceof ZodError?error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join('; '):error instanceof Error?error.message:'Unable to save. Please try again.';return NextResponse.json({error:message},{status:400});}
