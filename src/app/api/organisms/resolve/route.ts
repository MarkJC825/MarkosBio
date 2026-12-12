import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
export const maxDuration = 30;
type J = Record<string, any>;
const groupOf = (lineage: string[], name: string) => {
 const s=[...lineage,name].join(" ").toLowerCase();
 if(/viruses|virus|virales|viridae/.test(s)) return "virus";
 if(/bacteria|bacterium|proteobacteria|firmicutes|actinomycetota|mycobacterium/.test(s)) return "bacterium";
 if(/archaea|archaeota|euryarchaeota/.test(s)) return "archaeon";
 if(/fungi|fungus|ascomycota|basidiomycota/.test(s)) return "fungus";
 if(/apicomplexa|kinetoplastida|amoebozoa|ciliophora|euglenozoa|protozoa/.test(s)) return "protozoan";
 if(/nematoda|platyhelminthes|trematoda|cestoda|acanthocephala/.test(s)) return "helminth";
 return "other";
};
async function ncbi(url:string):Promise<J>{
 const r=await fetch(url,{headers:{accept:"application/json","user-agent":"MARKOS-BIO/1.0"},cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!r.ok) throw new Error("NCBI Taxonomy HTTP "+r.status);
 return r.json() as Promise<J>;
}
async function taxon(id:number){
 const d=await ncbi("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=taxonomy&retmode=json&id="+id);
 const x=d.result?.[String(id)]; if(!x||x.error)return null;
 const lineage=String(x.lineage??"").split(";").map((v:string)=>v.trim()).filter(Boolean);
 const scientificName=String(x.scientificname??"");
 const synonyms=Array.isArray(x.othernames)?x.othernames.map(String):[];
 const normalized={taxId:id,scientificName,rank:String(x.rank??"no rank"),parentTaxId:Number(x.parenttaxid)||null,lineage,synonyms};
 return {...normalized,organismGroup:groupOf(lineage,scientificName),sourceUrl:"https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id="+id,sha256:createHash("sha256").update(JSON.stringify(normalized)).digest("hex")};
}
export async function POST(req:Request){
 let b:J;try{b=await req.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 const q=String(b.query??b.organism??"").trim().slice(0,180), chosen=b.taxonomyId?Number(b.taxonomyId):null;
 if(!q&&!(chosen !== null && Number.isSafeInteger(chosen)&&chosen>0))return NextResponse.json({error:"Enter a scientific name, synonym or NCBI Taxonomy ID."},{status:400});
 try{
  let ids:string[]=[];
  if(chosen)ids=[String(chosen)];
  else if(/^\d+$/.test(q))ids=[q];
  else {const s=await ncbi("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=taxonomy&retmode=json&retmax=12&term="+encodeURIComponent(q));ids=(s.esearchresult?.idlist??[]).map(String)}
  const candidates=(await Promise.all(ids.slice(0,12).map(x=>taxon(Number(x))))).filter(Boolean);
  if(!candidates.length)return NextResponse.json({status:"unresolved",submittedQuery:q,candidates:[],source:"NCBI Taxonomy",message:"No match returned by this source; this does not establish that the organism does not exist."});
  const exact=candidates.filter((x:any)=>x.scientificName.toLowerCase()===q.toLowerCase()||String(x.taxId)===q);
  const selected=chosen?candidates[0]:exact.length===1?exact[0]:null;
  if(!selected)return NextResponse.json({status:"ambiguous",submittedQuery:q,candidates,selectionRequired:true,source:"NCBI Taxonomy",message:"Select the correct taxon. Synonym and partial matches are not auto-confirmed."});
  const supabase=await createClient();const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user)return NextResponse.json({status:"resolved",taxon:selected,persistence:"not_saved"});
  const {data:members,error:memberError}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
  if(memberError||!members?.length)return NextResponse.json({status:"resolved",taxon:selected,persistence:"not_saved",message:"No research workspace membership found."});
  if(members.length!==1)return NextResponse.json({status:"resolved",taxon:selected,persistence:"not_saved",message:"Select one active workspace before saving."});
  const m=members[0] as {organisation_id:string;role:string};
  if(!["owner","admin","principal_investigator","researcher"].includes(m.role))return NextResponse.json({status:"resolved",taxon:selected,persistence:"not_saved",message:"Your workspace role cannot create organism records."});
  const {data:t,error:te}=await (supabase as any).from("organism_taxa").upsert({ncbi_taxonomy_id:selected.taxId,scientific_name:selected.scientificName,rank:selected.rank,parent_taxonomy_id:selected.parentTaxId,organism_group:selected.organismGroup,lineage:selected.lineage,synonyms:selected.synonyms,source_name:"NCBI Taxonomy",source_url:selected.sourceUrl,retrieved_at:new Date().toISOString(),last_checked_at:new Date().toISOString(),content_sha256:selected.sha256,taxon_status:"resolved"},{onConflict:"ncbi_taxonomy_id"}).select("id").single();
  if(te||!t)return NextResponse.json({error:"Taxon resolved but registry save failed.",detail:te?.message},{status:500});
  const {data:c,error:ce}=await (supabase as any).from("organism_contexts").insert({organisation_id:m.organisation_id,taxon_id:t.id,submitted_name:q||selected.scientificName,strain:typeof b.strain==="string"?b.strain.trim().slice(0,180)||null:null,isolate:typeof b.isolate==="string"?b.isolate.trim().slice(0,180)||null:null,lineage:typeof b.lineage==="string"?b.lineage.trim().slice(0,180)||null:null,serotype:typeof b.serotype==="string"?b.serotype.trim().slice(0,120)||null:null,genotype:typeof b.genotype==="string"?b.genotype.trim().slice(0,120)||null:null,host_context:typeof b.hostContext==="string"?b.hostContext.trim().slice(0,180)||null:null,specimen_context:typeof b.specimenContext==="string"?b.specimenContext.trim().slice(0,180)||null:null,resolution_status:(b.strain||b.isolate)?"resolved":(["virus","bacterium","protozoan","helminth"].includes(selected.organismGroup)?"needs_strain_confirmation":"resolved"),created_by:user.id}).select("id,resolution_status").single();
  if(ce||!c)return NextResponse.json({error:"Taxon saved but context creation failed.",detail:ce?.message},{status:500});
  return NextResponse.json({status:"resolved",taxon:selected,organismContext:c,persistence:"saved",limitations:["Taxon identity does not establish strain identity unless strain or isolate was supplied.","Taxonomy does not establish sequence identity, pathogenicity, biological function or target validity."]});
 }catch(e){return NextResponse.json({error:"NCBI Taxonomy unavailable.",detail:e instanceof Error?e.message:"Unknown source error"},{status:502})}
}
