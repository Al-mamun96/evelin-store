import {guard} from '@/lib/admin-api';
import {getActor} from '@/lib/auth';
import {getProducts} from '@/lib/products';
import {getCategories} from '@/lib/categories';
import {getSettings} from '@/lib/store-settings';
import {courierSettings} from '@/lib/steadfast';
import {db,inventory} from '@/lib/db';
import {listOrders} from '@/lib/orders';
import {listCustomers} from '@/lib/customers-admin';
export async function GET(request:Request){const denied=await guard(request);if(denied)return denied;const actor=(await getActor())!;const url=new URL(request.url);const page=Math.max(1,Math.min(100000,Number(url.searchParams.get('page'))||1));const products=getProducts('all');if(actor.role==='staff')for(const p of products)delete p.costPrice;return Response.json({actor:{name:actor.name,role:actor.role},products,categories:getCategories(),inventory:inventory(),settings:getSettings(),courier:courierSettings(),risk:Object.fromEntries(listCustomers().customers.filter(c=>c.risk!=='ok').map(c=>[c.phone,c.risk])),...listOrders(page,url.searchParams.get('q')||'',url.searchParams.get('status')||'All',{from:url.searchParams.get('from')||undefined,to:url.searchParams.get('to')||undefined,courier:url.searchParams.get('courier')||undefined}),stats:db().prepare("SELECT COUNT(*) AS orders, SUM(CASE WHEN status='Pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN status='Delivered' THEN total ELSE 0 END) AS sales FROM orders").get(),activity:db().prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 50').all(),stockLog:db().prepare('SELECT * FROM stock_log ORDER BY id DESC LIMIT 100').all()},{headers:{'Cache-Control':'no-store'}});}
