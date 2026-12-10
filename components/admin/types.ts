import type {Product} from '@/lib/catalog';
import type {Category} from '@/lib/categories';
import type {StoreSettings} from '@/lib/store-settings';
import type {Order} from '@/lib/orders';
export type Stock={product_id:string;size:string;stock:number};
export type AdminData={products:Product[];categories:Category[];inventory:Stock[];settings:StoreSettings;courier:{configured:boolean;baseUrl:string;autoBook:boolean;autoSync:boolean;syncIntervalMinutes:number;lastSync:{at:string;source:string;checked:number;updated:number;delivered:number;errors:number}|null;needsReset?:boolean};orders:Order[];total:number;page:number;stats:{orders:number;pending:number|null;sales:number|null};activity:{id:number;action:string;target:string;detail:string;created_at:string}[];stockLog:{id:number;product_id:string;size:string;delta:number;balance:number;reason:string;created_at:string}[]};
export type Mutate=(path:string,body:unknown,method?:string,success?:string)=>Promise<any>;
export type AnalyticsData={range:number;totals:{orders:number;delivered:number;cancelled:number;pending:number;revenue:number;aov:number;returnRate:number;codPending:number;codCollected:number;newCustomers:number;repeatCustomers:number;unitsSold:number};previous:{orders:number;revenue:number}|null;daily:{label:string;orders:number;revenue:number}[];funnel:{status:string;count:number}[];topProducts:{name:string;quantity:number;revenue:number}[];topSizes:{size:string;quantity:number}[];courier:{group:string;count:number}[];zones:{zone:string;orders:number;revenue:number}[]};
