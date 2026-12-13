import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'evelin-admin-'));
process.env.DATABASE_PATH=join(dir,'store.sqlite');process.env.SESSION_SECRET='local-test-only-secret-with-at-least-32-characters';
const {db,inventory}=await import('../lib/db.ts');
const {saveProduct,archiveProduct,getProduct,getProducts,adjustStock}=await import('../lib/products.ts');
const {getSettings,saveSettings,defaultSettings}=await import('../lib/store-settings.ts');
const {createOrder,editOrder,getOrder,setOrderStatus}=await import('../lib/orders.ts');
const {saveCourier,courierSettings,bookCourier,syncCourier,syncAllCourierOrders,startCourierAutoSync}=await import('../lib/steadfast.ts');
const sample=()=>({name:'Test Panjabi',category:'Panjabi',price:2000,image:'/images/panjabi.webp',color:'White',hex:'#ffffff',description:'Testing a sample product',fabric:'Cotton',sizes:['M','L'],active:true,initialStock:20});
const input=(id:string)=>({requestKey:randomUUID(),customer:'Test Customer',phone:'01712345678',address:'Test road, Dhaka, Bangladesh',zone:'dhaka',items:[{id,size:'M',quantity:2}],discount:100,advance:500});
test('product create/edit/delete/restore and public visibility',()=>{
 const p=saveProduct(sample());assert.ok(getProducts().some(x=>x.id===p.id));
 const edited=saveProduct({...p,name:'Updated product',price:2200});assert.equal(edited.version,2);
 assert.throws(()=>saveProduct({...p,name:'Stale edit'}));
 archiveProduct(p.id,edited.version!);assert.ok(!getProducts().some(x=>x.id===p.id));assert.equal(getProduct(p.id)?.deleted,true);
 archiveProduct(p.id,getProduct(p.id)!.version!,true);assert.equal(getProduct(p.id)?.active,false);assert.equal(getProduct(p.id)?.deleted,false);
});
test('settings, custom shipping zones and version conflicts',()=>{
 const settings=getSettings();saveSettings({...settings,heroTitle:'A new homepage title',zones:[...settings.zones,{id:'nearby',name:'Nearby Dhaka',fee:100}]});
 assert.equal(getSettings().heroTitle,'A new homepage title');assert.throws(()=>saveSettings(settings));
 const p=saveProduct(sample());const result=createOrder({...input(p.id),zone:'nearby'},true);assert.equal(getOrder(result.id)?.delivery,100);
});
test('order edit reconciles stock, preserves historical prices, recalculates COD',()=>{
 const p=saveProduct(sample()),created=createOrder(input(p.id),true),old=getOrder(created.id)!;
 saveProduct({...p,price:2500});
 const edited=editOrder(created.id,{...input(p.id),requestKey:old.request_key,version:old.version,items:[{id:p.id,size:'M',quantity:3},{id:p.id,size:'L',quantity:1}],zone:'outside',discount:200,advance:1000});
 assert.equal(edited.items[0].price,2000);assert.equal(edited.items[1].price,2500);assert.equal(edited.total,8430);assert.equal(edited.total-edited.advance,7430);
 assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='M')!.stock,17);assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='L')!.stock,19);
 assert.throws(()=>editOrder(created.id,{...input(p.id),version:old.version}));
});
test('failed edits roll back stock and order; cancellation restocks only once',()=>{
 const p=saveProduct(sample()),created=createOrder(input(p.id),true),old=getOrder(created.id)!;
 assert.throws(()=>editOrder(old.id,{...input(p.id),version:old.version,items:[{id:p.id,size:'M',quantity:99}]}));assert.equal(getOrder(old.id)!.version,old.version);assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='M')!.stock,18);
 setOrderStatus(old.id,'Cancelled');setOrderStatus(old.id,'Cancelled');assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='M')!.stock,20);
});
test('stock adjustment is checked against latest count and audited',()=>{
 const p=saveProduct(sample());adjustStock({id:p.id,size:'M',expectedStock:20,stock:30,reason:'New delivery'});assert.throws(()=>adjustStock({id:p.id,size:'M',expectedStock:20,stock:40,reason:'Stale count'}));assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='M')!.stock,30);
 assert.equal(db().prepare('SELECT reason FROM stock_log WHERE product_id=? ORDER BY id DESC').get(p.id)!.reason,'New delivery');
});
test('deleted products retain existing order records and cannot be bought',()=>{
 const p=saveProduct(sample()),o=createOrder(input(p.id),true);archiveProduct(p.id,p.version!);assert.equal(getOrder(o.id)!.items[0].name,p.name);assert.throws(()=>createOrder(input(p.id)));setOrderStatus(o.id,'Cancelled');assert.equal(inventory().find(i=>i.product_id===p.id&&i.size==='M')!.stock,20);
});
test('hero slides are ordered, capped, and keep the first slide as the banner',()=>{
  const settings=getSettings();
  const slides=[{id:'slide-a',image:'/images/editorial.webp',mobileImage:'/images/mobile-a.webp',alt:'Front view'},{id:'slide-b',image:'/images/panjabi.webp',alt:''},{id:'slide-c',image:'/images/jubba.webp',alt:''}];
  const saved=saveSettings({...settings,heroSlides:slides});
  assert.equal(saved.heroSlides.length,3);assert.equal(saved.heroImage,slides[0].image);
  assert.equal(saved.heroSlides[0].mobileImage,'/images/mobile-a.webp');assert.equal(saved.heroSlides[1].mobileImage,'');
  assert.deepEqual(getSettings().heroSlides.map((s:{id:string})=>s.id),['slide-a','slide-b','slide-c']);
  assert.equal(getSettings().heroSlides[0].alt,'Front view');
  const many=Array.from({length:9},(_,i)=>({id:'slide-'+i,image:'/images/editorial.webp',alt:''}));
  assert.throws(()=>saveSettings({...getSettings(),heroSlides:many}));
});
test('an empty or missing slide list falls back to a single banner',()=>{
  const saved=saveSettings({...getSettings(),heroSlides:[],heroImage:'/images/panjabi.webp'});
  assert.equal(saved.heroSlides.length,1);assert.equal(saved.heroSlides[0].image,'/images/panjabi.webp');assert.equal(saved.heroSlides[0].mobileImage,'');
  assert.equal(getSettings().heroImage,'/images/panjabi.webp');
});
test('legacy settings without heroSlides keep their existing banner',()=>{
  const legacy={...getSettings(),heroImage:'/images/katua.webp'};
  db().prepare("INSERT INTO settings VALUES ('store',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(legacy));
  const migrated=getSettings();
  assert.equal(migrated.heroImage,'/images/katua.webp');
  assert.equal(migrated.heroSlides.length,1);assert.equal(migrated.heroSlides[0].image,'/images/katua.webp');assert.equal(migrated.heroSlides[0].mobileImage,'');
});
test('mobile images are optional and preserved through save',()=>{
  const settings=getSettings();
  const slides=[{id:'slide-1',image:'/images/editorial.webp',mobileImage:'/images/mobile-1.webp',alt:'A'},{id:'slide-2',image:'/images/panjabi.webp',alt:'B'}];
  const saved=saveSettings({...settings,heroSlides:slides});
  assert.equal(saved.heroSlides[0].mobileImage,'/images/mobile-1.webp');assert.equal(saved.heroSlides[1].mobileImage,'');
  assert.equal(getSettings().heroSlides[0].mobileImage,'/images/mobile-1.webp');assert.equal(getSettings().heroSlides[1].mobileImage,'');
});
test('Steadfast credentials are encrypted and never exposed in settings',()=>{
 saveCourier({apiKey:'test-api-value',secretKey:'test-secret-value',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false});
 assert.equal(courierSettings().configured,true);const stored=String(db().prepare("SELECT value FROM settings WHERE key='steadfast'").get()!.value);assert.ok(!stored.includes('test-api'));assert.ok(!JSON.stringify(courierSettings()).includes('test-secret'));
 assert.throws(()=>saveCourier({apiKey:'x',secretKey:'y',baseUrl:'https://evil.example',autoBook:false}));
});
test('courier booking sends COD once, locks editing, and syncs delivery',async()=>{
 const p=saveProduct(sample()),o=createOrder(input(p.id),true);setOrderStatus(o.id,'Confirmed');let calls=0;const original=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{calls++;if(String(url).endsWith('/create_order')){const payload=JSON.parse(String(options?.body));assert.equal(payload.cod_amount,3480);return Response.json({status:200,consignment:{invoice:o.id,consignment_id:123,tracking_code:'TRACK-123',status:'in_review'}});}return Response.json({status:200,delivery_status:'delivered'});};
 try{await bookCourier(o.id);assert.equal(getOrder(o.id)!.courier?.consignment_id,'123');await assert.rejects(()=>bookCourier(o.id));assert.equal(calls,1);assert.throws(()=>editOrder(o.id,{...input(p.id),version:getOrder(o.id)!.version}));await syncCourier(o.id);assert.equal(getOrder(o.id)!.status,'Delivered');}finally{globalThis.fetch=original;}
});
test('uncertain courier timeout blocks retries and edits',async()=>{
 const p=saveProduct(sample()),o=createOrder(input(p.id),true);setOrderStatus(o.id,'Confirmed');const original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('timeout');};
 try{await assert.rejects(()=>bookCourier(o.id));assert.equal(getOrder(o.id)!.courier?.state,'unknown');await assert.rejects(()=>bookCourier(o.id));assert.throws(()=>editOrder(o.id,{...input(p.id),version:getOrder(o.id)!.version}));}finally{globalThis.fetch=original;}
});
test('homepage and footer content round-trips through settings',()=>{
  const s=getSettings();
  const saved=saveSettings({...s,heroFootnoteLeft:'A',heroFootnoteRight:'B',heroButtonUrl:'/shop/new',collectionsEyebrow:'EYE',productCardCta:'See more',faqItems:[{question:'Q1?',answer:'A1'}],serviceStrip:[{title:'T1',text:'X1'},{title:'T2',text:'X2'},{title:'T3',text:'X3'}],footerHelpLinks:[{label:'L1',href:'/a'},{label:'L2',href:'/b'},{label:'L3',href:'/c'},{label:'L4',href:'/d'}],mobileFooterLinks:[{label:'M1',href:'/1'},{label:'M2',href:'/2'},{label:'M3',href:'/3'},{label:'M4',href:'/4'}],footerTagline:'Custom tagline'});
  const read=getSettings();
  assert.equal(read.heroFootnoteLeft,'A');assert.equal(read.heroFootnoteRight,'B');assert.equal(read.heroButtonUrl,'/shop/new');
  assert.equal(read.collectionsEyebrow,'EYE');assert.equal(read.productCardCta,'See more');assert.equal(read.footerTagline,'Custom tagline');
  assert.equal(read.faqItems.length,1);assert.equal(read.faqItems[0].question,'Q1?');assert.equal(read.faqItems[0].answer,'A1');
  assert.equal(read.serviceStrip[0].title,'T1');assert.equal(read.footerHelpLinks[3].href,'/d');assert.equal(read.mobileFooterLinks[0].label,'M1');
  assert.equal(saved.version,s.version+1);
});
test('legacy store row without new keys falls back to defaults',()=>{
  const legacy:Record<string,unknown>={...getSettings()};
  for(const key of ['footerTagline','heroFootnoteLeft','serviceStrip','footerHelpLinks','mobileFooterLinks','faqItems','navHomeLabel','productCardCta'])delete legacy[key];
  db().prepare("INSERT INTO settings VALUES ('store',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(legacy));
  const read=getSettings();
  assert.equal(read.footerTagline,'Rooted in tradition.\nDesigned for the way you live.');
  assert.equal(read.heroFootnoteLeft,'01 — EVERYDAY ELEGANCE');
  assert.equal(read.serviceStrip.length,3);assert.equal(read.footerHelpLinks.length,4);assert.equal(read.mobileFooterLinks.length,4);assert.equal(read.faqItems.length,4);
  assert.equal(read.navHomeLabel,'Home');assert.equal(read.productCardCta,'Explore piece');
});
test('new homepage and footer fields are validated',()=>{
  const s=getSettings();
  assert.throws(()=>saveSettings({...s,heroButtonUrl:'shop'}));
  assert.throws(()=>saveSettings({...s,serviceStrip:[{title:'Only one',text:'x'}]}));
  assert.throws(()=>saveSettings({...s,footerHelpLinks:[{label:'L',href:'/a'}]}));
  assert.throws(()=>saveSettings({...s,faqItems:Array.from({length:9},(_,i)=>({question:'Q'+i,answer:'A'+i}))}));
});
test('defaults match the original hardcoded homepage and footer copy',()=>{
  const d=defaultSettings();
  assert.equal(d.heroFootnoteLeft,'01 — EVERYDAY ELEGANCE');assert.equal(d.heroFootnoteRight,'EST. 2026');
  assert.equal(d.heroSlideCaption,'THE ART OF UNDERSTATEMENT');assert.equal(d.collectionsEyebrow,'FIND YOUR EVERYDAY');
  assert.equal(d.featuredEyebrow,'THE CONSIDERED EDIT');assert.equal(d.storyEyebrow,'THE EVELIN PHILOSOPHY');
  assert.equal(d.faqEyebrow,'A LITTLE GUIDANCE');assert.equal(d.serviceStrip[0].title,'Considered details');
  assert.equal(d.footerHelpHeading,'Here to help');assert.equal(d.footerNoteTitle,'A wardrobe with meaning.');
  assert.equal(d.mobileFooterLinks[3].href,'/delivery');
});
test('product gallery and variations round-trip, and default for legacy rows',()=>{
 const p=saveProduct({...sample(),gallery:['/images/panjabi.webp','/images/jubba.webp'],variations:[{id:'var-1',label:'Maroon',image:'/images/kabli.webp'}],showVariations:false});
 const read=getProduct(p.id)!;
 assert.deepEqual(read.gallery,['/images/panjabi.webp','/images/jubba.webp']);
 assert.equal(read.variations!.length,1);assert.equal(read.variations![0].label,'Maroon');assert.equal(read.variations![0].image,'/images/kabli.webp');
 assert.equal(read.showVariations,false);
 const plain=getProduct(saveProduct(sample()).id)!;
 assert.deepEqual(plain.gallery,[]);assert.deepEqual(plain.variations,[]);assert.equal(plain.showVariations,true);
 assert.throws(()=>saveProduct({...sample(),gallery:['not-a-path']}));
 assert.throws(()=>saveProduct({...sample(),variations:[{id:'var-1',label:'X',image:'not-a-path'}]}));
});
test('courier auto-sync settings default on and round-trip',()=>{
 saveCourier({apiKey:'test-api-value',secretKey:'test-secret-value',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false});
 assert.equal(courierSettings().autoSync,true);assert.equal(courierSettings().syncIntervalMinutes,30);
 saveCourier({apiKey:'',secretKey:'',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false,autoSync:false,syncIntervalMinutes:60});
 assert.equal(courierSettings().autoSync,false);assert.equal(courierSettings().syncIntervalMinutes,60);
 assert.throws(()=>saveCourier({apiKey:'',secretKey:'',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false,syncIntervalMinutes:1}));
 saveCourier({apiKey:'',secretKey:'',baseUrl:'https://portal.steadfast.com.bd/api/v1',autoBook:false,autoSync:true,syncIntervalMinutes:30});
});
test('sync all updates booked orders, skips terminal ones, isolates failures',async()=>{
 const p=saveProduct(sample());
 const mk=async()=>{const o=createOrder(input(p.id),true);setOrderStatus(o.id,'Confirmed');return o;};
 const delivered=await mk(),transit=await mk(),failing=await mk();
 const original=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{const u=String(url);if(u.endsWith('/create_order')){const payload=JSON.parse(String(options?.body));return Response.json({status:200,consignment:{invoice:payload.invoice,consignment_id:456,tracking_code:'TRACK-456',status:'in_review'}});}if(u.includes('/status_by_invoice/'+delivered.id))return Response.json({status:200,delivery_status:'delivered'});if(u.includes('/status_by_invoice/'+transit.id))return Response.json({status:200,delivery_status:'in_transit'});throw new Error('provider down');};
 try{
  await bookCourier(delivered.id);await bookCourier(transit.id);await bookCourier(failing.id);
  const summary=await syncAllCourierOrders('manual');
  assert.ok(summary.checked>=3);assert.equal(summary.delivered,1);assert.ok(summary.errors>=1);
  assert.equal(getOrder(delivered.id)!.status,'Delivered');
  assert.equal(getOrder(transit.id)!.courier?.delivery_status,'in_transit');
  assert.equal(getOrder(failing.id)!.courier?.delivery_status,'in_review');
  assert.equal(courierSettings().lastSync?.source,'manual');
  const second=await syncAllCourierOrders('manual');
  assert.ok(second.checked<summary.checked);
 }finally{globalThis.fetch=original;}
});
test('auto-sync scheduler starts once and tolerates repeats',()=>{startCourierAutoSync();startCourierAutoSync();});
test('cost price stays admin-only and snapshots into order items',()=>{
 const p=saveProduct({...sample(),costPrice:900});
 assert.equal(getProducts('all').find(x=>x.id===p.id)?.costPrice,900);
 assert.equal(getProducts().find(x=>x.id===p.id)?.costPrice,undefined);
 const o=createOrder(input(p.id),true);
 assert.equal(getOrder(o.id)!.items[0].cost,900);
 saveProduct({...getProduct(p.id)!,costPrice:1000});
 const edited=editOrder(o.id,{...input(p.id),version:getOrder(o.id)!.version});
 assert.equal(edited.items[0].cost,900);
});
test('terms page settings default and survive legacy saved settings',()=>{
 const defaults=defaultSettings();
 assert.equal(defaults.termsTitle,'Terms & Conditions');
 assert.ok(defaults.termsBody.length>50);
 // A settings object saved before the Terms fields existed still parses:
 // getSettings merges stored values over defaults.
 const legacy:Record<string,unknown>={...getSettings()};delete legacy.termsTitle;delete legacy.termsBody;
 db().prepare("INSERT INTO settings VALUES ('store',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(legacy));
 const merged=getSettings();
 assert.equal(merged.termsTitle,'Terms & Conditions');
 assert.ok(merged.termsBody.length>50);
 const saved=saveSettings({...merged,termsBody:'Custom terms for this store.'});
 assert.equal(getSettings().termsBody,'Custom terms for this store.');
 assert.equal(saved.version,merged.version+1);
});
after(()=>{db().close();rmSync(dir,{recursive:true,force:true});});
