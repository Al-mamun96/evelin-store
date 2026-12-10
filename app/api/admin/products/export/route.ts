import {guard} from '@/lib/admin-api';
import {exportProductsCsv,productCsvTemplate} from '@/lib/product-csv';
export async function GET(request:Request){
 const denied=await guard(request,'products');if(denied)return denied;
 const template=new URL(request.url).searchParams.get('template')==='1';
 return new Response(template?productCsvTemplate():exportProductsCsv(),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+(template?'evelin-products-template.csv':'evelin-products.csv')+'"','Cache-Control':'no-store'}});
}
