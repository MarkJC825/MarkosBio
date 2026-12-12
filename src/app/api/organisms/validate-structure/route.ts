import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { alignLocalProtein } from "@/lib/biology/sequence-intelligence";
import { auditMmcifAssemblyGeometry, auditMmcifLigandChemistry } from "@/lib/biology/mmcif-assembly";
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
  ligandStateAudit: LigandStateAudit;
};

const THREE_TO_ONE: Record<string,string> = {ALA:"A",ARG:"R",ASN:"N",ASP:"D",CYS:"C",GLN:"Q",GLU:"E",GLY:"G",HIS:"H",ILE:"I",LEU:"L",LYS:"K",MET:"M",PHE:"F",PRO:"P",SER:"S",THR:"T",TRP:"W",TYR:"Y",VAL:"V",MSE:"M",SEC:"U",PYL:"O"};


type AssemblyAudit = {
  source: "PDB REMARK 350 BIOMT";
  assemblyId: string | null;
  transformCount: number;
  generatedChainInstanceCount: number;
  atomCount: number;
  minimumInterInstanceHeavyAtomDistanceAngstrom: number | null;
  interInstanceContactsBelow5Angstrom: number;
  severeClashPairsBelow2Angstrom: number;
  status: "audited" | "not_available" | "incomplete";
  limitations: string[];
};

function auditBiologicalAssembly(pdbText: string): AssemblyAudit {
  const lines = pdbText.split(/\r?\n/);
  const transforms = new Map<string, { chains: Set<string>; rows: Map<number, [number,number,number,number]> }>();
  let assemblyId: string | null = null;
  let activeChains: string[] = [];
  for (const line of lines) {
    if (/^REMARK 350 BIOMOLECULE:/.test(line)) {
      assemblyId = line.split(":").slice(1).join(":").trim().split(/[, ]/)[0] || null;
      activeChains = [];
    } else if (/^REMARK 350 APPLY THE FOLLOWING TO CHAINS:/.test(line) || /^REMARK 350                    AND CHAINS:/.test(line)) {
      const list = line.slice(line.indexOf(":") + 1).split(",").map(x => x.trim()).filter(Boolean);
      activeChains = list.length === 1 && list[0] === "NULL" ? ["_"] : list;
    } else if (/^REMARK 350   BIOMT[123]/.test(line)) {
      const row = Number(line.slice(11,12));
      const op = line.slice(13,17).trim();
      const values = [Number(line.slice(17,27)),Number(line.slice(27,37)),Number(line.slice(37,47)),Number(line.slice(47,57))] as [number,number,number,number];
      if (!Number.isInteger(row) || row < 1 || row > 3 || !op || !values.every(Number.isFinite)) continue;
      const item = transforms.get(op) ?? { chains: new Set<string>(), rows: new Map<number,[number,number,number,number]>() };
      activeChains.forEach(chain => item.chains.add(chain));
      item.rows.set(row, values);
      transforms.set(op,item);
    }
  }
  const complete = [...transforms.entries()].filter(([,v]) => v.rows.size === 3 && v.chains.size > 0);
  if (!complete.length) return {
    source:"PDB REMARK 350 BIOMT",assemblyId,transformCount:0,generatedChainInstanceCount:0,atomCount:0,
    minimumInterInstanceHeavyAtomDistanceAngstrom:null,interInstanceContactsBelow5Angstrom:0,severeClashPairsBelow2Angstrom:0,
    status:"not_available",limitations:["No complete REMARK 350 BIOMT transform set was available in the downloaded PDB file.","Biological assembly geometry was not inferred from the asymmetric unit."]
  };
  const atoms = lines.filter(line => /^(ATOM  |HETATM)/.test(line) && line.length >= 54 && !/^HETATM/.test(line))
    .map(line => ({chain:line.slice(21,22).trim()||"_",element:(line.slice(76,78).trim()||line.slice(12,16).trim().replace(/[0-9]/g,"").slice(0,1)).toUpperCase(),
      x:Number(line.slice(30,38)),y:Number(line.slice(38,46)),z:Number(line.slice(46,54))}))
    .filter(a => a.element !== "H" && [a.x,a.y,a.z].every(Number.isFinite));
  const instances: Array<{instance:string;atoms:Array<{x:number;y:number;z:number}>}> = [];
  for (const [op,v] of complete) {
    const r1=v.rows.get(1)!,r2=v.rows.get(2)!,r3=v.rows.get(3)!;
    for (const chain of v.chains) {
      const selected=atoms.filter(a=>a.chain===chain);
      if (!selected.length) continue;
      instances.push({instance:op+":"+chain,atoms:selected.map(a=>({x:r1[0]*a.x+r1[1]*a.y+r1[2]*a.z+r1[3],y:r2[0]*a.x+r2[1]*a.y+r2[2]*a.z+r2[3],z:r3[0]*a.x+r3[1]*a.y+r3[2]*a.z+r3[3]}))});
    }
  }
  const cell=5,grid=new Map<string,Array<{instance:string;x:number;y:number;z:number}>>();
  let min=Infinity,contacts=0,clashes=0;
  for (const instance of instances) for (const atom of instance.atoms) {
    const ix=Math.floor(atom.x/cell),iy=Math.floor(atom.y/cell),iz=Math.floor(atom.z/cell);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
      const nearby=grid.get((ix+dx)+":"+ (iy+dy)+":"+(iz+dz))??[];
      for(const other of nearby){if(other.instance===instance.instance)continue;
        const distance=Math.hypot(atom.x-other.x,atom.y-other.y,atom.z-other.z);
        if(distance<min)min=distance;if(distance<5)contacts++;if(distance<2)clashes++;
      }
    }
    const key=ix+":"+iy+":"+iz,items=grid.get(key)??[];
    items.push({instance:instance.instance,...atom});grid.set(key,items);
  }
  return {
    source:"PDB REMARK 350 BIOMT",assemblyId,transformCount:complete.length,generatedChainInstanceCount:instances.length,
    atomCount:instances.reduce((sum,x)=>sum+x.atoms.length,0),
    minimumInterInstanceHeavyAtomDistanceAngstrom:Number.isFinite(min)?Number(min.toFixed(3)):null,
    interInstanceContactsBelow5Angstrom:contacts,severeClashPairsBelow2Angstrom:clashes,
    status:instances.length?"audited":"incomplete",
    limitations:["This geometric screen applies deposited BIOMT transforms to the asymmetric-unit ATOM records; it does not independently validate the biological correctness of the assembly assignment.",
      "Clash/contact counts are coarse heavy-atom proximity screens, not an energy-minimised steric analysis or a substitute for a validated structural biology package.",
      "Only the assembly transformations represented in the downloaded legacy PDB REMARK 350 records are assessed; mmCIF-only assembly definitions are not covered."]
  };
}


