import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const revalidate = 3600;
const KEYWORDS = ["polymerase","protease","reductase","synthase","kinase","glycoprotein","helicase","integrase","neuraminidase","gyrase","topoisomerase"];
type Json = Record<string, any>;

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2,"0")).join("");
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const pathogenName = typeof body.pathogenName === "string" ? body.pathogenName.trim() : "";
    const pathogenType = String(body.pathogenType ?? "unknown").toLowerCase();
    if (!pathogenName) return NextResponse.json({error:"Pathogen name is required."},{status:400});
    if (!["virus","bacterium","parasite","protozoan","helminth","fungus","archaea","other","unknown","human_target"].includes(pathogenType)) return NextResponse.json({error:"Select a supported organism class or Unknown."},{status:400});
    const safeName = pathogenName.replace(/["\\\\]/g," ").slice(0,180);
    const uniprotQuery = pathogenType === "human_target"
      ? 'organism_id:9606 AND (protein_name:"' + safeName + '" OR gene:"' + safeName + '") AND (reviewed:true OR existence:1 OR existence:2)'
      : '(organism_name:"' + safeName + '") AND (reviewed:true OR existence:1 OR existence:2)';
    const query = encodeURIComponent(uniprotQuery);
    const response = await fetch("https://rest.uniprot.org/uniprotkb/search?query=" + query + "&format=json&size=100",{next:{revalidate:3600}});
    if (!response.ok) return NextResponse.json({error:"UniProt returned " + response.status},{status:502});
    const data = await response.json() as Json;
    const targets = await Promise.all((data.results ?? []).map(async (entry:Json) => {
      const accession = entry.primaryAccession as string;
      const proteinName = entry.proteinDescription?.recommendedName?.fullName?.value ?? entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ?? accession;
      const geneSymbol = entry.genes?.[0]?.geneName?.value ?? "";
      const pdbStructures = (entry.uniProtKBCrossReferences ?? []).filter((x:Json)=>x.database==="PDB").map((x:Json)=>({
        pdbId:x.id, method:x.properties?.find((p:Json)=>p.key==="Method")?.value ?? "",
        resolution:x.properties?.find((p:Json)=>p.key==="Resolution")?.value ?? "",
        chains:x.properties?.find((p:Json)=>p.key==="Chains")?.value ?? ""
      })).sort((a:Json,b:Json)=>{
        const ar=Number.parseFloat(String(a.resolution).replace(/[^0-9.]/g,""));
        const br=Number.parseFloat(String(b.resolution).replace(/[^0-9.]/g,""));
        if(Number.isFinite(ar)&&Number.isFinite(br))return ar-br;
        if(Number.isFinite(ar))return -1;
        if(Number.isFinite(br))return 1;
        return String(a.pdbId).localeCompare(String(b.pdbId));
      }).slice(0,10);
      const keywordHits=KEYWORDS.filter(k=>String(proteinName).toLowerCase().includes(k));
      const reviewed=entry.entryType==="Swiss-Prot";
      const score=keywordHits.length*15+(pdbStructures.length?30:0)+(reviewed?20:0);
      return {accession,proteinName,geneSymbol,organism:entry.organism?.scientificName ?? pathogenName,
        taxonId:String(entry.organism?.taxonId ?? ""),sequence:entry.sequence?.value ?? "",
        sequenceLength:entry.sequence?.length ?? 0,reviewed,pdbStructures,recommendedPdb:pdbStructures[0] ?? null,
        druggabilityScore:score,keywordHits,rationale:pdbStructures.length
          ? "Annotated " + (keywordHits[0] ?? "pathogen protein") + " with " + pdbStructures.length + " linked PDB structure(s). Structure identity, chain and resolution require review before docking."
          : "Annotated " + (keywordHits[0] ?? "pathogen protein") + " (" + (entry.sequence?.length ?? 0) + " aa); no linked PDB entry was returned by UniProt."};
    }));
    targets.sort((a:any,b:any)=>b.druggabilityScore-a.druggabilityScore);
    return NextResponse.json({pathogenName,pathogenType,source:"UniProt REST API",retrievedAt:new Date().toISOString(),suggestedTargets:targets.slice(0,12),
      recommendedLibraryPack:pathogenType==="virus"?"broad_spectrum_antivirals":pathogenType==="bacterium"?"who_essential_antibacterials":["parasite","protozoan","helminth"].includes(pathogenType)?"antimalarial_antiparasitic_panel":pathogenType==="fungus"?"antifungal_panel":null,
      caveat:"Keyword and structure availability are triage signals, not validated druggability. Confirm taxonomy, essentiality, selectivity, structure quality and biological relevance before target nomination."});
  } catch(e) { return NextResponse.json({error:e instanceof Error?e.message:"Target discovery failed."},{status:500}); }
}

