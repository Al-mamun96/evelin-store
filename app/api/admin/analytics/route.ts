import {guard} from '@/lib/admin-api';
import {analytics,type AnalyticsRange} from '@/lib/analytics';
export async function GET(request:Request){const denied=await guard(request,'dashboard');if(denied)return denied;const raw=Number(new URL(request.url).searchParams.get('range'));const range:AnalyticsRange=raw===1||raw===7||raw===0?raw:30;return Response.json(analytics(range),{headers:{'Cache-Control':'no-store'}});}
