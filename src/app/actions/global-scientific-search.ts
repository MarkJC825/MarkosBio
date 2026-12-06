"use server";
import {createClient} from "@/lib/supabase/server";
type SearchResult={kind:string;id:string;title:string;detail:string;href:string};
export async function globalScientificSearch(query:string){
 const q=String(query||"").trim().slice(0,100);
 if(q.length<2)return {ok:true as const,results:[] as SearchResult[]};
 const db=(await createClient()) as any,{data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return {ok:false as const,message:"Sign in to search.",results:[] as SearchResult[]};
 const {data:members,error}=await db.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(error||!members?.length)return {ok:false as const,message:"No accessible research workspace.",results:[] as SearchResult[]};
 if(members.length!==1)return {ok:false as const,message:"Select one active workspace.",results:[] as SearchResult[]};
 const org=members[0].organisation_id,pattern="%"+q.replace(/[%_,]/g," ")+"%";
 const specs=[
  {kind:"Programmes",table:"programmes",columns:"id,name,disease_area",field:"name",href:"/programmes"},
  {kind:"Genes",table:"genes",columns:"id,gene_symbol,gene_name,organism",field:"gene_symbol",href:"/literature-sources"},
  {kind:"Proteins",table:"proteins",columns:"id,protein_name,uniprot_id,organism",field:"protein_name",href:"/literature-sources"},
  {kind:"Biological targets",table:"biological_targets",columns:"id,target_classification,therapeutic_rationale",field:"target_classification",href:"/literature-sources"},
  {kind:"Targets / structures",table:"targets",columns:"id,preferred_name,structure_accession,gene_symbol,organism",field:"preferred_name",href:"/targets"},
  {kind:"Compounds",table:"compounds",columns:"id,preferred_name,inchikey,molecular_formula",field:"preferred_name",href:"/compounds"},
  {kind:"Literature",table:"literature_sources",columns:"id,title,doi,pmid",field:"title",href:"/literature-sources"},
  {kind:"Experiments",table:"experiments",columns:"id,name,experiment_type",field:"name",href:"/experiments"},
  {kind:"Scientific candidates",table:"scientific_candidates",columns:"id,label,candidate_type,status",field:"label",href:"/scientific-candidates"},
  {kind:"Research artefacts",table:"research_artifacts",columns:"id,label,research_category,verification_status,checksum_sha256",field:"label",href:"/research-artefacts"}
 ] as const;
 const matches=await Promise.all(specs.map(async s=>{
  const {data,error}=await (db.from(s.table as never) as any).select(s.columns).eq("organisation_id",org).ilike(s.field,pattern).limit(8);
  if(error)return [] as SearchResult[];
  return (data||[]).map((r:Record<string,unknown>)=>({kind:s.kind,id:String(r.id),title:String(r[s.field]||r.label||r.name||r.title||s.kind),detail:[r.organism,r.structure_accession,r.uniprot_id,r.inchikey,r.doi,r.pmid,r.status,r.verification_status].filter(Boolean).join(" · "),href:s.href}));
 }));
 // PDB accessions and UniProt IDs are identifiers, not names.
 const {data:structureRows}=await db.from("targets").select("id,preferred_name,structure_accession,organism").eq("organisation_id",org).ilike("structure_accession",pattern).limit(5);
 const structures=(structureRows||[]).map((r:Record<string,any>)=>({kind:"Targets / structures",id:r.id,title:r.preferred_name,detail:[r.structure_accession,r.organism].filter(Boolean).join(" · "),href:"/targets"}));
 const {data:proteinRows}=await db.from("proteins").select("id,protein_name,uniprot_id,organism").eq("organisation_id",org).ilike("uniprot_id",pattern).limit(5);
 const proteins=(proteinRows||[]).map((r:Record<string,any>)=>({kind:"Proteins",id:r.id,title:r.protein_name,detail:[r.uniprot_id,r.organism].filter(Boolean).join(" · "),href:"/literature-sources"}));
 return {ok:true as const,results:[...matches.flat(),...structures,...proteins].filter((r:SearchResult,i:number,a:SearchResult[])=>a.findIndex((x:SearchResult)=>x.kind===r.kind&&x.id===r.id)===i).slice(0,50)};
}
