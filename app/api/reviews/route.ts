import {NextResponse} from 'next/server';
import {submitReview} from '@/lib/product-reviews';
import {rateLimit} from '@/lib/db';
import {validOrigin} from '@/lib/auth';
export const runtime='nodejs';
export async function POST(request:Request){
 if(!validOrigin(request))return NextResponse.json({error:'Invalid request origin.'},{status:403});
 try{
  const data=await request.json() as {phone?:string};
  const phone=String(data.phone||'').replace(/\D/g,'');
  if(!rateLimit('reviews:global',60,60)||(phone&&!rateLimit('reviews:'+phone,3,3600)))return NextResponse.json({error:'Too many reviews. Please try again later.'},{status:429});
  return NextResponse.json(submitReview(data),{status:201});
 }catch(error){const message=error instanceof Error?error.message:'';return NextResponse.json({error:message.startsWith('[')?'Please check your review and try again.':message||'Unable to submit the review.'},{status:400});}
}
