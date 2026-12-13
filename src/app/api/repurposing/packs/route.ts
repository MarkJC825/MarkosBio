import {NextResponse} from "next/server";
import {CURATED_COMPOUND_RECORDS,REPURPOSING_PACKS} from "@/lib/repurposing-packs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
type PubChemProperty={CID:number;CanonicalSMILES?:string;IsomericSMILES?:string;InChIKey?:string;MolecularFormula?:string;MolecularWeight?:string|number};
export async function GET(req:Request){
 const key=new URL(req.url).searchParams.get("key")??"";
 const pack=REPURPOSING_PACKS[key];
 if(!pack)return NextResponse.json({error:"Unknown pack",available:Object.values(REPURPOSING_PACKS).map(p=>({key:p.key,name:p.name,pathogenClass:p.pathogenClass}))},{status:404});
 const byName=new Map(CURATED_COMPOUND_RECORDS.map(record=>[record.preferred_name.toLowerCase(),record]));
 const selected=pack.compounds.flatMap(name=>{const record=byName.get(name.toLowerCase());return record?[{name,record}]:[];});
 const unresolved=pack.compounds.filter(name=>!byName.has(name.toLowerCase()));
 if(!selected.length)return NextResponse.json({...pack,compounds:[],verifiedCount:0,unresolved,source:"PubChem PUG REST",retrievedAt:new Date().toISOString()});
 const ids=selected.map(item=>item.record.pubchem_cid);
 try{
  const url="https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/"+ids.join(",")+"/property/CanonicalSMILES,IsomericSMILES,InChIKey,MolecularFormula,MolecularWeight/JSON";
  const response=await fetch(url,{headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(20000)});
  if(!response.ok)return NextResponse.json({error:"PubChem PUG REST returned HTTP "+response.status+". The embedded reference identifiers were not substituted for a live retrieval."},{status:502});
  const payload=await response.json() as {PropertyTable?:{Properties?:PubChemProperty[]}};
  const properties=new Map((payload.PropertyTable?.Properties??[]).map(item=>[Number(item.CID),item]));
  const compounds:Array<Record<string,unknown>>=[];
  for(const {record} of selected){
   const property=properties.get(record.pubchem_cid);
   if(!property||!property.CanonicalSMILES||!property.InChIKey||property.InChIKey!==record.inchikey){unresolved.push(record.preferred_name+" (PubChem identity or structure could not be verified)");continue;}
   compounds.push({preferredName:record.preferred_name,submittedSmiles:property.IsomericSMILES??property.CanonicalSMILES,canonicalSmiles:property.CanonicalSMILES,isomericSmiles:property.IsomericSMILES??property.CanonicalSMILES,pubchemCid:record.pubchem_cid,inchiKey:property.InChIKey,molecularFormula:property.MolecularFormula??null,molecularWeight:property.MolecularWeight??null,sourceReference:"https://pubchem.ncbi.nlm.nih.gov/compound/"+record.pubchem_cid,source:"PubChem PUG REST",verified:true});
  }
  return NextResponse.json({...pack,compounds,verifiedCount:compounds.length,unresolved,source:"Live PubChem PUG REST property retrieval",retrievedAt:new Date().toISOString(),externalLookups:1});
 }catch(error){return NextResponse.json({error:error instanceof Error&&error.name==="TimeoutError"?"PubChem retrieval timed out. No embedded structure data was substituted.":"Could not retrieve or verify compound structures from PubChem. No embedded structure data was substituted."},{status:502});}
}
