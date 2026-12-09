import { NextResponse } from "next/server";
export const runtime="nodejs";
const UNIPROT=/^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})(?:-[0-9]+)?$/i;
const PDB=/^[0-9][A-Z0-9]{3}$/i;
export async function POST(request:Request){
 let body:unknown;try{body=await request.json()}catch{return NextResponse.json({error:"Submit valid JSON."},{status:400})}
 const id=typeof body==="object"&&body!==null&&"identifier" in body?String((body as {identifier:unknown}).identifier??"").trim():"";
 if(UNIPROT.test(id)){
  try{
   const [metaRes,fastaRes]=await Promise.all([
    fetch("https://rest.uniprot.org/uniprotkb/"+encodeURIComponent(id)+".json",{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)}),
    fetch("https://rest.uniprot.org/uniprotkb/"+encodeURIComponent(id)+".fasta",{cache:"no-store",signal:AbortSignal.timeout(15000)})
   ]);
   if(metaRes.status===404||fastaRes.status===404)return NextResponse.json({error:"UniProtKB accession was not found."},{status:404});
   if(!metaRes.ok||!fastaRes.ok)return NextResponse.json({error:"UniProtKB is temporarily unavailable."},{status:502});
   const meta=await metaRes.json();const fasta=await fastaRes.text();
   const gene=meta.genes?.[0]?.geneName?.value??meta.genes?.[0]?.orfNames?.[0]?.value??"";
   const references=Array.isArray(meta.references)?meta.references:[];
   const primary=references.find((item:any)=>item?.citation?.dbReferences?.some((x:any)=>x?.type==="DOI"||x?.type==="PubMed"))??references[0];
   const primaryRefs=Array.isArray(primary?.citation?.dbReferences)?primary.citation.dbReferences:[];
   const citation=primary?.citation?{
    title:primary.citation.title??null,
    authors:Array.isArray(primary.citation.authors)?primary.citation.authors.map((x:any)=>typeof x==="string"?x:x?.name).filter(Boolean).join(", "):null,
    journal:primary.citation.journal??null,
    publicationYear:Number.parseInt(String(primary.citation.publicationDate??"").slice(0,4),10)||null,
    doi:primaryRefs.find((x:any)=>x?.type==="DOI")?.id??null,
    pmid:primaryRefs.find((x:any)=>x?.type==="PubMed")?.id??null,
    sourceUrl:primaryRefs.find((x:any)=>x?.type==="DOI")?.id?"https://doi.org/"+primaryRefs.find((x:any)=>x?.type==="DOI").id:primaryRefs.find((x:any)=>x?.type==="PubMed")?.id?"https://pubmed.ncbi.nlm.nih.gov/"+primaryRefs.find((x:any)=>x?.type==="PubMed").id+"/":null
   }:null;
   const organism=meta.organism?.scientificName??"";
   const taxonId=meta.organism?.taxonId?String(meta.organism.taxonId):"";
   const proteinName=meta.proteinDescription?.recommendedName?.fullName?.value??meta.proteinDescription?.submissionNames?.[0]?.fullName?.value??meta.uniProtkbId??id;
   return NextResponse.json({source:"UniProtKB",sourceUrl:"https://www.uniprot.org/uniprotkb/"+encodeURIComponent(id),uniprot:id,name:proteinName,gene,organism,taxonId,targetClass:"protein",sequence:fasta,citation,message:"UniProtKB metadata and FASTA sequence retrieved. Sequence format validation is run automatically; confirm the biological identity before saving."});
  }catch{return NextResponse.json({error:"Could not reach UniProtKB. Retry later or paste a FASTA sequence manually."},{status:502})}
 }
 if(PDB.test(id)){
  const pdbId=id.toUpperCase();
  try{
   const entryRes=await fetch("https://data.rcsb.org/rest/v1/core/entry/"+pdbId,{cache:"no-store",signal:AbortSignal.timeout(15000)});
   if(entryRes.status===404)return NextResponse.json({error:"PDB entry was not found in RCSB."},{status:404});
   if(!entryRes.ok)return NextResponse.json({error:"RCSB PDB is temporarily unavailable."},{status:502});
   const entry=await entryRes.json();const ids=entry.rcsb_entry_container_identifiers?.polymer_entity_ids??[];
   let selected:any=null;
   for(const entityId of ids){
    const response=await fetch("https://data.rcsb.org/rest/v1/core/polymer_entity/"+pdbId+"/"+entityId,{cache:"no-store",signal:AbortSignal.timeout(12000)});
    if(!response.ok)continue;const entity=await response.json();
    if(entity.entity_poly?.type===" polypeptide(L)"||String(entity.entity_poly?.type??"").toLowerCase().includes("polypeptide")){selected=entity;break;}
   }
   const pdbRes=await fetch("https://files.rcsb.org/download/"+pdbId+".pdb",{cache:"no-store",signal:AbortSignal.timeout(20000)});
   if(!pdbRes.ok)return NextResponse.json({error:"RCSB entry metadata was found, but PDB coordinate download failed."},{status:502});
   const pdb=await pdbRes.text();const entity=selected;
   const primaryCitation=entry.rcsb_primary_citation??{};
   const citation=(primaryCitation.pdbx_database_id_DOI||primaryCitation.pdbx_database_id_PubMed)?{
    title:primaryCitation.title??null,
    authors:typeof primaryCitation.rcsb_authors==="string"?primaryCitation.rcsb_authors.replaceAll("|",", "):Array.isArray(primaryCitation.rcsb_authors)?primaryCitation.rcsb_authors.join(", "):null,
    journal:primaryCitation.rcsb_journal_abbrev??primaryCitation.journal_abbrev??null,
    publicationYear:Number(primaryCitation.year)||null,
    doi:primaryCitation.pdbx_database_id_DOI??null,
    pmid:primaryCitation.pdbx_database_id_PubMed?String(primaryCitation.pdbx_database_id_PubMed):null,
    sourceUrl:primaryCitation.pdbx_database_id_DOI?"https://doi.org/"+primaryCitation.pdbx_database_id_DOI:primaryCitation.pdbx_database_id_PubMed?"https://pubmed.ncbi.nlm.nih.gov/"+primaryCitation.pdbx_database_id_PubMed+"/":null
   }:null;
   const organism=entity?.rcsb_entity_source_organism?.[0]?.ncbi_scientific_name??"";
   const taxonId=entity?.rcsb_entity_source_organism?.[0]?.ncbi_taxonomy_id?String(entity.rcsb_entity_source_organism[0].ncbi_taxonomy_id):"";
   const sequence=entity?.entity_poly?.pdbx_seq_one_letter_code_can??"";
   return NextResponse.json({source:"RCSB PDB",sourceUrl:"https://www.rcsb.org/structure/"+pdbId,structureId:pdbId,structureText:pdb,name:entity?.rcsb_polymer_entity?.pdbx_description??entry.rcsb_entry_info?.struct.title??("PDB "+pdbId),gene:"",organism,taxonId,targetClass:"protein",sequence:sequence?">"+pdbId+" | RCSB PDB\n"+sequence:"",message:sequence?"PDB metadata, coordinates and polymer sequence retrieved. Confirm the chain and biological source before saving.":"PDB coordinates retrieved. No protein polymer sequence was available for automatic import."});
  }catch{return NextResponse.json({error:"Could not retrieve this PDB entry from RCSB."},{status:502})}
 }
 return NextResponse.json({error:"Enter a valid UniProt accession or four-character PDB ID."},{status:422});
}
