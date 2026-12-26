import {NextResponse} from "next/server";
import {createHash,randomUUID} from "node:crypto";
import {createClient} from "@/lib/supabase/server";
import {getChemistryServiceConfig} from "@/lib/scientific-service-config";
export const runtime="nodejs";
export const maxDuration=60;
const MAX_BYTES=20*1024*1024,MAX_LIGANDS=500;
function csvRows(text:string){const rows:string[][]=[];let row:string[]=[],cell="",quoted=false;for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(ch===","&&!quoted){row.push(cell);cell=""}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=""}else cell+=ch}if(quoted)throw new Error("CSV contains an unterminated quoted field.");row.push(cell);if(row.some(x=>x.trim()))rows.push(row);if(!rows.length)throw new Error("CSV is empty.");const header=rows.shift()!.map(x=>x.trim().toLowerCase());const ni=header.findIndex(x=>["name","compound","ligand","id"].includes(x)),si=header.findIndex(x=>["smiles","canonical_smiles","isomeric_smiles"].includes(x));if(si<0)throw new Error("CSV requires a SMILES column.");const ci=header.indexOf("compound_id"),vi=header.indexOf("library_version_id"),hi=header.indexOf("library_membership_sha256"),ri=header.indexOf("source_reference"),ii=header.indexOf("inchi_key");return rows.map((r,i)=>({row_id:String(i+1),name:(r[ni]||"Ligand "+(i+1)).trim().slice(0,240),smiles:(r[si]||"").trim()||"INVALID_EMPTY_SMILES",compound_id:ci>=0?(r[ci]||"").trim():null,source_reference:ri>=0?(r[ri]||"").trim():null,inchi_key:ii>=0?(r[ii]||"").trim():null,library_version_id:vi>=0?(r[vi]||"").trim():null,library_membership_sha256:hi>=0?(r[hi]||"").trim():null}))}

