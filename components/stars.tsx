import {Star} from 'lucide-react';
export function Stars({value,size=16}:{value:number;size?:number}){
 return <span className="stars" role="img" aria-label={value+' out of 5 stars'}>{[1,2,3,4,5].map(n=><Star key={n} size={size} fill={n<=Math.round(value)?'currentColor':'none'} strokeWidth={1.4}/>)}</span>;
}