type LigandStateAudit = Array<{
  residueName: string; chainId: string; residueId: string; atomCount: number;
  meanOccupancy: number | null; alternateLocationAtomCount: number;
  minimumDistanceToProteinAngstrom: number | null;
  interpretation: "bound_nonpolymer_candidate" | "possible_cofactor_or_ion" | "water_or_solvent" | "unclassified";
}>;

function auditLigandState(pdbText: string): LigandStateAudit {
  const groups = new Map<string,{residueName:string;chainId:string;residueId:string;atoms:Array<{x:number;y:number;z:number;occupancy:number|null;alt:string;element:string}>}>();
  const protein:Array<{x:number;y:number;z:number}>=[];
  for(const line of pdbText.split(/\r?\n/)){
    if(!/^(ATOM  |HETATM)/.test(line)||line.length<54)continue;
    const record=line.slice(0,6).trim(),residueName=line.slice(17,20).trim(),chainId=line.slice(21,22).trim()||"_",residueId=line.slice(22,27).trim();
    const x=Number(line.slice(30,38)),y=Number(line.slice(38,46)),z=Number(line.slice(46,54));
    if(![x,y,z].every(Number.isFinite))continue;
    const element=(line.slice(76,78).trim()||line.slice(12,16).trim().replace(/[0-9]/g,"").slice(0,1)).toUpperCase();
    if(element==="H"||element==="D")continue;
    if(record==="ATOM"){protein.push({x,y,z});continue;}
    const key=chainId+":"+residueId+":"+residueName;
    const group=groups.get(key)??{residueName,chainId,residueId,atoms:[]};
    const occupancyText=line.slice(54,60).trim(),occupancy=occupancyText?Number(occupancyText):null;
    group.atoms.push({x,y,z,occupancy:occupancy!==null&&Number.isFinite(occupancy)?occupancy:null,alt:line.slice(16,17).trim(),element});
    groups.set(key,group);
  }
  return [...groups.values()].map(group=>{
    let min=Infinity;
    for(const atom of group.atoms)for(const p of protein){const d=Math.hypot(atom.x-p.x,atom.y-p.y,atom.z-p.z);if(d<min)min=d;}
    const water=["HOH","DOD","WAT"].includes(group.residueName);
    const ion=/^(NA|CL|K|MG|CA|ZN|MN|FE|CU|CO|NI)$/.test(group.residueName);
    const mean=group.atoms.map(a=>a.occupancy).filter((x):x is number=>x!==null);
    return {residueName:group.residueName,chainId:group.chainId,residueId:group.residueId,atomCount:group.atoms.length,
      meanOccupancy:mean.length?mean.reduce((a,b)=>a+b,0)/mean.length:null,
      alternateLocationAtomCount:group.atoms.filter(a=>a.alt&&a.alt!=="A").length,
      minimumDistanceToProteinAngstrom:Number.isFinite(min)?Number(min.toFixed(3)):null,
      interpretation:water?"water_or_solvent" as const:ion?"possible_cofactor_or_ion" as const:group.atoms.length>1&&min<5?"bound_nonpolymer_candidate" as const:"unclassified" as const};
  });
}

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
  return { coordinateFormat:"PDB", atomRecordCount:atoms.length, chainAudits, observedChainSequences, nonPolymerResidues:[...ligands.values()], ligandStateAudit:auditLigandState(pdbText), warnings };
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
  const cifResponse=await fetch("https://files.rcsb.org/download/"+pdb+".cif",{cache:"no-store",signal:AbortSignal.timeout(15000)});
  const cifText=cifResponse.ok?await cifResponse.text():"";
  if(cifText.length>60_000_000)throw new Error("mmCIF coordinate file exceeds 60 MB audit limit.");
  const mmcifAssemblyAudit=cifText?auditMmcifAssemblyGeometry(cifText,b.assemblyId?String(b.assemblyId):undefined):null;
  const ligandChemistryAudit=cifText?auditMmcifLigandChemistry(cifText):[];
  const legacyAssemblyAudit=auditBiologicalAssembly(coordinateText);
  const biologicalAssemblyAudit=mmcifAssemblyAudit?.status==="audited"?mmcifAssemblyAudit:legacyAssemblyAudit;
  const coordinateSha256=createHash("sha256").update(coordinateText,"utf8").digest("hex");
  const ids=(entry.rcsb_entry_container_identifiers?.polymer_entity_ids??[]).map(String);
  const chains=[];
  for(const entityId of ids.slice(0,100)){
   const entity=await get("https://data.rcsb.org/rest/v1/core/polymer_entity/"+pdb+"/"+entityId);
   const entitySequence=String(entity.entity_poly?.pdbx_seq_one_letter_code_can??entity.entity_poly?.pdbx_seq_one_letter_code??"").replace(/[\s;]/g,"").toUpperCase();
   if(!entitySequence)continue;
   let metrics:J;try{metrics=alignLocalProtein(sequence,entitySequence) as unknown as J}catch{continue}
   const asymIds=entity.rcsb_polymer_entity_container_identifiers?.asym_ids??[];
   const coordinateChainComparisons=asymIds.map((chainId:string)=>{const observed=coordinateAudit.observedChainSequences.find(x=>x.chainId===chainId);if(!observed)return {chainId,coordinateSequenceAvailable:false};let coordinateMetrics:J|null=null;try{coordinateMetrics=alignLocalProtein(entitySequence,observed.sequence) as unknown as J}catch{}return {chainId,coordinateSequenceAvailable:true,observedCoordinateSequenceLength:observed.sequence.length,unmappedResidueIds:observed.unmappedResidues,entityToCoordinateMetrics:coordinateMetrics};});
   chains.push({entityId,entityDescription:entity.rcsb_polymer_entity?.pdbx_description??null,coordinateChainComparisons,sourceOrganisms:(entity.rcsb_entity_source_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null,sourceType:x.rcsb_gene_name?.value??null})),hostOrganisms:(entity.rcsb_entity_host_organism??[]).map((x:J)=>({scientificName:x.scientific_name??null,taxonomyId:x.ncbi_taxonomy_id??null})),metrics,entitySequenceLength:entitySequence.length,chainIds:entity.rcsb_polymer_entity_container_identifiers?.asym_ids??[]});
  }
  chains.sort((a:J,b:J)=>Number(b.metrics.queryCoverage)-Number(a.metrics.queryCoverage)||Number(b.metrics.identity)-Number(a.metrics.identity));
  let expectedTaxonomyId:number|null=null;if(recordId){const {data:source}=await (db as any).from("external_source_records").select("organism_context_id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(source?.organism_context_id){const {data:context}=await (db as any).from("organism_contexts").select("organism_taxa(ncbi_taxonomy_id)").eq("id",source.organism_context_id).eq("organisation_id",m.organisation_id).maybeSingle();const tax=Array.isArray(context?.organism_taxa)?context.organism_taxa[0]:context?.organism_taxa;expectedTaxonomyId=Number.isFinite(Number(tax?.ncbi_taxonomy_id))?Number(tax.ncbi_taxonomy_id):null;}}
  const response={pdbId:pdb,entryTitle:entry.struct?.title??null,experimentalMethods:entry.rcsb_entry_info?.experimental_method??null,resolutionAngstrom:entry.rcsb_entry_info?.resolution_combined??null,biologicalAssemblyCount:entry.rcsb_entry_info?.assembly_count??null,biologicalAssemblyAudit,ligandChemistryAudit,legacyPdbAssemblyAudit:legacyAssemblyAudit,mmcifCoordinateFile:cifText?{format:"mmCIF",byteLength:Buffer.byteLength(cifText,"utf8"),sha256:createHash("sha256").update(cifText,"utf8").digest("hex"),sourceUrl:"https://files.rcsb.org/download/"+pdb+".cif"}:null,coordinateFile:{format:"PDB",byteLength:Buffer.byteLength(coordinateText,"utf8"),sha256:coordinateSha256,sourceUrl:"https://files.rcsb.org/download/"+pdb+".pdb"},coordinateAudit,expectedTaxonomyId,method:"RCSB polymer-entity sequence retrieval plus bounded Smith-Waterman local protein alignment",chains:chains.map((c:J)=>({...c,sourceTaxonomyMatch:expectedTaxonomyId===null?null:c.sourceOrganisms.some((o:J)=>Number(o.taxonomyId)===expectedTaxonomyId)})),limitations:["Polymer entities may contain engineered constructs, tags, mutations, unresolved regions or chimeric sequence.","Entity source-organism metadata is not proof that the observed chain is the exact isolate/strain entered by the user.","Coordinate audit parses deposited PDB atom records, observed residues per chain, alternate locations, occupancy fields, coordinate validity, non-polymer residues and assembly count.",
   "Docking suitability remains a separate decision requiring preparation, protonation, cofactor/ligand selection, pocket definition and target-specific validation.","No chain-level result is returned when RCSB provides no polymer sequence."]};
  if(recordId){const {data:source,error:sourceError}=await (db as any).from("external_source_records").select("id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle();if(sourceError||!source)return NextResponse.json({error:"Structure source record not found in this workspace."},{status:404});const {error:reportError}=await (db as any).from("biological_validation_reports").insert({organisation_id:m.organisation_id,external_source_record_id:recordId,validator_id:"markos-structure-chain-validator",validator_version:"1.0.0",check_id:"pdb_polymer_entity_sequence_alignment",status:chains.length?"warning":"not_assessed",method:response.method,inputs:{pdbId:pdb,targetSequenceLength:sequence.length},result:response,limitations:response.limitations,source_references:[{name:"RCSB PDB",url:"https://www.rcsb.org/structure/"+pdb}],created_by:user.id});if(reportError)return NextResponse.json({error:"Structure validation completed but report persistence failed.",detail:reportError.message,response},{status:500});}
  return NextResponse.json(response);
 }catch(e){return NextResponse.json({error:"Structure chain validation failed.",detail:e instanceof Error?e.message:"Unknown RCSB error"},{status:502})}
}
