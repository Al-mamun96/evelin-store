'use client';
import {useState,FormEvent} from 'react';
import {ExternalLink} from 'lucide-react';
import type {StoreSettings} from '@/lib/store-settings';
import type {Mutate} from './types';
/**
 * Editor for every dedicated content page — About, Contact, Privacy Policy,
 * Terms & Conditions, Delivery and Reviews. Title and full body for each
 * page live here in one place (the Privacy body is the privacyPolicy field
 * the storefront /privacy page renders), so nothing needs a second tab.
 */
export function PagesEditor({settings,mutate,busy}:{settings:StoreSettings;mutate:Mutate;busy:boolean}){
  const [value,setValue]=useState(settings);
  const field=(name:keyof StoreSettings)=>({value:String(value[name]),onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setValue({...value,[name]:e.target.value})});
  async function submit(e:FormEvent){e.preventDefault();await mutate('/api/admin/settings',value,'PUT','Saved. Your storefront now uses these settings.');}
  return <form onSubmit={submit} className="studio-form"><div className="studio-section-head"><div><h2>Content pages</h2><p>About, Contact, Privacy Policy, Terms &amp; Conditions, Delivery ও Reviews — সব পেজের title ও পুরো লেখা এখান থেকেই বদলান।</p></div><div className="row-actions"><a href="/" target="_blank" rel="noreferrer" className="studio-secondary">View store <ExternalLink size={16}/></a><button className="studio-primary" disabled={busy}>{busy?'Saving…':'Save changes'}</button></div></div><div className="editor-columns"><div>
    <section className="studio-card"><h3>About Us page <a href="/about" target="_blank" rel="noreferrer" className="studio-page-link">/about <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('aboutTitle')}/></label><label>About text<textarea rows={8} maxLength={5000} {...field('aboutBody')}/><small>নতুন লাইন দিতে Enter চাপুন।</small></label></section>
    <section className="studio-card"><h3>Contact Us page <a href="/contact" target="_blank" rel="noreferrer" className="studio-page-link">/contact <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('contactTitle')}/></label><label>Intro text<textarea rows={4} maxLength={5000} {...field('contactBody')}/></label><p className="studio-hint">ফোন, ইমেইল, ঠিকানা ও সোশ্যাল লিংক Store settings ট্যাব থেকে বদলান।</p></section>
    <section className="studio-card"><h3>Reviews page <a href="/reviews" target="_blank" rel="noreferrer" className="studio-page-link">/reviews <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('reviewsTitle')}/></label><label>Intro text<textarea rows={3} maxLength={5000} {...field('reviewsBody')}/></label><p className="studio-hint">কাস্টমার রিভিউগুলো Store settings ট্যাবে যোগ বা মুছুন।</p></section>
  </div><div>
    <section className="studio-card"><h3>Privacy Policy page <a href="/privacy" target="_blank" rel="noreferrer" className="studio-page-link">/privacy <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('privacyTitle')}/></label><label>Privacy policy text<textarea rows={10} maxLength={5000} {...field('privacyPolicy')}/><small>নতুন লাইন দিতে Enter চাপুন।</small></label></section>
    <section className="studio-card"><h3>Terms &amp; Conditions page <a href="/terms" target="_blank" rel="noreferrer" className="studio-page-link">/terms <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('termsTitle')}/></label><label>Terms text<textarea rows={10} maxLength={5000} {...field('termsBody')}/><small>নতুন লাইন দিতে Enter চাপুন।</small></label></section>
    <section className="studio-card"><h3>Delivery Policy page <a href="/delivery" target="_blank" rel="noreferrer" className="studio-page-link">/delivery <ExternalLink size={13}/></a></h3><label>Page title<input maxLength={180} {...field('deliveryTitle')}/></label><label>Delivery policy text<textarea rows={6} maxLength={5000} {...field('deliveryPolicy')}/></label></section>
  </div></div></form>;
}