export async function PUT(req: Request) {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return NextResponse.json({error:"Sign in to register a target."},{status:401});
  const {data:members,error:membershipError}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
  if(membershipError||!members?.length) return NextResponse.json({error:"Research workspace membership required."},{status:403});
  const membership=members[0] as {organisation_id:string;role:string};
  if(!["owner","admin","principal_investigator","researcher"].includes(membership.role)) return NextResponse.json({error:"Insufficient workspace role."},{status:403});
  const body=await req.json();
  const pathogenType=String(body.pathogenType??"unknown").toLowerCase();
  if(!["virus","bacterium","parasite","protozoan","helminth","fungus","archaea","other","unknown","human_target"].includes(pathogenType)) return NextResponse.json({error:"Unsupported target discovery mode."},{status:400});
  const accession=typeof body.accession==="string"?body.accession.trim():"";
  const proteinName=typeof body.proteinName==="string"?body.proteinName.trim():"";
  const organism=typeof body.organism==="string"?body.organism.trim():"";
  const sequence=typeof body.sequence==="string"?body.sequence.replace(/^>.*$/m,"").replace(/\s+/g,"").toUpperCase():"";
  if(!accession||!proteinName||!organism||!sequence) return NextResponse.json({error:"A resolved UniProt accession, protein identity and full FASTA sequence are required."},{status:400});
  if(!/^[ACDEFGHIKLMNPQRSTVWYBXZJUO*]+$/.test(sequence)||sequence.length<10||sequence.length>200000) return NextResponse.json({error:"The UniProt protein sequence failed format validation."},{status:400});
  if(pathogenType==="human_target"&&(String(body.taxonId??"")!=="9606"||organism!=="Homo sapiens")) return NextResponse.json({error:"Human disease-associated targets must resolve to Homo sapiens (NCBI Taxonomy 9606)."} ,{status:400});
  const diseaseAssociation=body.diseaseAssociation&&typeof body.diseaseAssociation==="object"?body.diseaseAssociation:null;
  if(pathogenType==="human_target"&&(!diseaseAssociation||diseaseAssociation.source!=="Open Targets Platform 26.12"||!diseaseAssociation.diseaseId||!diseaseAssociation.diseaseName||!Number.isFinite(Number(diseaseAssociation.score)))) return NextResponse.json({error:"Human targets require a source-backed Open Targets disease association."},{status:400});
  const programmeId=typeof body.programmeId==="string"?body.programmeId:null;
  if(!programmeId) return NextResponse.json({error:"Select an active research programme before registering a pathogen target."},{status:400});
  const {data:programme,error:programmeError}=await supabase.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",membership.organisation_id).maybeSingle();
  if(programmeError||!programme) return NextResponse.json({error:"The selected programme does not belong to this workspace."},{status:403});
  const investigationId=typeof body.diseaseInvestigationId==="string"?body.diseaseInvestigationId:null;
  if(!investigationId) return NextResponse.json({error:"Select a saved disease investigation before registering a pathogen target."},{status:400});
  const {data:investigation,error:investigationError}=await (supabase as any).from("disease_investigations").select("id,programme_id").eq("id",investigationId).eq("organisation_id",membership.organisation_id).maybeSingle();
  if(investigationError||!investigation) return NextResponse.json({error:"The selected disease investigation does not belong to this workspace."},{status:403});
  const {data:programmeLink,error:linkError}=await (supabase as any).from("disease_investigation_programmes").select("id").eq("disease_investigation_id",investigationId).eq("programme_id",programmeId).eq("organisation_id",membership.organisation_id).maybeSingle();
  if(linkError||(!programmeLink&&investigation.programme_id!==programmeId)) return NextResponse.json({error:"The selected programme is not linked to this disease investigation."},{status:403});
  let verifiedProteinName=proteinName;
  let verifiedGeneSymbol=String(body.geneSymbol??"");
  let verifiedOrganism=organism;
  let verifiedTaxonId=String(body.taxonId??"");
  let verifiedSequence=sequence;
  let verifiedDiseaseAssociation: {diseaseId:string;diseaseName:string;score:number;datasourceScores:Array<{id:string;score:number}>;source:string}|null=null;
  let verifiedGeneAssociations: Array<{geneSymbol:string;geneName:string;ensemblId:string;associationScore:number;datasourceScores:Array<{id:string;score:number}>}> = [];\n  let verifiedUniProtEntryType = "not assessed";\n  let verifiedUniProtReviewed: boolean | null = null;\n  let verifiedPdbReferences: string[] = [];
  let pdbId=typeof body.recommendedPdb?.pdbId==="string"?body.recommendedPdb.pdbId.toUpperCase():null;

  if(pathogenType==="human_target"){
    const associationQuery='query VerifyDiseaseTarget($diseaseId: String!) { disease(efoId: $diseaseId) { id name associatedTargets(page: { index: 0, size: 100 }, sort: { key: "score", direction: DESCENDING }) { rows { score datasourceScores { id score } target { id approvedSymbol } } } } }';
    const associationResponse=await fetch("https://api.2612.platform.opentargets.org/graphql",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({query:associationQuery,variables:{diseaseId:String(diseaseAssociation.diseaseId)}}),signal:AbortSignal.timeout(20000),cache:"no-store"});
    if(!associationResponse.ok) return NextResponse.json({error:"Could not independently verify the Open Targets disease association."},{status:502});
    const associationPayload=await associationResponse.json() as any;
    if(associationPayload.errors?.length) return NextResponse.json({error:"Open Targets verification failed: "+associationPayload.errors.map((item:any)=>item.message).join("; ")},{status:502});
    const resolvedDisease=associationPayload.data?.disease;
    const submittedMappings = Array.isArray(body.geneAssociations) && body.geneAssociations.length
      ? body.geneAssociations : [{ geneSymbol: verifiedGeneSymbol, geneName: body.geneName ?? "", ensemblId: body.ensemblId }];
    const currentRows = resolvedDisease?.associatedTargets?.rows ?? [];
    verifiedGeneAssociations = submittedMappings.flatMap((mapping:any) => {
      const row = currentRows.find((item:any) => item.target?.id === mapping.ensemblId
        && String(item.target?.approvedSymbol ?? "").toUpperCase() === String(mapping.geneSymbol ?? "").toUpperCase());
      return row ? [{ geneSymbol:String(row.target.approvedSymbol), geneName:String(mapping.geneName ?? ""),
        ensemblId:String(row.target.id), associationScore:Number(row.score), datasourceScores:row.datasourceScores ?? [] }] : [];
    });
    if(!verifiedGeneAssociations.some(mapping => mapping.ensemblId === String(body.ensemblId)
      && mapping.geneSymbol.toUpperCase() === verifiedGeneSymbol.toUpperCase())) {
      return NextResponse.json({error:"The selected Ensembl gene is not present in the current Open Targets disease-association results. Refresh discovery before registering."},{status:409});
    }
    const verifiedRow = currentRows.find((row:any) => row.target?.id === body.ensemblId
      && String(row.target?.approvedSymbol ?? "").toUpperCase() === verifiedGeneSymbol.toUpperCase());
    verifiedDiseaseAssociation={diseaseId:resolvedDisease.id,diseaseName:resolvedDisease.name,score:Number(verifiedRow.score),datasourceScores:verifiedRow.datasourceScores??[],source:"Open Targets Platform 26.12"};

    const proteinResponse=await fetch("https://rest.uniprot.org/uniprotkb/"+encodeURIComponent(accession)+".json",{signal:AbortSignal.timeout(20000),cache:"no-store"});
    if(!proteinResponse.ok) return NextResponse.json({error:"UniProtKB could not independently verify accession "+accession+"."},{status:502});
    const proteinEntry=await proteinResponse.json() as any;
    const authoritativeSequence=String(proteinEntry.sequence?.value??"").replace(/\\s+/g,"").toUpperCase();
    const authoritativeGenes=(proteinEntry.genes??[]).map((gene:any)=>String(gene.geneName?.value??"").toUpperCase());
    if(proteinEntry.primaryAccession!==accession||String(proteinEntry.organism?.taxonId??"")!=="9606"||!authoritativeGenes.includes(verifiedGeneSymbol.toUpperCase())||authoritativeSequence!==sequence){
      return NextResponse.json({error:"UniProtKB accession, human taxonomy, gene symbol and submitted sequence did not all match. Refresh discovery and retry."},{status:409});
    }
    verifiedProteinName=proteinEntry.proteinDescription?.recommendedName?.fullName?.value??proteinEntry.proteinDescription?.submissionNames?.[0]?.fullName?.value??proteinName;\n    verifiedUniProtEntryType=String(proteinEntry.entryType??"unknown");\n    verifiedUniProtReviewed=proteinEntry.entryType==="UniProtKB reviewed (Swiss-Prot)";
    verifiedOrganism=String(proteinEntry.organism?.scientificName??"Homo sapiens");
    verifiedTaxonId="9606";
    const verifiedPdbIds=(proteinEntry.uniProtKBCrossReferences??[]).filter((item:any)=>item.database==="PDB").map((item:any)=>String(item.id).toUpperCase());\n    verifiedPdbReferences=verifiedPdbIds;
    if(pdbId&&!verifiedPdbIds.includes(pdbId)) pdbId=null;
  }

  const {data:existingTarget}=await (supabase as any).from("targets").select("id").eq("organisation_id",membership.organisation_id).eq("disease_investigation_id",investigationId).eq("uniprot_accession",accession).maybeSingle();
  if(existingTarget) return NextResponse.json({error:"This UniProt accession is already registered for the selected disease investigation.",existingTargetId:existingTarget.id},{status:409});
  const sequenceHash=await sha256(verifiedSequence);
  const targetPayload={
    organisation_id:membership.organisation_id,programme_id:programmeId,disease_investigation_id:investigationId,
    preferred_name:verifiedProteinName,gene_symbol:verifiedGeneSymbol||null,organism:verifiedOrganism,taxon_id:verifiedTaxonId||null,
    uniprot_accession:accession,protein_sequence:verifiedSequence,sequence_checksum:sequenceHash,
    target_class:pathogenType==="human_target"?"human disease-associated protein":"pathogen protein",structure_accession:pdbId,
    structure_source:pdbId?"RCSB PDB via UniProt cross-reference":null,
    biological_rationale:pathogenType==="human_target"
      ?"Disease-associated human protein mapped through Open Targets 26.12 ("+verifiedDiseaseAssociation?.diseaseName+", "+verifiedDiseaseAssociation?.diseaseId+"), association score "+verifiedDiseaseAssociation?.score.toFixed(4)+", and independently verified against UniProtKB accession "+accession+". Association score is not proof of causality or kidney-tissue specificity."
      :(body.rationale||"Automatically discovered; scientific review required."),
    validation_status:"unassessed",created_by:user.id
  };
  const {data:target,error:targetError}=await (supabase as any).from("targets").insert(targetPayload).select("id,preferred_name,uniprot_accession,structure_accession,target_class,disease_investigation_id,programme_id,organisation_id,protein_sequence,sequence_checksum,validation_status").single();
  if(targetError) return NextResponse.json({error:targetError.message},{status:400});
  const sequenceRecord={
    organisation_id:membership.organisation_id,created_by:user.id,record_type:"protein_sequence",
    label:verifiedProteinName+" · UniProt FASTA",organism:verifiedOrganism,gene_symbol:verifiedGeneSymbol||null,accession,
    source_name:"UniProtKB",source_version:"retrieved "+new Date().toISOString(),
    source_url:"https://www.uniprot.org/uniprotkb/"+encodeURIComponent(accession)+"/entry",
    disease_investigation_id:investigationId,programme_id:programmeId,target_id:target.id,
    content_text:verifiedSequence,sha256:sequenceHash,validation_method:"UniProtKB sequence alphabet and length validation",
    validation_summary:{valid:true,validated:true,full_sequence_attached:true,length:verifiedSequence.length,ambiguous_residues:(verifiedSequence.match(/[BXZJUO]/g)||[]).length,source:"UniProtKB",target_class:pathogenType==="human_target"?"human disease-associated protein":"pathogen protein",disease_association:verifiedDiseaseAssociation?{...verifiedDiseaseAssociation,evidence_status:"database_association_not_causal_validation",gene_mappings:verifiedGeneAssociations}:null,\n      uniprot_reviewed:verifiedUniProtReviewed,uniprot_entry_type:verifiedUniProtEntryType,pdb_cross_references:verifiedPdbReferences,pdb_structure_validation:"not_assessed"}
  };
  const {error:sequenceError}=await (supabase as any).from("biological_records").insert(sequenceRecord);
  if(sequenceError){
    await (supabase as any).from("targets").delete().eq("id",target.id).eq("organisation_id",membership.organisation_id);
    return NextResponse.json({error:"Target registration was rolled back because the FASTA evidence record could not be attached: "+sequenceError.message},{status:400});
  }
  let structureAttached=false;
  let structureWarning:string|null=null;
  if(pdbId){
    try{
      const pdbResponse=await fetch("https://files.rcsb.org/download/"+encodeURIComponent(pdbId)+".pdb",{cache:"no-store"});
      if(!pdbResponse.ok) throw new Error("RCSB returned "+pdbResponse.status);
      const pdbText=await pdbResponse.text();
      if(!pdbText.includes("ATOM  ")&&!pdbText.includes("HETATM")) throw new Error("RCSB response contained no coordinate records.");
      const structureHash=await sha256(pdbText);
      const {error:structureError}=await (supabase as any).from("biological_records").insert({
        organisation_id:membership.organisation_id,created_by:user.id,record_type:"protein_structure",
        label:verifiedProteinName+" · RCSB PDB "+pdbId,organism:verifiedOrganism,gene_symbol:verifiedGeneSymbol||null,
        accession:pdbId,source_name:"RCSB PDB",source_version:"retrieved "+new Date().toISOString(),
        source_url:"https://www.rcsb.org/structure/"+pdbId,disease_investigation_id:investigationId,
        programme_id:programmeId,target_id:target.id,content_text:pdbText,sha256:structureHash,
        validation_method:"RCSB PDB coordinate retrieval; parsing and target-chain compatibility pending",
        validation_summary:{retrieved:true,coordinate_records_present:true,parsed:false,target_chain_compatibility:"not assessed",uniprot_cross_reference:accession}
      });
      if(structureError) throw new Error(structureError.message);
      structureAttached=true;
    }catch(e){structureWarning=e instanceof Error?e.message:"RCSB structure retrieval failed.";}
  }
  return NextResponse.json({target:{...target,protein_sequence:undefined},sequenceAttached:true,structureAttached,structureWarning,message:"Target and validated UniProt sequence registered."},{status:201});
}
