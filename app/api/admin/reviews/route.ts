import {guard,readJson,failure} from '@/lib/admin-api';
import {listReviews,moderateReview,saveReviewSettings} from '@/lib/product-reviews';
export async function GET(request:Request){
 const denied=await guard(request,'reviews');if(denied)return denied;
 const url=new URL(request.url);
 return Response.json(listReviews({status:url.searchParams.get('status')||undefined,productId:url.searchParams.get('productId')||undefined}),{headers:{'Cache-Control':'no-store'}});
}
export async function POST(request:Request){const denied=await guard(request,'reviews');if(denied)return denied;try{return Response.json(moderateReview(await readJson(request)));}catch(error){return failure(error);}}
export async function PUT(request:Request){const denied=await guard(request,'reviews');if(denied)return denied;try{return Response.json({settings:saveReviewSettings(await readJson(request))});}catch(error){return failure(error);}}
