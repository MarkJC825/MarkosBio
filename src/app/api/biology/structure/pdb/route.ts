import { NextResponse } from "next/server";
export const runtime="nodejs";
export async function POST(request:Request){
 let body:unknown;try{body=await request.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 const id=typeof body==="object"&&body!==null&&"pdbId" in body?String((body as {pdbId:unknown}).pdbId??"").trim().toUpperCase():"";
 if(!/^[0-9][A-Z0-9]{3}$/.test(id))return NextResponse.json({error:"Enter a valid four-character PDB ID."},{status:422});
 try{
  const response=await fetch("https://files.rcsb.org/download/"+id+".pdb",{cache:"no-store",signal:AbortSignal.timeout(20000)});
  if(response.status===404)return NextResponse.json({error:"PDB entry not found."},{status:404});
  if(!response.ok)return NextResponse.json({error:"RCSB PDB download failed."},{status:502});
  const pdb=await response.text();if(pdb.length>8_000_000)return NextResponse.json({error:"PDB file exceeds the 8 MB inspection limit."},{status:413});
  if(!pdb.includes("ATOM  ")&&!pdb.includes("HETATM"))return NextResponse.json({error:"RCSB response did not contain legacy PDB coordinate records."},{status:422});
  return NextResponse.json({pdbId:id,pdb,source:"RCSB PDB",sourceUrl:"https://www.rcsb.org/structure/"+id});
 }catch{return NextResponse.json({error:"Could not reach RCSB PDB."},{status:502})}
}
