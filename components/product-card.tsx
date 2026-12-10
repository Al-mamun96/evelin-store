'use client';
import Link from 'next/link';
import Image from 'next/image';

import { Product,money } from '@/lib/catalog';
import {SalePrice} from './sale-price';
import {Stars} from './stars';

export function ProductCard({product:p}:{product:Product}){

 return <article className="product-card"><div className="product-image"><Link href={'/products/'+p.id} aria-label={p.name+(p.badge?' — '+p.badge:'')}><Image src={p.image} alt={p.name+' in '+p.color} fill sizes="(max-width: 650px) 50vw, (max-width: 1000px) 33vw, 25vw"/>{p.badge&&<span className="product-badge">{p.badge}</span>}</Link></div><div className="product-meta"><span>{p.category}</span><span className="color-dot" style={{background:p.hex}} title={p.color}/></div><h3><Link href={'/products/'+p.id}>{p.name}</Link></h3>{p.rating&&p.rating.count>0&&<span className="card-rating"><Stars value={p.rating.average} size={13}/> {p.rating.average} ({p.rating.count})</span>}<SalePrice p={p} className="price"/></article>;
}
