import { NextResponse } from "next/server";
export const runtime="nodejs";
export const maxDuration=30;
const LIMIT=20*1024*1024;
export async function POST(request:Request){
 const upstream=process.env.DOCKING_SERVICE_URL;
 const token=process.env.DOCKING_SERVICE_TOKEN;
 if(!upstream||!token)return NextResponse.json({error:"Docking engine is not connected. Configure DOCKING_SERVICE_URL and DOCKING_SERVICE_TOKEN in the Vercel project settings."},{status:503});
 const raw=await request.text();
 if(raw.length>LIMIT*2)return NextResponse.json({error:"Request exceeds the configured payload limit."},{status:413});
 let body:unknown;try{body=JSON.parse(raw)}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 try{
  const response=await fetch(new URL("/v1/dock",upstream),{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(25000)});
  const payload=await response.json();
  return NextResponse.json(payload,{status:response.status});
 }catch{return NextResponse.json({error:"Docking request timed out or the engine could not be reached. Long-running jobs require the durable worker queue; do not repeatedly resubmit without checking job status."},{status:504})}
}