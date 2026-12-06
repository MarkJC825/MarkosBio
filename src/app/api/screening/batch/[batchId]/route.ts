import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
export async function GET(_request:Request,{params}:{params:Promise<{batchId:string}>}){
 const {batchId}=await params,db=(await createClient()) as any,{data:{user},error}=await db.auth.getUser();
 if(error||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:membershipError}=await db.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(membershipError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const org=members[0].organisation_id;
 const [batch,items]=await Promise.all([
  db.from("screening_batches").select("id,label,status,total_ligands,validated_ligands,completed_ligands,failed_ligands,created_at,completed_at,target_id,parameters").eq("id",batchId).eq("organisation_id",org).maybeSingle(),
  db.from("screening_batch_items").select("id,ordinal,ligand_label,validation_status,validation_message,execution_status,affinity_kcal,worker_error,inchikey,molecular_formula,molecular_weight,clogp,tpsa,promoted_candidate_id").eq("batch_id",batchId).eq("organisation_id",org).order("affinity_kcal",{ascending:true,nullsFirst:false}).order("ordinal")
 ]);
 if(batch.error||items.error)return NextResponse.json({error:"Could not load screening batch."},{status:500});
 if(!batch.data)return NextResponse.json({error:"Batch not found."},{status:404});
 return NextResponse.json({ok:true,batch:batch.data,items:items.data||[]});
}
