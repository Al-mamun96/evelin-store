import {captureLead,getLeadByToken} from '@/lib/checkouts';
import {failure,readJson} from '@/lib/admin-api';
export async function POST(request:Request){try{return Response.json(captureLead(await readJson(request)),{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
export async function GET(request:Request){const token=new URL(request.url).searchParams.get('token')||'';const lead=token?getLeadByToken(token):undefined;if(!lead)return Response.json({error:'This checkout link has expired.'},{status:404,headers:{'Cache-Control':'no-store'}});return Response.json(lead,{headers:{'Cache-Control':'no-store'}});}
