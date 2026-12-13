'use client';
import {useState,FormEvent} from 'react';
import {Plus,Trash2,ArrowUp,ArrowDown,Eye,EyeOff} from 'lucide-react';
import type {Category} from '@/lib/categories';
import type {AdminData,Mutate} from './types';
/**
 * Manage the product categories that drive the storefront sidebar menu, the
 * shop filter tabs and the product editor's category picker. The owner can
 * add, rename, reorder, hide from the menu, or remove categories here; the
 * mobile sidebar and desktop nav follow this list and order.
 */
export function CategoryManager({data,mutate,busy}:{data:AdminData;mutate:Mutate;busy:boolean}){
  const [name,setName]=useState('');
  async function add(e:FormEvent){e.preventDefault();const value=name.trim();if(!value)return;const result=await mutate('/api/admin/categories',{name:value},'POST','Category added. It now appears in your storefront menu.');if(result)setName('');}
  return <><div className="studio-section-head"><div><h2>Categories</h2><p>Mobile sidebar মেনুর category এখান থেকে যোগ, নাম বদল, উপর-নিচে সাজানো, লুকানো বা মুছে ফেলুন।</p></div></div><form className="studio-card studio-form" onSubmit={add}><h3>Add a category</h3><label>Category name<input required maxLength={50} value={name} onChange={e=>setName(e.target.value)} placeholder="Panjabi, Jubba, Abaya…"/></label><p className="studio-hint">নতুন নাম যোগ করলে sidebar menu, shop filter ও product editor-এ দেখা যাবে।</p><button className="studio-primary" disabled={busy||!name.trim()}><Plus size={18}/> Add category</button></form><div className="studio-product-list">{data.categories.map((c,index)=><CategoryRow key={c.id} category={c} index={index} total={data.categories.length} mutate={mutate} busy={busy}/>)}</div>{!data.categories.length&&<div className="studio-empty">No categories yet. Add your first category above.</div>}</>;
}

function CategoryRow({category:c,index,total,mutate,busy}:{category:Category;index:number;total:number;mutate:Mutate;busy:boolean}){
  const [name,setName]=useState(c.name);
  const renamed=name.trim()&&name.trim()!==c.name;
  return <article><div className="product-list-main" style={{flex:1}}>
    <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
      <input aria-label={'Category name for '+c.name} maxLength={50} value={name} onChange={e=>setName(e.target.value)} style={{fontWeight:600}}/>
      {renamed&&<button className="studio-secondary" disabled={busy} onClick={()=>mutate('/api/admin/categories',{id:c.id,version:c.version,name:name.trim()},'PUT','Category renamed. Its products moved with it.')}>Rename</button>}
      {!c.menuVisible&&<small>Menu te lukano (hidden from sidebar)</small>}
    </div>
    <p>Products in this category appear under “{c.name}”.</p>
    <CategoryDescription category={c} mutate={mutate} busy={busy}/>
  </div><div className="row-actions">
    <button className="studio-icon" disabled={busy||index===0} aria-label={'Move '+c.name+' up in menu'} onClick={()=>mutate('/api/admin/categories',{id:c.id,direction:'up'},'PUT','Menu order updated.')}><ArrowUp size={18}/></button>
    <button className="studio-icon" disabled={busy||index===total-1} aria-label={'Move '+c.name+' down in menu'} onClick={()=>mutate('/api/admin/categories',{id:c.id,direction:'down'},'PUT','Menu order updated.')}><ArrowDown size={18}/></button>
    <button className="studio-icon" disabled={busy} aria-label={(c.menuVisible?'Hide ':'Show ')+c.name+' in menu'} title={c.menuVisible?'Sidebar theke lukao':'Sidebar e dekhao'} onClick={()=>mutate('/api/admin/categories',{id:c.id,version:c.version,menuVisible:!c.menuVisible},'PUT',c.menuVisible?'Category hidden from the sidebar menu.':'Category shown in the sidebar menu.')}>{c.menuVisible?<Eye size={18}/>:<EyeOff size={18}/>}</button>
    <button className="studio-icon danger" disabled={busy} aria-label={'Delete '+c.name} onClick={()=>{if(confirm('Remove the '+c.name+' category? Any products still using it must be moved first.'))mutate('/api/admin/categories',{id:c.id,version:c.version},'DELETE','Category removed from your storefront menu.');}}><Trash2 size={18}/></button>
  </div></article>;
}

function CategoryDescription({category,mutate,busy}:{category:Category;mutate:Mutate;busy:boolean}){
 const [text,setText]=useState(category.description||'');
 return <div style={{marginTop:8}}><textarea rows={2} maxLength={600} value={text} onChange={e=>setText(e.target.value)} placeholder="Collection description for Google & shoppers — e.g. Premium kids panjabi pajama sets for Eid, sizes 1–12 years, cash on delivery across Bangladesh." style={{width:'100%'}}/><div className="row-actions"><button className="studio-secondary" disabled={busy||text===(category.description||'')} onClick={()=>mutate('/api/admin/categories',{id:category.id,version:category.version,description:text},'PUT','Collection description saved.')}>Save description</button><small>{text.length}/600</small></div></div>;
}
