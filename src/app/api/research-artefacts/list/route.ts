import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
export async function GET(){
 const db=(await createClient()) as any,{data:{user},error}=await db.auth.getUser();
 if(error||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:membershipError}=await db.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(membershipError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const {data:preference,error:preferenceError}=await db.from("user_workspace_preferences").select("active_programme_id").eq("user_id",user.id).eq("organisation_id",members[0].organisation_id).maybeSingle();
 if(preferenceError)return NextResponse.json({error:"Could not resolve the active programme."},{status:500});
 let query=db.from("research_artifacts").select("id,label,programme_id,artifact_type,research_category,verification_status,checksum_sha256,mime_type,file_size_bytes,original_filename,duplicate_of_artifact_id,review_notes,created_at,storage_path").eq("organisation_id",members[0].organisation_id);
 if(preference?.active_programme_id)query=query.eq("programme_id",preference.active_programme_id);
 const {data,error:readError}=await query.order("created_at",{ascending:false}).limit(300);
 if(readError)return NextResponse.json({error:"Could not load artefact registry."},{status:500});
 const artifacts=await Promise.all((data||[]).map(async (row: {storage_path:string|null; [key:string]:unknown})=>{
  if(!row.storage_path)return {...row,download_url:null};
  const {data:signed}=await db.storage.from("scientific-artifacts").createSignedUrl(row.storage_path,300);
  return {...row,download_url:signed?.signedUrl||null};
 }));
 return NextResponse.json({ok:true,artifacts});
}