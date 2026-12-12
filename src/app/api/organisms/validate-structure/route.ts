import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { alignLocalProtein } from "@/lib/biology/sequence-intelligence";
export const runtime="nodejs";export const maxDuration=30;
type J=Record<string,any>;
async function get(url:string){const r=await fetch(url,{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error("RCSB HTTP "+r.status);return r.json() as Promise<J>}

type CoordinateAudit = {
  coordinateFormat: "PDB";
  atomRecordCount: number;
  chainAudits: Array<{
    chainId: string;
    observedResidueCount: number;
    incompleteBackboneResidueCount: number;
    missingBackboneAtomCount: number;
    atomCount: number;
    alternateLocationAtomCount: number;
    meanOccupancy: number | null;
    zeroOccupancyAtomCount: number;
    missingOccupancyAtomCount: number;
    nonFiniteCoordinateCount: number;
    minimumCoordinate: [number, number, number] | null;
    maximumCoordinate: [number, number, number] | null;
  }>;
  nonPolymerResidues: Array<{ residueName: string; chainId: string; residueId: string }>;
  warnings: string[];
  observedChainSequences: Array<{ chainId: string; sequence: string; residueIds: string[]; unmappedResidues: string[] }>;
};

const THREE_TO_ONE: Record<string,string> = {ALA:"A",ARG:"R",ASN:"N",ASP:"D",CYS:"C",GLN:"Q",GLU:"E",GLY:"G",HIS:"H",ILE:"I",LEU:"L",LYS:"K",MET:"M",PHE:"F",PRO:"P",SER:"S",THR:"T",TRP:"W",TYR:"Y",VAL:"V",MSE:"M",SEC:"U",PYL:"O"};

function auditPdbCoordinates(pdbText: string): CoordinateAudit {
  const atoms = pdbText.split(/\r?\n/).filter((line) => /^(ATOM  |HETATM)/.test(line));
  if (!atoms.length) throw new Error("Downloaded PDB coordinate file contains no ATOM/HETATM records.");
  const chains = new Map<string, { residues: Set<string>; residueAtoms: Map<string, Set<string>>; residueNames: Map<string,string>; atoms: number; alt: number; occupancies: number[]; zero: number; missing: number; invalid: number; coords: [number,number,number][] }>();
  const ligands = new Map<string, { residueName: string; chainId: string; residueId: string }>();
  const warnings: string[] = [];
  for (const line of atoms) {
    if (line.length < 54) { warnings.push("At least one atom record is shorter than the coordinate/occupancy fields."); continue; }
    const record = line.slice(0, 6).trim();
    const atomName = line.slice(12, 16).trim();
    const altLoc = line.slice(16, 17).trim();
    const residueName = line.slice(17, 20).trim();
    const chainId = line.slice(21, 22).trim() || "_";
    const residueId = line.slice(22, 27).trim();
    const key = chainId + ":" + residueId;
    const x = Number(line.slice(30, 38).trim()), y = Number(line.slice(38, 46).trim()), z = Number(line.slice(46, 54).trim());
    const group = chains.get(chainId) ?? { residues: new Set<string>(), residueAtoms: new Map<string, Set<string>>(), residueNames: new Map<string,string>(), atoms: 0, alt: 0, occupancies: [], zero: 0, missing: 0, invalid: 0, coords: [] };
    group.atoms++;
    if (record === "ATOM") { group.residues.add(residueId); const atomSet = group.residueAtoms.get(residueId) ?? new Set<string>(); atomSet.add(line.slice(12, 16).trim()); group.residueAtoms.set(residueId, atomSet); group.residueNames.set(residueId,residueName); }
    if (altLoc && altLoc !== "A") group.alt++;
    if (![x,y,z].every(Number.isFinite)) group.invalid++;
    else group.coords.push([x,y,z]);
    const occupancyField = line.slice(54, 60).trim();
    if (!occupancyField) group.missing++;
    else {
      const occupancy = Number(occupancyField);
      if (!Number.isFinite(occupancy) || occupancy < 0 || occupancy > 1.0001) group.invalid++;
      else { group.occupancies.push(occupancy); if (occupancy === 0) group.zero++; }
    }
    chains.set(chainId, group);
    if (record === "HETATM" && residueName !== "HOH" && residueName !== "DOD" && !/^(NA|CL|K|MG|CA|ZN|MN|FE|CU)$/.test(residueName)) {
      ligands.set(key, { residueName, chainId, residueId });
    }
    void atomName;
  }
  const chainAudits = [...chains.entries()].map(([chainId, value]) => {
    const xs=value.coords.map(c=>c[0]),ys=value.coords.map(c=>c[1]),zs=value.coords.map(c=>c[2]);
    return {
      chainId, observedResidueCount:value.residues.size,
      incompleteBackboneResidueCount:[...value.residueAtoms.values()].filter(names=>["N","CA","C","O"].some(atom=>!names.has(atom))).length,
      missingBackboneAtomCount:[...value.residueAtoms.values()].reduce((total,names)=>total+["N","CA","C","O"].filter(atom=>!names.has(atom)).length,0), atomCount:value.atoms,
      alternateLocationAtomCount:value.alt,
      meanOccupancy:value.occupancies.length?value.occupancies.reduce((a,b)=>a+b,0)/value.occupancies.length:null,
      zeroOccupancyAtomCount:value.zero,missingOccupancyAtomCount:value.missing,
      nonFiniteCoordinateCount:value.invalid,
      minimumCoordinate:value.coords.length?[Math.min(...xs),Math.min(...ys),Math.min(...zs)] as [number,number,number]:null,
      maximumCoordinate:value.coords.length?[Math.max(...xs),Math.max(...ys),Math.max(...zs)] as [number,number,number]:null,
    };
  });
  const observedChainSequences = [...chains.entries()].map(([chainId,value]) => {
    const residueIds=[...value.residues];
    const sequenceParts=residueIds.map(id=>THREE_TO_ONE[value.residueNames.get(id)??""]??"X");
    return {chainId,sequence:sequenceParts.join(""),residueIds,unmappedResidues:residueIds.filter(id=>!THREE_TO_ONE[value.residueNames.get(id)??""])};
  });
  if (chainAudits.some(x=>x.incompleteBackboneResidueCount)) warnings.push("Some observed polymer residues lack one or more conventional backbone atoms (N, CA, C, O); terminal chemistry and residue type require expert review.");
  if (chainAudits.some(x=>x.zeroOccupancyAtomCount)) warnings.push("Zero-occupancy atoms are present; they must not be treated as fully occupied coordinates.");
  if (chainAudits.some(x=>x.missingOccupancyAtomCount)) warnings.push("Some atom records omit occupancy values.");
  if (chainAudits.some(x=>x.alternateLocationAtomCount)) warnings.push("Alternate atom locations are present; conformer selection is not inferred.");
  if (chainAudits.some(x=>x.nonFiniteCoordinateCount)) warnings.push("Invalid coordinates or occupancy values were detected.");
  if (!pdbText.includes("END")) warnings.push("PDB file has no END record.");
  return { coordinateFormat:"PDB", atomRecordCount:atoms.length, chainAudits, observedChainSequences, nonPolymerResidues:[...ligands.values()], warnings };
}

export async function POST(req:Request){
 const db=await createClient();const {data:{user},error:ae}=await db.auth.getUser();if(ae||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:me}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(me||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const m=members[0] as {organisation_id:string;role:string};if(!["owner","admin","principal_investigator","researcher"].includes(m.role))return NextResponse.json({error:"Insufficient role."},{status:403});
 let b:J;try{b=await req.json()}catch{return NextResponse.json({error:"Valid JSON required."},{status:400})}
 const pdb=String(b.pdbId??"").toUpperCase(),recordId=String(b.recordId??""),sequence=String(b.sequence??"").replace(/\s/g,"").toUpperCase();
 if(!/^[0-9][A-Z0-9]{3}$/.test(pdb)||!sequence)return NextResponse.json({error:"Provide a valid four-character PDB ID and target sequence."},{status:400});
 if(sequence.length>5000)return NextResponse.json({error:"Target sequence exceeds 5,000 residues."},{status:413});
 try{
  const entry=await get("https://data.rcsb.org/rest/v1/core/entry/"+pdb);
  const coordinateResponse=await fetch("https://files.rcsb.org/download/"+pdb+".pdb",{cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!coordinateResponse.ok)throw new Error("RCSB coordinate file HTTP "+coordinateResponse.status);
  const coordinateText=await coordinateResponse.text();
  if(coordinateText.length>30_000_000)throw new Error("Coordinate file exceeds 30 MB audit limit.");
  const coordinateAudit=auditPdbCoordinates(coordinateText);
  const coordinateSha256=createHash("sha256").update(coordinateText,"utf8").digest("hex");
  const ids=(entry.rcsb_entry_container_identifiers?.polymer_entity_ids??[]).map(String);
  const chains=[];
  for(const entityId of ids.slice(0,100)){
   const entity=await get("https://data.rcsb.org/rest/v1/core/polymer_entity/"+pdb+"/"+entityId);
   const entitySequence=String(entity.entity_poly?.pdbx_seq_one_letter_code_can??entity.entity_poly?.pdbx_seq_one_letter_code??"").replace(/[\s;]/g,"").toUpperCase();
   if(!entitySequence)continue;
   let metrics:J;try{metrics=alignLocalProtein(sequence,entitySequence) as unknown as J}catch{continue}
   const asymIds=entity.rcsb_polymer_entity_container_identifiers?.asym_ids??[];\n   const coordinateChainComparisons=asymIds.map((chainId:string)=>{const observed=coordinateAudit.observedChainSequences.find(x=>x.chainId===chainId);if(!observed)return {chainId,coordinateSequenceAvailable:false};let coordinateMetrics:J|null=null;try{coordinateMetrics=alignLocalProtein(entitySequence,observed.sequence) as unknown as J}catch{}return {chainId,coordinateSequenceAvailable:true,observedCoordinateSequenceLength:observed.sequence.length,unmappedResidueIds:observed.unmappedResidues,entityToCoordinateMetrics:coordinateMetrics};});\n   chains.push({entityId,entityDescription:entity.rcsb_polymer_entity?.pdbx_description??null,coordinateChainComparisons,sourceOrganisms:(entity.rcsb_entity_source_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null,sourceType:x.rcsb_gene_name?.value??null})),hostOrganisms:(entity.rcsb_entity_host_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null})),metrics,entitySequenceLength:entitySequence.length,chainIds:entity.rcsb_polymer_entity_container_identifiers?.asym_ids??[]});
  }
  chains.sort((a:J,b:J)=>Number(b.metrics.queryCoverage)-Number(a.metrics.queryCoverage)||Number(b.metrics.identity)-Number(a.metrics.identity));
  let expectedTaxonomyId:number|null=null;if(recordId){const {data:source}=await (db as any).from("external_source_records").select("organism_context_id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(source?.organism_context_id){const {data:context}=await (db as any).from("organism_contexts").select("organism_taxa(ncbi_taxonomy_id)").eq("id",source.organism_context_id).eq("organisation_id",m.organisation_id).maybeSingle();const tax=Array.isArray(context?.organism_taxa)?context.organism_taxa[0]:context?.organism_taxa;expectedTaxonomyId=Number.isFinite(Number(tax?.ncbi_taxonomy_id))?Number(tax.ncbi_taxonomy_id):null;}}
  const response={pdbId:pdb,entryTitle:entry.struct?.title??null,experimentalMethods:entry.rcsb_entry_info?.experimental_method??null,resolutionAngstrom:entry.rcsb_entry_info?.resolution_combined??null,biologicalAssemblyCount:entry.rcsb_entry_info?.assembly_count??null,coordinateFile:{format:"PDB",byteLength:Buffer.byteLength(coordinateText,"utf8"),sha256:coordinateSha256,sourceUrl:"https://files.rcsb.org/download/"+pdb+".pdb"},coordinateAudit,expectedTaxonomyId,method:"RCSB polymer-entity sequence retrieval plus bounded Smith-Waterman local protein alignment",chains:chains.map((c:J)=>({...c,sourceTaxonomyMatch:expectedTaxonomyId===null?null:c.sourceOrganisms.some((o:J)=>Number(o.taxonomyId)===expectedTaxonomyId)})),limitations:["Polymer entities may contain engineered constructs, tags, mutations, unresolved regions or chimeric sequence.","Entity source-organism metadata is not proof that the observed chain is the exact isolate/strain entered by the user.","Coordinate audit parses deposited PDB atom records, observed residues per chain, alternate locations, occupancy fields, coordinate validity, non-polymer residues and assembly count; it does not prove completeness against the full construct sequence or validate biological assembly geometry.",
   "Docking suitability remains a separate decision requiring preparation, protonation, cofactor/ligand selection, pocket definition and target-specific validation.","No chain-level result is returned when RCSB provides no polymer sequence."]};
  if(recordId){const {data:source,error:sourceError}=await (db as any).from("external_source_records").select("id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(sourceError||!source)return NextResponse.json({error:"Structure source record not found in this workspace."},{status:404});const {error:reportError}=await (db as any).from("biological_validation_reports").insert({organisation_id:m.organisation_id,external_source_record_id:recordId,validator_id:"markos-structure-chain-validator",validator_version:"1.0.0",check_id:"pdb_polymer_entity_sequence_alignment",status:chains.length?"warning":"not_assessed",method:response.method,inputs:{pdbId:pdb,targetSequenceLength:sequence.length},result:response,limitations:response.limitations,source_references:[{name:"RCSB PDB",url:"https://www.rcsb.org/structure/"+pdb}],created_by:user.id});if(reportError)return NextResponse.json({error:"Structure validation completed but report persistence failed.",detail:reportError.message,response},{status:500});}
  return NextResponse.json(response);
 }catch(e){return NextResponse.json({error:"Structure chain validation failed.",detail:e instanceof Error?e.message:"Unknown RCSB error"},{status:502})}
}
