import {guard,readJson,failure} from '@/lib/admin-api';
import {getPromoConfig,savePromoConfig,listCoupons,saveCoupon,deleteCoupon} from '@/lib/promotions';
export async function GET(request:Request){const denied=await guard(request,'promotions');if(denied)return denied;return Response.json({config:getPromoConfig(),coupons:listCoupons()},{headers:{'Cache-Control':'no-store'}});}
export async function PUT(request:Request){const denied=await guard(request,'promotions');if(denied)return denied;try{return Response.json({config:savePromoConfig(await readJson(request))});}catch(error){return failure(error);}}
export async function POST(request:Request){const denied=await guard(request,'promotions');if(denied)return denied;try{return Response.json({coupons:saveCoupon(await readJson(request))});}catch(error){return failure(error);}}
export async function DELETE(request:Request){const denied=await guard(request,'promotions');if(denied)return denied;try{return Response.json({coupons:deleteCoupon(new URL(request.url).searchParams.get('id')||'')});}catch(error){return failure(error);}}