export async function GET(request: Request) {
 const db=(await createClient()) as any;
 const {data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(memberError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const programmeId=new URL(request.url).searchParams.get("programme_id")||"";
 if(!/^[0-9a-f-]{36}$/i.test(programmeId))return NextResponse.json({error:"A valid research programme is required."},{status:400});
 const {data:programme,error:programmeError}=await db.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",members[0].organisation_id).maybeSingle();
 if(programmeError||!programme)return NextResponse.json({error:"Research programme not found in this workspace."},{status:404});
 const {data,error}=await db.from("screening_batches").select("id,label,status,total_ligands,validated_ligands,completed_ligands,failed_ligands,target_id,created_at").eq("organisation_id",members[0].organisation_id).eq("programme_id",programmeId).order("created_at",{ascending:false}).limit(50);
 if(error)return NextResponse.json({error:"Could not load saved screening batches: "+error.message},{status:500});
 return NextResponse.json({batches:data||[]});
}

export async function POST(request:Request){
 const db=(await createClient()) as any,{data:{user},error:authError}=await db.auth.getUser();if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(memberError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const org=members[0].organisation_id;if(!["owner","admin","principal_investigator","researcher"].includes(members[0].role))return NextResponse.json({error:"Your role cannot submit screening batches."},{status:403});
 const form=await request.formData(),file=form.get("file"),targetId=String(form.get("target_id")||""),programmeId=String(form.get("programme_id")||""),automatedProgrammePreparation=String(form.get("automated_programme_preparation")||"")==="true";
 let receptor=String(form.get("receptor_pdbqt")||"");
 if(!(file instanceof File)||!["csv","sdf"].includes(file.name.split(".").pop()?.toLowerCase()||""))return NextResponse.json({error:"Upload a CSV or SDF library."},{status:400});
 if(file.size===0||file.size>MAX_BYTES)return NextResponse.json({error:"Library must be between 1 byte and 20 MB."},{status:413});
 if(!targetId||(!automatedProgrammePreparation&&(!receptor.trim()||!form.get("center")||!form.get("size"))))return NextResponse.json({error:"Target, prepared receptor PDBQT and grid centre/size are required."},{status:400});
 const [target,programme]=await Promise.all([db.from("targets").select("id,programme_id,structure_accession,prepared_receptor_storage_path,prepared_receptor_sha256,prepared_receptor_manifest").eq("id",targetId).eq("organisation_id",org).maybeSingle(),programmeId?db.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",org).maybeSingle():Promise.resolve({data:null,error:null})]);
 if(target.error||!target.data)return NextResponse.json({error:"Target does not belong to this workspace."},{status:403});if(programmeId&&(programme.error||!programme.data))return NextResponse.json({error:"Programme does not belong to this workspace."},{status:403});if(automatedProgrammePreparation&&(!programmeId||target.data.programme_id!==programmeId))return NextResponse.json({error:"Automated screening preparation requires a target registered in the selected programme."},{status:409});
 const libraryId=String(form.get("library_id")||""),libraryVersionId=String(form.get("library_version_id")||""),libraryHash=String(form.get("library_membership_sha256")||"");
 let libraryProvenance:any=null,libraryMemberIds=new Set<string>();
 if(libraryId||libraryVersionId||libraryHash){
  if(!libraryId||!libraryVersionId||!/^[a-f0-9]{64}$/i.test(libraryHash))return NextResponse.json({error:"Frozen library provenance fields are incomplete."},{status:400});
  const [library,version,memberships]=await Promise.all([
   db.from("compound_libraries").select("id,name,programme_id").eq("id",libraryId).eq("organisation_id",org).maybeSingle(),
   db.from("compound_library_versions").select("id,library_id,version_number,membership_sha256").eq("id",libraryVersionId).eq("organisation_id",org).maybeSingle(),
   db.from("compound_library_version_members").select("compound_id,compound_snapshot").eq("version_id",libraryVersionId).eq("organisation_id",org)
  ]);
  if(library.error||!library.data||version.error||!version.data||memberships.error)return NextResponse.json({error:"Frozen library version is not accessible in this workspace."},{status:403});
  if(version.data.library_id!==libraryId||version.data.membership_sha256!==libraryHash)return NextResponse.json({error:"Frozen library version identity or SHA-256 does not match the submitted manifest."},{status:409});
  if(library.data.programme_id&&programmeId&&library.data.programme_id!==programmeId)return NextResponse.json({error:"Frozen library belongs to a different research programme."},{status:409});
  libraryMemberIds=new Set((memberships.data||[]).map((m:any)=>String(m.compound_id)));
  libraryProvenance={library_id:libraryId,library_name:library.data.name,library_version_id:libraryVersionId,version_number:version.data.version_number,membership_sha256:libraryHash,source:"immutable_compound_library_version",submitted_at:new Date().toISOString(),snapshot_member_count:memberships.data?.length??0};
 }
 const raw=Buffer.from(await file.arrayBuffer()),checksum=createHash("sha256").update(raw).digest("hex"),format=file.name.toLowerCase().endsWith(".sdf")?"sdf":"csv",text=raw.toString("utf8");
 if(text.includes("\\u0000"))return NextResponse.json({error:"Library contains binary or malformed text."},{status:422});
 const finite3=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==="number"&&Number.isFinite(n));
 let centre:number[],box:number[],receptorSha256="";
 if(automatedProgrammePreparation){
  const manifest=target.data.prepared_receptor_manifest||{};
  const compatibility=manifest.target_sequence_compatibility||{};
  const coverage=Number(compatibility.target_sequence_coverage_percent??0);
  const expectedCentre=manifest.pocket?.center_angstrom;
  const expectedBox=manifest.pocket?.box_size_angstrom;
  const storagePath=String(target.data.prepared_receptor_storage_path||"");
  const expectedHash=String(target.data.prepared_receptor_sha256||"");
  if(!storagePath||!/^[a-f0-9]{64}$/i.test(expectedHash))return NextResponse.json({error:"No persisted receptor artifact and integrity manifest are attached to this target. Run Find structures & prepare all targets again."},{status:409});
  if(coverage<80)return NextResponse.json({error:"Automated whole-target screening is blocked below 80% full-sequence coverage. Define and register a biological domain target for partial constructs."},{status:409});
  if(!finite3(expectedCentre)||!finite3(expectedBox)||expectedBox.some(n=>n<=0||n>40))return NextResponse.json({error:"The persisted target manifest has no valid provenance-linked pocket centre and grid dimensions. Re-run target preparation."},{status:409});
  const {data:storedArtifact,error:storageError}=await db.storage.from("scientific-artifacts").download(storagePath);
  if(storageError||!storedArtifact)return NextResponse.json({error:"The persisted receptor artifact could not be retrieved from private scientific storage. Re-run target preparation; no client-supplied receptor will be trusted."},{status:409});
  receptor=await storedArtifact.text();
  const receptorHash=createHash("sha256").update(receptor,"utf8").digest("hex");
  receptorSha256=receptorHash;
  if(receptor.length<100||!receptor.includes("ATOM")||receptorHash!==expectedHash)return NextResponse.json({error:"The persisted receptor artifact failed its SHA-256 integrity check. Re-run target preparation; no screening batch was created."},{status:409});
  centre=expectedCentre;
  box=expectedBox;
 } else {
  try{centre=JSON.parse(String(form.get("center")));box=JSON.parse(String(form.get("size")));}catch{return NextResponse.json({error:"Grid centre and box size must be valid JSON coordinate arrays."},{status:400});}
 }
 if(!finite3(centre)||!finite3(box)||box.some(n=>n<=0||n>40))return NextResponse.json({error:"Grid centre requires three finite numbers and each box edge must be between 0 and 40 Å."},{status:400});
 if(automatedProgrammePreparation){
  const {data:priorBatches,error:priorError}=await db.from("screening_batches")
   .select("id,status,total_ligands,validated_ligands,completed_ligands,failed_ligands,receptor_snapshot,parameters")
   .eq("organisation_id",org).eq("programme_id",programmeId).eq("target_id",targetId)
   .eq("input_checksum_sha256",checksum).order("created_at",{ascending:false}).limit(20);
  if(priorError)return NextResponse.json({error:"Could not check for an existing programme screening batch."},{status:500});
  const prior=(priorBatches||[]).find((row:any)=>String(row.receptor_snapshot?.receptor_sha256||"")===receptorSha256);
  if(prior)return NextResponse.json({ok:true,reused:true,batch_id:prior.id,submitted_count:prior.total_ligands,valid_count:prior.validated_ligands,invalid_count:Math.max(0,Number(prior.total_ligands||0)-Number(prior.validated_ligands||0)),duplicate_count:0,status:prior.status,message:"An identical target, compound-library input and receptor preparation already has a saved batch. The existing record was reused; no duplicate batch was created."},{status:200});
 }
 const exhaustiveness=Number(form.get("exhaustiveness")||8),numModes=Number(form.get("num_modes")||9),energyRange=Number(form.get("energy_range")||3),seed=Number(form.get("seed")||2026);
 if(!Number.isInteger(exhaustiveness)||exhaustiveness<1||exhaustiveness>64||!Number.isInteger(numModes)||numModes<1||numModes>20||!Number.isFinite(energyRange)||energyRange<1||energyRange>10||!Number.isInteger(seed)||seed<1)return NextResponse.json({error:"Vina parameters are outside supported limits."},{status:400});
 const chemistry=getChemistryServiceConfig(process.env);if(!chemistry)return NextResponse.json({error:"RDKit cheminformatics service is not configured. Check CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN."},{status:503});const base=chemistry.url,token=chemistry.token;
 let structures:any[]=[];
 try{if(format==="csv")structures=csvRows(text);else{const response=await fetch(base+"/v1/chemistry/sdf-to-smiles",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({sdf_text:text}),cache:"no-store",signal:AbortSignal.timeout(45000)});const parsed=await response.json();if(!response.ok)return NextResponse.json({error:parsed.detail||"RDKit could not parse SDF."},{status:422});structures=[...(parsed.structures||[]),...(parsed.invalid_records||[]).map((x:any)=>({row_id:String(x.row_id),name:"Invalid SDF record "+x.row_id,smiles:"INVALID_SDF_RECORD",parse_error:x.error||"RDKit could not parse this SDF record."}))];}}
 catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Could not parse library."},{status:422})}
 if(!structures.length||structures.length>MAX_LIGANDS)return NextResponse.json({error:"Library must contain 1–500 molecule records."},{status:422});
 if(libraryProvenance){
  const seen=new Set<string>();
  for(const row of structures){
   if(!row.compound_id||row.library_version_id!==libraryVersionId||row.library_membership_sha256!==libraryHash||!libraryMemberIds.has(row.compound_id)||seen.has(row.compound_id))return NextResponse.json({error:"Uploaded compound rows do not match the selected immutable library version. Screening was not created."},{status:409});
   seen.add(row.compound_id);
  }
  if(seen.size!==structures.length)return NextResponse.json({error:"Frozen library manifest contains duplicate or missing compound identities."},{status:409});
 }
 if(format==="sdf"&&structures.length===0)return NextResponse.json({error:"SDF contains no valid molecule records."},{status:422});
 const existing=await db.from("compounds").select("id,inchikey,canonical_smiles,programme_id").eq("organisation_id",org).limit(10000);
 if(existing.error)return NextResponse.json({error:"Could not check existing compound identities."},{status:500});const existingCompoundIds=new Set<string>((existing.data||[]).map((row:any)=>String(row.id)));
 if(automatedProgrammePreparation){
  const submittedIds=structures.map((row:any)=>String(row.compound_id||"")).filter(Boolean);
  const registryById=new Map((existing.data||[]).map((row:any)=>[String(row.id),row]));
  const missing=submittedIds.filter((id:string)=>!registryById.has(id));
  const wrongProgramme=submittedIds.filter((id:string)=>{const row:any=registryById.get(id);return row&&row.programme_id&&row.programme_id!==programmeId;});
  if(missing.length||wrongProgramme.length)return NextResponse.json({error:"Automated screening input contains compound IDs missing from this workspace or assigned to another programme. No batch was created.",missing_compound_count:missing.length,wrong_programme_count:wrongProgramme.length},{status:409});
 }
 const standard=await fetch(base+"/v1/ligands/batch-standardise",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({structures,existing:((existing.data||[]) as Array<{inchikey:string|null;canonical_smiles:string|null}>).map((x)=>({inchikey:x.inchikey||"",canonical_isomeric_smiles:x.canonical_smiles||""}))}),cache:"no-store",signal:AbortSignal.timeout(55000)});
 const result=await standard.json();if(!standard.ok)return NextResponse.json({error:result.detail||"RDKit validation failed."},{status:422});
 const batchId=randomUUID();
 const registryById=new Map((existing.data||[]).map((row:any)=>[String(row.id),row]));
 const byId=new Map((result.results||[]).map((x:any)=>[String(x.row_id),x]));
 const items=structures.map((x:any,i:number)=>{
  const v:any=byId.get(String(x.row_id));
  const registryRecord:any=x.compound_id?registryById.get(String(x.compound_id)):null;
  // A molecule already present in this workspace registry is not a duplicate
  // screening ligand. Reuse it only when RDKit confirms the exact same identity.
  // Duplicates within this submitted batch remain excluded.
  const registryIdentityReused=Boolean(
   automatedProgrammePreparation &&
   registryRecord &&
   v?.status==="duplicate" &&
   v?.duplicate_scope==="existing_registry" &&
   !v?.duplicate_of_row_id &&
   ((v?.inchikey && registryRecord.inchikey && v.inchikey===registryRecord.inchikey) ||
    (v?.canonical_isomeric_smiles && registryRecord.canonical_smiles && v.canonical_isomeric_smiles===registryRecord.canonical_smiles))
  );
  const validationStatus=v?.status==="valid"||registryIdentityReused?"valid":v?.status==="duplicate"?"duplicate":"invalid";
  return {
   id:randomUUID(),organisation_id:org,batch_id:batchId,
   compound_id:x.compound_id&&existingCompoundIds.has(String(x.compound_id))?String(x.compound_id):null,
   ordinal:i+1,ligand_label:x.name,submitted_smiles:x.smiles,
   canonical_smiles:v?.canonical_isomeric_smiles||null,inchikey:v?.inchikey||null,
   molecular_formula:v?.formula||null,molecular_weight:v?.descriptors?.molecular_weight_g_mol??null,
   clogp:v?.descriptors?.clogp_rdkit??null,tpsa:v?.descriptors?.tpsa_angstrom2??null,
   validation_status:validationStatus,
   validation_message:x.parse_error||(registryIdentityReused?"existing_registry_identity_reused":v?.error||v?.duplicate_scope||null),
   execution_status:"pending",
   raw_record:{
    ...(v||{}),rdkit_reported_status:v?.status||null,registry_identity_reused:registryIdentityReused,
    source_compound_id:x.compound_id||null,source_reference:x.source_reference||null,
    submitted_inchikey:x.inchi_key||null,
    ...(libraryProvenance?{compound_library:{...libraryProvenance,compound_id:x.compound_id}}:{})
   }
  };
 });
 const acceptedCount=items.filter((item:any)=>item.validation_status==="valid").length;
 const invalidCount=items.filter((item:any)=>item.validation_status==="invalid").length;
 const duplicateCount=items.filter((item:any)=>item.validation_status==="duplicate").length;
 const {error:batchError}=await db.from("screening_batches").insert({
  id:batchId,organisation_id:org,programme_id:programmeId||target.data.programme_id||null,
  target_id:targetId,label:file.name,input_format:format,input_filename:file.name,
  input_checksum_sha256:checksum,
  receptor_snapshot:{receptor_sha256:createHash("sha256").update(receptor,"utf8").digest("hex"),receptor_pdbqt:receptor},
  parameters:{center:centre,size:box,exhaustiveness,num_modes:numModes,energy_range:energyRange,seed,
   ...(automatedProgrammePreparation?{preparation_mode:"automated_programme",receptor_sha256:receptorSha256}:{}),
   ...(libraryProvenance?{compound_library:libraryProvenance}:{})},
  status:"validating",total_ligands:structures.length,validated_ligands:acceptedCount,
  failed_ligands:invalidCount+duplicateCount,created_by:user.id
 });
 if(batchError){
  if(automatedProgrammePreparation&&batchError.code==="23505"){
   const {data:concurrent}=await db.from("screening_batches").select("id,status,total_ligands,validated_ligands,completed_ligands,failed_ligands")
    .eq("organisation_id",org).eq("programme_id",programmeId).eq("target_id",targetId).eq("input_checksum_sha256",checksum)
    .eq("parameters->>preparation_mode","automated_programme").eq("parameters->>receptor_sha256",receptorSha256).maybeSingle();
   if(concurrent)return NextResponse.json({ok:true,reused:true,batch_id:concurrent.id,submitted_count:concurrent.total_ligands,valid_count:concurrent.validated_ligands,invalid_count:concurrent.failed_ligands||0,duplicate_count:0,status:concurrent.status,message:"A concurrent request already created this identical batch. The existing record was reused."},{status:200});
  }
  return NextResponse.json({error:"Could not create batch record: "+batchError.message},{status:500});
 };
 const {error:itemError}=await db.from("screening_batch_items").insert(items);if(itemError)return NextResponse.json({error:"Could not persist batch ligand validation results: "+itemError.message,batch_id:batchId},{status:500});
 await db.from("screening_batches").update({status:"review_required"}).eq("id",batchId).eq("organisation_id",org);
 return NextResponse.json({ok:true,batch_id:batchId,submitted_count:structures.length,valid_count:acceptedCount,invalid_count:invalidCount,duplicate_count:duplicateCount,items:items.map(({id,ordinal,ligand_label,validation_status,validation_message})=>({id,ordinal,ligand_label,validation_status,validation_message})),message:"RDKit validation completed. Review the validated list and submit eligible ligands for sequential Vina execution."},{status:201});
}
