import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const revalidate = 3600;
const KEYWORDS = ["polymerase","protease","reductase","synthase","kinase","glycoprotein","helicase","integrase","neuraminidase","gyrase","topoisomerase"];
type Json = Record<string, any>;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const pathogenName = typeof body.pathogenName === "string" ? body.pathogenName.trim() : "";
    const pathogenType = String(body.pathogenType ?? "virus").toLowerCase();
    if (!pathogenName) return NextResponse.json({error:"Pathogen name is required."},{status:400});
    if (!["virus","bacterium","parasite"].includes(pathogenType)) return NextResponse.json({error:"Pathogen type must be virus, bacterium or parasite."},{status:400});
    const query = encodeURIComponent(`(organism_name:"${pathogenName}") AND (reviewed:true OR existence:1 OR existence:2)`);
    const response = await fetch(`https://rest.uniprot.org/uniprotkb/search?query=${query}&format=json&size=100`,{next:{revalidate:3600}});
    if (!response.ok) return NextResponse.json({error:`UniProt returned ${response.status}`},{status:502});
    const data = await response.json() as Json;
    const targets = await Promise.all((data.results ?? []).map(async (entry:Json) => {
      const accession = entry.primaryAccession as string;
      const proteinName = entry.proteinDescription?.recommendedName?.fullName?.value ?? entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ?? accession;
      const geneSymbol = entry.genes?.[0]?.geneName?.value ?? "";
      const pdbStructures = (entry.uniProtKBCrossReferences ?? []).filter((x:Json)=>x.database==="PDB").map((x:Json)=>({
        pdbId:x.id, method:x.properties?.find((p:Json)=>p.key==="Method")?.value ?? "",
        resolution:x.properties?.find((p:Json)=>p.key==="Resolution")?.value ?? "",
        chains:x.properties?.find((p:Json)=>p.key==="Chains")?.value ?? ""
      })).slice(0,10);
      const name=String(proteinName).toLowerCase();
      const keywordHits=KEYWORDS.filter(k=>name.includes(k));
      const reviewed=entry.entryType==="Swiss-Prot";
      const score=keywordHits.length*15+(pdbStructures.length?30:0)+(reviewed?20:0);
      return {accession,proteinName,geneSymbol,organism:entry.organism?.scientificName ?? pathogenName,
        taxonId:String(entry.organism?.taxonId ?? ""),sequence:entry.sequence?.value ?? "",
        sequenceLength:entry.sequence?.length ?? 0,reviewed,pdbStructures,recommendedPdb:pdbStructures[0] ?? null,
        druggabilityScore:score,keywordHits,rationale:pdbStructures.length
          ? `Annotated ${keywordHits[0] ?? "pathogen protein"} with ${pdbStructures.length} linked PDB structure(s). Structure identity, chain and resolution require review before docking.`
          : `Annotated ${keywordHits[0] ?? "pathogen protein"} (${entry.sequence?.length ?? 0} aa); no linked PDB entry was returned by UniProt.`};
    }));
    targets.sort((a:any,b:any)=>b.druggabilityScore-a.druggabilityScore);
    const rankedTargets=targets.slice(0,12);
    return NextResponse.json({pathogenName,pathogenType,source:"UniProt REST API",retrievedAt:new Date().toISOString(),suggestedTargets:rankedTargets,
      recommendedLibraryPack:pathogenType==="virus"?"broad_spectrum_antivirals":pathogenType==="bacterium"?"who_essential_antibacterials":"antimalarial_antiparasitic_panel",
      caveat:"Keyword and structure availability are triage signals, not validated druggability. Confirm taxonomy, essentiality, selectivity, structure quality and biological relevance before target nomination."});
  } catch(e) { return NextResponse.json({error:e instanceof Error?e.message:"Target discovery failed."},{status:500}); }
}

export async function PUT(req: Request) {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return NextResponse.json({error:"Sign in to register a target."},{status:401});
  const {data:members}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
  if(!members?.length) return NextResponse.json({error:"Research workspace membership required."},{status:403});
  const membership=members[0] as {organisation_id:string;role:string};
  if(!["owner","admin","principal_investigator","researcher"].includes(membership.role)) return NextResponse.json({error:"Insufficient workspace role."},{status:403});
  const body=await req.json();
  if(!body?.accession || !body?.proteinName || !body?.organism) return NextResponse.json({error:"A resolved UniProt accession, protein name and organism are required."},{status:400});
  const programmeId=typeof body.programmeId==="string"?body.programmeId:null;
  if(!programmeId) return NextResponse.json({error:"Select an active research programme before registering a pathogen target."},{status:400});
  const {data:programme,error:programmeError}=await supabase.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",membership.organisation_id).maybeSingle();
  if(programmeError||!programme) return NextResponse.json({error:"The selected programme does not belong to this workspace."},{status:403});
  const investigationId=typeof body.diseaseInvestigationId==="string"?body.diseaseInvestigationId:null;
  if(investigationId){const {data:investigation,error:investigationError}=await (supabase as any).from("disease_investigations").select("id").eq("id",investigationId).eq("organisation_id",membership.organisation_id).maybeSingle();if(investigationError||!investigation)return NextResponse.json({error:"The selected disease investigation does not belong to this workspace."},{status:403});}
  const target = {organisation_id:membership.organisation_id,programme_id:programmeId,disease_investigation_id:investigationId,preferred_name:body.proteinName,organism:body.organism,
    taxon_id:body.taxonId || null,uniprot_accession:body.accession,protein_sequence:body.sequence || null,
    target_class:"pathogen protein",structure_accession:body.recommendedPdb?.pdbId || null,
    structure_source:body.recommendedPdb?"RCSB PDB via UniProt cross-reference":null,
    biological_rationale:body.rationale || "Automatically discovered; scientific review required.",
    validation_status:"proposed",created_by:user.id};
  const {data,error}=await (supabase as any).from("targets").insert(target).select("id,preferred_name,uniprot_accession,structure_accession").single();
  if(error) return NextResponse.json({error:error.message},{status:400});
  return NextResponse.json({target:data},{status:201});
}
