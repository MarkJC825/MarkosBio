import {NextResponse} from "next/server";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(req:Request){
 const upstream=process.env.CHEMINFORMATICS_SERVICE_URL,token=process.env.CHEMINFORMATICS_SERVICE_TOKEN;
 if(!upstream||!token)return NextResponse.json({error:"RDKit service is not connected. Configure CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN."},{status:503});
 let body:unknown;try{body=await req.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 try{const r=await fetch(new URL("/v1/ligands/batch-standardise",upstream),{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(55000)});const d=await r.json();return NextResponse.json(d,{status:r.status})}catch{return NextResponse.json({error:"RDKit batch service could not be reached."},{status:502})}
}