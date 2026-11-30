"use server";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
async function ctx(){
 const supabase=await createClient();const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{error:"Authentication required." as const};
 const {data,error}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(error||!data?.length)return{error:"No accessible research workspace." as const};
 if(data.length!==1)return{error:"Select one active research workspace." as const};
 return{supabase,user,org:data[0].organisation_id,role:data[0].role};
}
const allowed=(role:string,roles:string[])=>roles.includes(role);
export async function getProgrammeGovernanceData(){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 const tables=[["programmes","created_at"],["programme_governance_charters","created_at"],["programme_milestones","created_at"],["programme_reviews","created_at"],["stage_gate_decisions","created_at"],["organisation_memberships","created_at"],["record_versions","changed_at"]] as const;
 const values=await Promise.all(tables.map(async([table,orderColumn])=>{const query=c.supabase.from(table as never).select("*").eq("organisation_id",c.org);const {data,error}=await query.order(orderColumn,{ascending:false}).limit(500);return{table,data:data??[],error};}));
 const failed=values.find(x=>x.error);if(failed)return{ok:false as const,message:"Could not load complete programme governance records."};
 const result=Object.fromEntries(values.map(x=>[x.table,x.data]));
 return{ok:true as const,...result,role:c.role,userId:c.user.id};
}
export async function saveProgrammeCharter(input:{programmeId:string;programmeLeadId:string|null;supervisorId:string|null;reviewCadenceDays:number;nextReviewDate:string|null;charter:string;successCriteria:string;gateCriteria:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator"]))return{ok:false as const,message:"Only workspace leadership can change a programme governance charter."};
 if(!input.programmeId||!Number.isInteger(input.reviewCadenceDays)||input.reviewCadenceDays<1||input.reviewCadenceDays>3650)return{ok:false as const,message:"Choose a programme and a review cadence between 1 and 3,650 days."};
 const {data,error}=await c.supabase.from("programme_governance_charters").upsert({organisation_id:c.org,programme_id:input.programmeId,programme_lead_id:input.programmeLeadId,supervisor_id:input.supervisorId,review_cadence_days:input.reviewCadenceDays,next_review_date:input.nextReviewDate||null,charter:input.charter,success_criteria:input.successCriteria,gate_criteria:input.gateCriteria,created_by:c.user.id},{onConflict:"programme_id"}).select("*").single();
 if(error)return{ok:false as const,message:"Could not save programme charter. Check programme and member references."};
 revalidatePath("/research-governance");return{ok:true as const,record:data};
}
export async function createProgrammeMilestone(input:{programmeId:string;title:string;description:string;ownerId:string|null;dueDate:string|null;status:"planned"|"in_progress"|"blocked"|"completed"|"cancelled";completionNote:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","researcher"]))return{ok:false as const,message:"Your workspace role cannot create milestones."};
 if(!input.programmeId||input.title.trim().length<2)return{ok:false as const,message:"Programme and milestone title are required."};
 const {data,error}=await c.supabase.from("programme_milestones").insert({organisation_id:c.org,programme_id:input.programmeId,title:input.title.trim(),description:input.description,owner_id:input.ownerId,due_date:input.dueDate||null,status:input.status,completion_note:input.completionNote,created_by:c.user.id}).select("*").single();
 if(error)return{ok:false as const,message:"Could not create programme milestone."};revalidatePath("/research-governance");return{ok:true as const,record:data};
}
export async function createProgrammeReview(input:{programmeId:string;reviewDate:string;reviewType:"scheduled"|"stage_gate"|"exception";decision:"continue"|"continue_with_actions"|"hold"|"close";rationale:string;actions:string;nextReviewDate:string|null}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","reviewer"]))return{ok:false as const,message:"Your workspace role cannot record an independent programme review."};
 if(!input.programmeId||input.rationale.trim().length<5)return{ok:false as const,message:"Programme and review rationale of at least five characters are required."};
 const {data,error}=await c.supabase.from("programme_reviews").insert({organisation_id:c.org,programme_id:input.programmeId,reviewer_id:c.user.id,review_date:input.reviewDate,review_type:input.reviewType,decision:input.decision,rationale:input.rationale.trim(),actions:input.actions,next_review_date:input.nextReviewDate}).select("*").single();
 if(error)return{ok:false as const,message:"Could not save programme review."};revalidatePath("/research-governance");return{ok:true as const,record:data};
}
export async function submitStageGate(input:{programmeId:string;fromStage:string;toStage:string;versionReference:Record<string,unknown>}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","researcher"]))return{ok:false as const,message:"Your workspace role cannot submit a stage gate."};
 if(!input.programmeId||!input.fromStage||!input.toStage||input.fromStage===input.toStage)return{ok:false as const,message:"Select a valid stage transition."};
 const ids=input.versionReference?.recordVersionIds;if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(id=>typeof id!=="string"))return{ok:false as const,message:"Pin at least one and no more than 50 immutable record versions before submitting a stage gate."};
 const {data:pinned,error:pinnedError}=await c.supabase.from("record_versions").select("id,entity_type,entity_id,version_number,operation,changed_at").eq("organisation_id",c.org).in("id",ids);
 if(pinnedError||!pinned||pinned.length!==new Set(ids).size)return{ok:false as const,message:"One or more pinned record versions are unavailable in this workspace."};
 const {data:programme,error:programmeError}=await c.supabase.from("programmes").select("id,discovery_stage").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle();
 if(programmeError||!programme||programme.discovery_stage!==input.fromStage)return{ok:false as const,message:"The programme's current stage has changed. Refresh before submitting."};
 const {data,error}=await c.supabase.from("stage_gate_decisions").insert({organisation_id:c.org,programme_id:input.programmeId,from_stage:input.fromStage,to_stage:input.toStage,status:"pending",submitted_version_reference:{recordVersionIds:ids,pinnedVersions:pinned,submittedAt:new Date().toISOString()},created_by:c.user.id}).select("*").single();
 if(error)return{ok:false as const,message:"Could not submit stage-gate review."};revalidatePath("/research-governance");return{ok:true as const,record:data};
}
export async function decideStageGate(input:{decisionId:string;status:"approved"|"held"|"rejected";rationale:string;conditions:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","reviewer"]))return{ok:false as const,message:"Only an authorised reviewer can decide a stage gate."};
 if(!input.decisionId||input.rationale.trim().length<5)return{ok:false as const,message:"A review decision and written rationale are required."};
 const {data:gate,error:gateError}=await c.supabase.from("stage_gate_decisions").select("*").eq("id",input.decisionId).eq("organisation_id",c.org).maybeSingle();
 if(gateError||!gate||gate.status!=="pending")return{ok:false as const,message:"This stage-gate request is no longer pending."};
 if(gate.created_by===c.user.id)return{ok:false as const,message:"The submitter cannot approve or decide their own stage gate."};
 const {data:programme,error:programmeError}=await c.supabase.from("programmes").select("id,discovery_stage").eq("id",gate.programme_id).eq("organisation_id",c.org).maybeSingle();
 if(programmeError||!programme||programme.discovery_stage!==gate.from_stage)return{ok:false as const,message:"Programme stage has changed since submission. The request cannot advance it."};
 const {data,error}=await c.supabase.from("stage_gate_decisions").update({status:input.status,reviewer_id:c.user.id,decision_rationale:input.rationale.trim(),conditions:input.conditions,decided_at:new Date().toISOString()}).eq("id",input.decisionId).eq("organisation_id",c.org).eq("status","pending").select("*").maybeSingle();
 if(error||!data)return{ok:false as const,message:"Could not record the stage-gate decision."};
 if(input.status==="approved"){
  const {data:updated,error:updateError}=await c.supabase.from("programmes").update({discovery_stage:gate.to_stage}).eq("id",gate.programme_id).eq("organisation_id",c.org).eq("discovery_stage",gate.from_stage).select("id").maybeSingle();
  if(updateError||!updated)return{ok:false as const,message:"Decision recorded, but programme stage did not advance because its current stage changed. Reconcile the gate before proceeding."};
 }
 revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}

export async function updateProgrammeMilestone(input:{id:string;status:"planned"|"in_progress"|"blocked"|"completed"|"cancelled";completionNote:string;dueDate:string|null}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","researcher"]))return{ok:false as const,message:"Your workspace role cannot update milestones."};
 if(!input.id)return{ok:false as const,message:"Select a milestone to update."};
 const {data,error}=await c.supabase.from("programme_milestones").update({status:input.status,completion_note:input.completionNote,due_date:input.dueDate||null,updated_at:new Date().toISOString()}).eq("id",input.id).eq("organisation_id",c.org).select("*").maybeSingle();
 if(error||!data)return{ok:false as const,message:"Could not update this milestone."};revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}
