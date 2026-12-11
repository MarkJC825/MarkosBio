import {NextResponse} from "next/server";
import {CURATED_COMPOUND_RECORDS,REPURPOSING_PACKS} from "@/lib/repurposing-packs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 const key=new URL(req.url).searchParams.get("key")??"";
 const pack=REPURPOSING_PACKS[key];
 if(!pack)return NextResponse.json({error:"Unknown pack",available:Object.values(REPURPOSING_PACKS).map(p=>({key:p.key,name:p.name,pathogenClass:p.pathogenClass}))},{status:404});
 const byName=new Map(CURATED_COMPOUND_RECORDS.map(record=>[record.preferred_name.toLowerCase(),record]));
 const compounds=pack.compounds.flatMap(name=>{
  const record=byName.get(name.toLowerCase());
  return record?[{preferredName:record.preferred_name,submittedSmiles:record.submitted_smiles,canonicalSmiles:record.submitted_smiles,isomericSmiles:record.submitted_smiles,pubchemCid:record.pubchem_cid,inchiKey:record.inchikey,sourceReference:record.source_reference,verified:true}]:[];
 });
 const importedNames=new Set(compounds.map(item=>item.preferredName.toLowerCase()));
 const unresolved=pack.compounds.filter(name=>!importedNames.has(name.toLowerCase()));
 return NextResponse.json({...pack,compounds,verifiedCount:compounds.length,unresolved,source:"Embedded PubChem compound records",externalLookups:0});
}
