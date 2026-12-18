import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
export const runtime="nodejs";
export async function GET(_request:Request,{params}:{params:Promise<{runId:string}>}){
 const {runId}=await params;const db=(await createClient()) as any;
 const {data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:memberError}=await db.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(memberError||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const org=members[0].organisation_id;
 const {data:run,error:runError}=await db.from("batch_screening_runs").select("id,programme_id,target_id,pathogen_name,pathogen_class,status,total_compounds,completed_compounds,failed_compounds,execution_batch_id,created_at,completed_at").eq("id",runId).eq("organisation_id",org).maybeSingle();
 if(runError||!run)return NextResponse.json({error:"Outbreak screening run not found."},{status:404});
 const {data:results,error:resultsError}=await db.from("batch_screening_results").select("id,ordinal,compound_id,validation_status,execution_status,vina_affinity_kcal,chembl_potency_nm,chembl_potency_relation,chembl_assay_count,qsar_prediction_nm,qsar_prediction_pic50,qsar_uncertainty_sd,qsar_analogue_count,qsar_applicability_domain,qsar_evidence_snapshot,qsar_prediction_run_id,evidence_rank,ranking_components,evidence_snapshot,failure_reason,promoted_experiment_id,promoted_candidate_assessment_id,promoted_candidate_id").eq("batch_run_id",runId).eq("organisation_id",org).order("ordinal",{ascending:true});
 if(resultsError)return NextResponse.json({error:"Could not retrieve screening results."},{status:500});
 return NextResponse.json({ok:true,run,results:results||[]});
}
