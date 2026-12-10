import {getPromoConfig,previewPromos} from '@/lib/promotions';
import {failure,readJson} from '@/lib/admin-api';
export async function GET(){const config=getPromoConfig();return Response.json({bundle:config.bundle,freeDeliveryThreshold:config.freeDeliveryThreshold},{headers:{'Cache-Control':'no-store'}});}
export async function POST(request:Request){try{return Response.json(previewPromos(await readJson(request)),{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
