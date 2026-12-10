import { NextResponse } from 'next/server';
import { configured, same, validOrigin } from '@/lib/auth';
import { verifyStaffLogin, sessionCookieValue, type Actor } from '@/lib/staff';
import { rateLimit } from '@/lib/db';
export async function POST(request:Request) {
  if(!validOrigin(request))return NextResponse.json({error:'Invalid origin'},{status:403});
  if(!configured())return NextResponse.json({error:'Set ADMIN_PASSWORD (16+ characters) and SESSION_SECRET (32+ characters) in your environment first.'},{status:503});
  if(!rateLimit('admin-login',10,900))return NextResponse.json({error:'Too many attempts. Try again in 15 minutes.'},{status:429});
  const raw=await request.text();if(raw.length>1000)return NextResponse.json({error:'Invalid request'},{status:400});
  let body:{username?:unknown;password?:unknown};try{body=JSON.parse(raw);}catch{return NextResponse.json({error:'Invalid request'},{status:400});}
  const username=typeof body.username==='string'?body.username.trim().toLowerCase():'';
  const password=body.password;
  if(typeof password!=='string'||!password)return NextResponse.json({error:'Incorrect username or password.'},{status:401});
  if(username&&!rateLimit('admin-login:'+username,10,900))return NextResponse.json({error:'Too many attempts. Try again in 15 minutes.'},{status:429});
  let actor:Actor|null=null;
  if(!username||username==='owner'){
   if(same(password,process.env.ADMIN_PASSWORD!))actor={id:'owner',name:'Owner',role:'owner'};
  }else{
   actor=await verifyStaffLogin(username,password);
  }
  if(!actor)return NextResponse.json({error:'Incorrect username or password.'},{status:401});
  const response=NextResponse.json({ok:true,actor:{name:actor.name,role:actor.role}});
  response.cookies.set('evelin_admin',sessionCookieValue(actor),{httpOnly:true,secure:process.env.INSECURE_LOCAL_COOKIES!=='true',sameSite:'strict',path:'/',maxAge:28800});return response;
}
