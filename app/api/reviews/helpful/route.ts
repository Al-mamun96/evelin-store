import {NextResponse} from 'next/server';
import {markHelpful} from '@/lib/product-reviews';
import {rateLimit} from '@/lib/db';
import {validOrigin} from '@/lib/auth';
export const runtime='nodejs';
export async function POST(request:Request){
 if(!validOrigin(request))return NextResponse.json({error:'Invalid request origin.'},{status:403});
 try{
  const data=await request.json() as {id?:string};
  const ip=(request.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'unknown';
  if(!rateLimit('helpful:'+ip,30,3600))return NextResponse.json({error:'Too many votes. Please try again later.'},{status:429});
  return NextResponse.json(markHelpful(String(data.id||'')));
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Unable to record the vote.'},{status:400});}
}
