import {NextResponse} from "next/server";
import {createHash,randomUUID} from "node:crypto";
import {createClient} from "@/lib/supabase/server";
export const runtime="nodejs";
const MAX_BYTES=50*1024*1024;
const categories=["literature","experimental_raw","computational_output","chemical_file","structural_file","protocol_sop","report"];
export async function POST(request:Request){
 const db=(await createClient()) as any,{data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(memberError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const org=members[0].organisation_id;
 if(!["owner","admin","principal_investigator","researcher"].includes(members[0].role))return NextResponse.json({error:"Your role cannot upload artefacts."},{status:403});
 const {data:preference,error:preferenceError}=await db.from("user_workspace_preferences").select("active_programme_id").eq("user_id",user.id).eq("organisation_id",org).maybeSingle();
 if(preferenceError||!preference?.active_programme_id)return NextResponse.json({error:"Select an active programme before uploading research artefacts."},{status:409});
 const programmeId=String(preference.active_programme_id);
 const {data:programme,error:programmeError}=await db.from("programmes").select("id").eq("id",programmeId).eq("organisation_id",org).maybeSingle();
 if(programmeError||!programme)return NextResponse.json({error:"The active programme is not available in this workspace."},{status:403});
 const form=await request.formData(),file=form.get("file"),category=String(form.get("category")||"");
 if(!(file instanceof File)||!categories.includes(category))return NextResponse.json({error:"Choose a supported category and file."},{status:400});
 if(!file.size||file.size>MAX_BYTES)return NextResponse.json({error:"File must be between 1 byte and 50 MB."},{status:413});
 const bytes=Buffer.from(await file.arrayBuffer()),checksum=createHash("sha256").update(bytes).digest("hex");
 const {data:prior,error:duplicateError}=await db.from("research_artifacts").select("id,label").eq("organisation_id",org).eq("checksum_sha256",checksum).limit(1);
 if(duplicateError)return NextResponse.json({error:"Could not check duplicate artefacts."},{status:500});
 const id=randomUUID(),safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,180)||"upload.bin",path=org+"/"+programmeId+"/"+id+"/"+safeName;
 const {error:storageError}=await db.storage.from("scientific-artifacts").upload(path,bytes,{contentType:file.type||"application/octet-stream",upsert:false});
 if(storageError)return NextResponse.json({error:"Private artefact storage failed: "+storageError.message},{status:500});
 const duplicate=prior?.[0]||null;
 const {data,error}=await db.from("research_artifacts").insert({
  id,organisation_id:org,programme_id:programmeId,artifact_type:"other",label:file.name.slice(0,240),description:"External research upload awaiting independent verification.",
  storage_path:path,checksum_sha256:checksum,mime_type:file.type||"application/octet-stream",file_size_bytes:file.size,
  provenance:{upload_source:"research_artefact_registry",uploaded_filename:file.name},metadata:{},
  created_by:user.id,research_category:category,verification_status:duplicate?"duplicate":"quarantined",is_external_upload:true,
  duplicate_of_artifact_id:duplicate?.id||null,original_filename:file.name,uploaded_mime_type:file.type||"application/octet-stream"
 }).select("id,label,verification_status,checksum_sha256").single();
 if(error){await db.storage.from("scientific-artifacts").remove([path]);return NextResponse.json({error:"Artefact metadata could not be saved: "+error.message},{status:500});}
 return NextResponse.json({ok:true,artifact:data,duplicate_of:duplicate?.id||null},{status:201});
}
