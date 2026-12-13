import {pageMetadata} from '@/lib/page-metadata';
import {getSettings} from '@/lib/store-settings';
export function generateMetadata(){const s=getSettings();return pageMetadata('/terms',s.termsTitle,s.termsBody);}
export default function Page(){const s=getSettings();return <article className="section information"><span className="eyebrow">THE FINE PRINT</span><h1>{s.termsTitle}</h1><p className="preserve-lines">{s.termsBody}</p></article>;}
