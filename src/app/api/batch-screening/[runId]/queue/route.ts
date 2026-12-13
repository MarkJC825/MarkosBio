import {NextResponse} from "next/server";
import {createHash,randomUUID} from "node:crypto";
import {createClient} from "@/lib/supabase/server";
import {getChemistryServiceConfig} from "@/lib/scientific-service-config";

export const runtime="nodejs";
export const maxDuration=60;

type SourceCompound={name?:string;preferredName?:string;canonicalSmiles?:string|null;smiles?:string|null;chemblId?:string|null;source?:string};
export async function POST(_request:Request,{params}:{params:Promise<{runId:string}>}){
 const {runId}=await params,db=(await createClient()) as any;
 const {data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(memberError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const org=members[0].organisation_id;
 if(!["owner","admin","principal_investigator","researcher"].includes(members[0].role))return NextResponse.json({error:"Insufficient workspace role."},{status:403});
 const {data:run,error:runError}=await db.from("batch_screening_runs").select("*").eq("id",runId).eq("organisation_id",org).maybeSingle();
 if(runError||!run)return NextResponse.json({error:"Outbreak screening run not found."},{status:404});
 if(run.execution_batch_id)return NextResponse.json({error:"This run has already been handed to the Vina queue.",execution_batch_id:run.execution_batch_id},{status:409});
 const config=run.configuration||{},manifest=run.manifest||{};
 const center=config.center,size=config.size;
 if(!config.receptorStoragePath||!/^[0-9a-f]{64}$/.test(String(config.receptorSha256||""))||!Array.isArray(center)||!Array.isArray(size)||center.length!==3||size.length!==3||!center.every(Number.isFinite)||!size.every((n:number)=>Number.isFinite(n)&&n>=4&&n<=40))
  return NextResponse.json({error:"A persisted, checksum-verified target receptor and valid docking grid are required. Re-run automatic target preparation."},{status:422});
 const stored=await db.storage.from("scientific-artifacts").download(config.receptorStoragePath);
 if(stored.error||!stored.data)return NextResponse.json({error:"Persisted target receptor could not be retrieved from private scientific storage."},{status:502});
 const receptor=await stored.data.text();
 if(createHash("sha256").update(receptor,"utf8").digest("hex")!==config.receptorSha256)return NextResponse.json({error:"Prepared receptor SHA-256 verification failed. Docking is blocked."},{status:409});
 if(!/^\\s*(?:ATOM  |HETATM)/m.test(receptor))return NextResponse.json({error:"Persisted receptor contains no PDBQT atom records."},{status:422});
 const sources=(Array.isArray(manifest.compounds)?manifest.compounds:[]) as Array<string|SourceCompound>;
 if(!sources.length||sources.length>100)return NextResponse.json({error:"Run manifest must contain 1–100 compounds."},{status:422});
 const chemistry=getChemistryServiceConfig(process.env);
 if(!chemistry)return NextResponse.json({error:"RDKit cheminformatics service is not configured. Check CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN."},{status:503});
 const chemistryUrl=chemistry.url,chemistryToken=chemistry.token;
 const structures=sources.map((entry,i)=>({row_id:String(i+1),name:typeof entry==="string"?entry:(entry.preferredName||entry.name||entry.chemblId||"Compound "+(i+1)),chemblId:typeof entry==="string"?"":(entry.chemblId||""),smiles:typeof entry==="string"?"":(entry.canonicalSmiles||entry.smiles||"")}));
 const unresolved=structures.filter(x=>!x.smiles);
 const resolved=await Promise.all(unresolved.map(async item=>{
  try{
   if(/^CHEMBL\d+$/i.test(item.chemblId)){
    const response=await fetch("https://www.ebi.ac.uk/chembl/api/data/molecule/"+encodeURIComponent(item.chemblId.toUpperCase())+".json",{headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(12000)});
    if(response.ok){const record=await response.json();const smiles=record?.molecule_structures?.canonical_smiles;if(smiles)return {...item,smiles};}
   }
   const response=await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/"+encodeURIComponent(item.name)+"/property/CanonicalSMILES/JSON",{headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(12000)});
   if(response.ok){const record=await response.json();const smiles=record?.PropertyTable?.Properties?.[0]?.CanonicalSMILES;if(smiles)return {...item,smiles};}
  }catch{/* A failed external resolver remains explicitly unresolved. */}
  return item;
 }));
 const resolvedById=new Map(resolved.map(item=>[item.row_id,item.smiles]));
 for(const item of structures){const smiles=resolvedById.get(item.row_id);if(smiles)item.smiles=smiles;}
 const stillUnresolved=structures.filter(item=>!item.smiles);
 if(stillUnresolved.length)return NextResponse.json({error:"Some compounds could not be resolved from ChEMBL or PubChem. No docking batch has been created.",unresolved:stillUnresolved.map(item=>item.name)},{status:422});
 const existing=await db.from("compounds").select("id,inchikey,canonical_smiles").eq("organisation_id",org).limit(10000);
 if(existing.error)return NextResponse.json({error:"Could not check existing compound identities."},{status:500});
 let standard:any;
 try{
  const response=await fetch(chemistryUrl+"/v1/ligands/batch-standardise",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+chemistryToken},body:JSON.stringify({structures,existing:(existing.data||[]).map((x:any)=>({inchikey:x.inchikey||"",canonical_isomeric_smiles:x.canonical_smiles||""}))}),cache:"no-store",signal:AbortSignal.timeout(55000)});
  standard=await response.json();if(!response.ok)return NextResponse.json({error:standard.detail||"RDKit validation failed."},{status:422});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"RDKit validation unavailable."},{status:502});}
 const byRow=new Map((standard.results||[]).map((x:any)=>[String(x.row_id),x]));
 const valid=structures.map((x,i)=>({...x,validated:byRow.get(String(i+1)) as any})).filter(x=>x.validated?.status==="valid");
 if(!valid.length)return NextResponse.json({error:"No unique valid molecular structures remain after RDKit validation.",validation:standard.results||[]},{status:422});
 const programmeId=run.programme_id||null;
 const checksum=createHash("sha256").update(JSON.stringify(structures)).digest("hex"),batchId=randomUUID();
 const {error:batchError}=await db.from("screening_batches").insert({id:batchId,organisation_id:org,programme_id:programmeId,target_id:run.target_id,label:"Outbreak Co-Pilot: "+run.pathogen_name,input_format:"csv",input_filename:"outbreak-"+runId+".json",input_checksum_sha256:checksum,receptor_snapshot:{receptor_sha256:createHash("sha256").update(receptor).digest("hex"),receptor_pdbqt:receptor},parameters:{center,size,exhaustiveness:config.exhaustiveness||8,num_modes:config.num_modes||9,energy_range:config.energy_range||3,seed:config.seed||2026},status:"validating",total_ligands:structures.length,validated_ligands:valid.length,created_by:user.id});
 if(batchError)return NextResponse.json({error:"Could not create execution batch: "+batchError.message},{status:500});
 const compoundIds=new Map<string,string>();
 const createdCompoundIds:string[]=[];
 const cleanupPartialQueue=async()=>{
  await db.from("scientific_engine_jobs").delete().eq("organisation_id",org).contains("input_snapshot",{screening_batch_id:batchId});
  await db.from("batch_screening_results").delete().eq("organisation_id",org).eq("batch_run_id",runId).contains("evidence_snapshot",{screening_batch_id:batchId});
  await db.from("screening_batch_items").delete().eq("organisation_id",org).eq("batch_id",batchId);
  if(createdCompoundIds.length)await db.from("compounds").delete().eq("organisation_id",org).in("id",createdCompoundIds);
  await db.from("screening_batches").delete().eq("id",batchId).eq("organisation_id",org);
 };
 for(const item of valid){
  const original=sources[Number(item.row_id)-1],meta=typeof original==="string"?{}:original;
  const v=item.validated;
  const {data:compound,error}=await db.from("compounds").insert({organisation_id:org,programme_id:programmeId,preferred_name:item.name,submitted_smiles:item.smiles,canonical_smiles:v.canonical_isomeric_smiles,isomeric_smiles:v.isomeric_smiles||null,inchikey:v.inchikey||null,molecular_formula:v.formula||null,molecular_weight:v.descriptors?.molecular_weight_g_mol??null,source_type:"database",source_reference:meta.chemblId||null,evidence_class:"computational_hypothesis",created_by:user.id,notes:"Imported into Outbreak Co-Pilot; docking results are computational prioritisation only."}).select("id").single();
  if(error||!compound){await cleanupPartialQueue();return NextResponse.json({error:"Could not register compound "+item.name+" in the workspace compound registry. Partial queue records were rolled back."},{status:500});}
  createdCompoundIds.push(compound.id);
  compoundIds.set(item.row_id,compound.id);
 }
 const items=valid.map((item,i)=>({id:randomUUID(),organisation_id:org,batch_id:batchId,ordinal:i+1,ligand_label:item.name,submitted_smiles:item.smiles,canonical_smiles:item.validated.canonical_isomeric_smiles,inchikey:item.validated.inchikey||null,molecular_formula:item.validated.formula||null,molecular_weight:item.validated.descriptors?.molecular_weight_g_mol??null,clogp:item.validated.descriptors?.clogp_rdkit??null,tpsa:item.validated.descriptors?.tpsa_angstrom2??null,validation_status:"valid",execution_status:"pending",compound_id:compoundIds.get(item.row_id),raw_record:{source:sources[Number(item.row_id)-1],rdkit_validation:item.validated}}));
 const {error:itemError}=await db.from("screening_batch_items").insert(items);
 if(itemError){await cleanupPartialQueue();return NextResponse.json({error:"Could not persist validated screening items: "+itemError.message+" Partial queue records were rolled back."},{status:500});}
 let queued=0;const failures:string[]=[];
 for(const item of items){
  try{
   const prepResponse=await fetch(chemistryUrl+"/v1/ligands/analyse",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+chemistryToken},body:JSON.stringify({smiles:item.canonical_smiles,generate_3d:true,include_2d:false,random_seed:config.seed||2026}),cache:"no-store",signal:AbortSignal.timeout(45000)});
   const prep=await prepResponse.json(),ligandPdbqt=prep?.docking_preparation?.pdbqt;
   if(!prepResponse.ok||typeof ligandPdbqt!=="string"||!ligandPdbqt.trim())throw new Error("RDKit/Meeko ligand preparation failed.");
   const source=valid.find(x=>compoundIds.get(x.row_id)===item.compound_id);
   const original=source?sources[Number(source.row_id)-1]:null;
   const {error:resultError}=await db.from("batch_screening_results").insert({organisation_id:org,batch_run_id:runId,compound_id:item.compound_id,ordinal:item.ordinal,validation_status:"valid",execution_status:"queued",screening_batch_item_id:item.id,evidence_snapshot:{source:original,screening_batch_id:batchId,ranking_status:"awaiting_computation"}});
   if(resultError)throw new Error("Could not create the Outbreak result manifest before queueing the worker.");
   const {data:job,error:jobError}=await db.from("scientific_engine_jobs").insert({organisation_id:org,programme_id:programmeId,engine_key:"autodock_vina",status:"queued",input_snapshot:{receptor_pdbqt:receptor,ligand_pdbqt:ligandPdbqt,center,size,screening_batch_id:batchId,screening_batch_item_id:item.id},parameters:{center,size,exhaustiveness:config.exhaustiveness||8,num_modes:config.num_modes||9,energy_range:config.energy_range||3,seed:config.seed||2026},created_by:user.id,submitted_at:new Date().toISOString()}).select("id").single();
   if(jobError||!job)throw new Error("Could not create durable Vina job.");
   await db.from("screening_batch_items").update({scientific_engine_job_id:job.id,execution_status:"queued"}).eq("id",item.id).eq("organisation_id",org);
   const {error:resultLinkError}=await db.from("batch_screening_results").update({docking_job_id:job.id,evidence_snapshot:{source:original,screening_batch_id:batchId,scientific_engine_job_id:job.id,ranking_status:"awaiting_computation"}}).eq("batch_run_id",runId).eq("screening_batch_item_id",item.id).eq("organisation_id",org);
   if(resultLinkError)throw new Error("Could not link the Vina job to the Outbreak result manifest.");
   queued++;
  }catch(e){const msg=e instanceof Error?e.message:"Queue failure";failures.push(item.ligand_label+": "+msg);await db.from("screening_batch_items").update({execution_status:"failed",worker_error:msg,completed_at:new Date().toISOString()}).eq("id",item.id).eq("organisation_id",org);await db.from("batch_screening_results").update({execution_status:"failed",failure_reason:msg}).eq("batch_run_id",runId).eq("compound_id",item.compound_id).eq("organisation_id",org);}
 }
 await db.from("screening_batches").update({status:queued?"running":"failed",started_at:new Date().toISOString(),failed_ligands:items.length-queued}).eq("id",batchId).eq("organisation_id",org);
 await db.from("batch_screening_runs").update({execution_batch_id:batchId,status:queued?"running":"failed",started_at:new Date().toISOString(),total_compounds:items.length,failed_compounds:items.length-queued}).eq("id",runId).eq("organisation_id",org);
 return NextResponse.json({ok:queued>0,run_id:runId,execution_batch_id:batchId,queued_count:queued,failed_count:items.length-queued,failures:failures.slice(0,20),message:"Validated compounds handed to the existing sequential AutoDock Vina job queue. Scores will appear only after worker completion."},{status:queued?202:422});
}
