import {money,type Product} from '@/lib/catalog';
export function SalePrice({p,className}:{p:Product;className?:string}){
 const compareAt=p.compareAtPrice||0,onSale=compareAt>p.price;
 return <span className={className}>{money(p.price)}{onSale&&<> <s className="compare-price">{money(compareAt)}</s> <span className="sale-badge">−{Math.round((1-p.price/compareAt)*100)}%</span></>}</span>;
}
