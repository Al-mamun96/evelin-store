import {guard} from '@/lib/admin-api';
import {buildReport,REPORT_TYPES,type ReportRange,type ReportType} from '@/lib/reports';
export async function GET(request:Request){
 const denied=await guard(request,'dashboard');if(denied)return denied;
 const url=new URL(request.url);
 const type=url.searchParams.get('type')||'sales';
 const range=Number(url.searchParams.get('range')||'30');
 if(!REPORT_TYPES.includes(type as ReportType))return Response.json({error:'Unknown report type.'},{status:400});
 if(![1,7,30,0].includes(range))return Response.json({error:'Range must be 1, 7, 30 or 0 (all time).'},{status:400});
 const label=range===0?'all-time':range===1?'today':'last-'+range+'-days';
 return new Response(buildReport(type as ReportType,range as ReportRange),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="evelin-'+type+'-report-'+label+'.csv"','Cache-Control':'no-store'}});
}
