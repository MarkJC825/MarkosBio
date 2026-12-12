"use server";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
async function ctx(){
 const supabase=await createClient();const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{error:"Authentication required." as const};
 const {data,error}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(error||!data?.length)return{error:"No accessible research workspace." as const};
 if(data.length!==1)return{error:"Select one active research workspace." as const};
 const membership=data[0] as unknown as {organisation_id:string;role:string};
 return{supabase,user,org:membership.organisation_id,role:membership.role};
}
type DbClient=Awaited<ReturnType<typeof createClient>>;
async function loadOrgRows(client:DbClient,table:string,org:string,orderColumn:string,limit:number){
 const source=client.from(table as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{order:(column:string,options:{ascending:boolean})=>{limit:(count:number)=>Promise<{data:unknown[]|null;error:unknown}>}}}};
 return source.select("*").eq("organisation_id",org).order(orderColumn,{ascending:false}).limit(limit);
}
const allowed=(role:string,roles:string[])=>roles.includes(role);
async function verifyMembers(c:{supabase:Awaited<ReturnType<typeof createClient>>;org:string},ids:(string|null)[]){
 const wanted=[...new Set(ids.filter((id):id is string=>Boolean(id)))];
 if(!wanted.length)return true;
 const {data,error}=await c.supabase.from("organisation_memberships").select("user_id").eq("organisation_id",c.org).in("user_id",wanted);
 return !error&&(data?.length??0)===wanted.length;
}
export async function getProgrammeGovernanceData(){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 const tables=[["programmes","created_at"],["compounds","created_at"],["scientific_candidates","created_at"],["programme_governance_charters","created_at"],["programme_milestones","created_at"],["programme_reviews","created_at"],["stage_gate_decisions","created_at"],["organisation_memberships","created_at"],["record_versions","changed_at"]] as const;
 const values=await Promise.all(tables.map(async([table,orderColumn])=>{const {data,error}=await loadOrgRows(c.supabase,table,c.org,orderColumn,500);return{table,data:data??[],error};}));
 const failed=values.find(x=>x.error);if(failed)return{ok:false as const,message:"Could not load complete programme governance records."};
 const result=Object.fromEntries(values.map(x=>[x.table,x.data]));
 return{ok:true as const,...result,role:c.role,userId:c.user.id};
}
export async function saveProgrammeCharter(input:{programmeId:string;programmeLeadId:string|null;supervisorId:string|null;reviewCadenceDays:number;nextReviewDate:string|null;charter:string;successCriteria:string;gateCriteria:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator"]))return{ok:false as const,message:"Only workspace leadership can change a programme governance charter."};
 if(!input.programmeId||!Number.isInteger(input.reviewCadenceDays)||input.reviewCadenceDays<1||input.reviewCadenceDays>3650)return{ok:false as const,message:"Choose a programme and a review cadence between 1 and 3,650 days."};if(!(await verifyMembers(c,[input.programmeLeadId,input.supervisorId])))return{ok:false as const,message:"Programme lead and supervisor must be members of this research organisation."};
 const charterTable=c.supabase.from("programme_governance_charters" as never) as unknown as {upsert:(values:Record<string,unknown>,options:{onConflict:string})=>{select:(columns:string)=>{single:()=>Promise<{data:unknown;error:unknown}>}}};const {data,error}=await charterTable.upsert({organisation_id:c.org,programme_id:input.programmeId,programme_lead_id:input.programmeLeadId,supervisor_id:input.supervisorId,review_cadence_days:input.reviewCadenceDays,next_review_date:input.nextReviewDate||null,charter:input.charter,success_criteria:input.successCriteria,gate_criteria:input.gateCriteria,created_by:c.user.id},{onConflict:"programme_id"}).select("*").single();
 if(error)return{ok:false as const,message:"Could not save programme charter. Check programme and member references."};
 revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}
export async function createProgrammeMilestone(input:{programmeId:string;title:string;description:string;ownerId:string|null;dueDate:string|null;status:"planned"|"in_progress"|"blocked"|"completed"|"cancelled";completionNote:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","researcher"]))return{ok:false as const,message:"Your workspace role cannot create milestones."};
 if(!input.programmeId||input.title.trim().length<2)return{ok:false as const,message:"Programme and milestone title are required."};if(!(await verifyMembers(c,[input.ownerId])))return{ok:false as const,message:"Milestone owner must be a member of this research organisation."};
 const milestoneTable=c.supabase.from("programme_milestones" as never) as unknown as {insert:(values:Record<string,unknown>)=>{select:(columns:string)=>{single:()=>Promise<{data:unknown;error:unknown}>}}};const {data,error}=await milestoneTable.insert({organisation_id:c.org,programme_id:input.programmeId,title:input.title.trim(),description:input.description,owner_id:input.ownerId,due_date:input.dueDate||null,status:input.status,completion_note:input.completionNote,created_by:c.user.id}).select("*").single();
 if(error)return{ok:false as const,message:"Could not create programme milestone."};revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}
export async function updateProgrammeMilestone(input:{id:string;status:"planned"|"in_progress"|"blocked"|"completed"|"cancelled";completionNote:string;dueDate:string|null}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator"]))return{ok:false as const,message:"Only workspace leadership can update milestone status."};
 if(!input.id)return{ok:false as const,message:"Choose a milestone to update."};
 const milestoneTable=c.supabase.from("programme_milestones" as never) as unknown as {update:(values:Record<string,unknown>)=>{eq:(column:string,value:string)=>{eq:(column:string,value:string)=>{select:(columns:string)=>{maybeSingle:()=>Promise<{data:unknown;error:unknown}>}}}}};const {data,error}=await milestoneTable.update({status:input.status,completion_note:input.completionNote,due_date:input.dueDate,updated_at:new Date().toISOString()}).eq("id",input.id).eq("organisation_id",c.org).select("*").maybeSingle();
 if(error||!data)return{ok:false as const,message:"Could not update milestone. Check your role and record access."};
 revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}
export async function createProgrammeReview(input:{programmeId:string;reviewDate:string;reviewType:"scheduled"|"stage_gate"|"exception";decision:"continue"|"continue_with_actions"|"hold"|"close";rationale:string;actions:string;nextReviewDate:string|null}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","reviewer"]))return{ok:false as const,message:"Your workspace role cannot record an independent programme review."};
 if(!input.programmeId||input.rationale.trim().length<5)return{ok:false as const,message:"Programme and review rationale of at least five characters are required."};
 const reviewTable=c.supabase.from("programme_reviews" as never) as unknown as {insert:(values:Record<string,unknown>)=>{select:(columns:string)=>{single:()=>Promise<{data:unknown;error:unknown}>}}};const {data,error}=await reviewTable.insert({organisation_id:c.org,programme_id:input.programmeId,reviewer_id:c.user.id,review_date:input.reviewDate,review_type:input.reviewType,decision:input.decision,rationale:input.rationale.trim(),actions:input.actions,next_review_date:input.nextReviewDate}).select("*").single();
 if(error)return{ok:false as const,message:"Could not save programme review."};revalidatePath("/research-governance");revalidatePath("/research-reporting");return{ok:true as const,record:data};
}
export async function submitStageGate(input:{programmeId:string;fromStage:string;toStage:string;candidateId:string;versionReference:Record<string,unknown>&{compoundId?:string};gateOutcome?:string;rationale?:string;conditions?:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","researcher"]))return{ok:false as const,message:"Your workspace role cannot submit a stage gate."};
 const stageOrder=["discovery","target_assessment","hit_identification","hit_to_lead","lead_optimisation","preclinical"];
 if(!input.programmeId||stageOrder.indexOf(input.toStage)!==stageOrder.indexOf(input.fromStage)+1)return{ok:false as const,message:"Stage-gate requests must follow the next sequential research stage."};
 const outcomes=["Advance to Wet-Lab Validation","Advance to Next Discovery Stage","Conditional Hold (More Evidence Required)","No-Go / Archive"];
 if(!input.gateOutcome||!outcomes.includes(input.gateOutcome)||!input.rationale||input.rationale.trim().length<5)return{ok:false as const,message:"Choose a gate outcome and provide a scientific rationale of at least five characters."};
 const ids=input.versionReference?.recordVersionIds;
 if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(id=>typeof id!=="string"))return{ok:false as const,message:"Pin at least one and no more than 50 immutable record versions before submitting a stage gate."};
 const membershipTable=c.supabase.from("organisation_memberships" as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>Promise<{data:{user_id:string;role:string}[]|null;error:unknown}>}};
 const {data:members,error:membersError}=await membershipTable.select("user_id,role").eq("organisation_id",c.org);
 if(membersError||!members?.length)return{ok:false as const,message:"Could not verify workspace membership for stage-gate governance."};
 const soloOwner=members.length===1&&members[0].user_id===c.user.id&&members[0].role==="owner";
 if(members.length===1&&!soloOwner)return{ok:false as const,message:"Only the sole workspace owner can ratify a solo-workspace stage gate."};
 if(!input.candidateId)return{ok:false as const,message:"Select a scientific candidate before submitting a candidate-specific stage gate."};
 if(input.candidateId){
  const candidateTable=c.supabase.from("scientific_candidates" as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{eq:(column:string,value:string)=>{eq:(column:string,value:string)=>{maybeSingle:()=>Promise<{data:unknown;error:unknown}>}}}}};
  const {data:candidate,error:candidateError}=await candidateTable.select("id,programme_id").eq("id",input.candidateId).eq("organisation_id",c.org).eq("programme_id",input.programmeId).maybeSingle();
  if(candidateError||!candidate)return{ok:false as const,message:"The selected scientific candidate is not available in this organisation and programme."};
 }
 const versionsTable=c.supabase.from("record_versions" as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{in:(column:string,values:string[])=>Promise<{data:Record<string,unknown>[]|null;error:unknown}>}}};
 const {data:pinned,error:pinnedError}=await versionsTable.select("id,entity_type,entity_id,version_number,operation,changed_at,snapshot").eq("organisation_id",c.org).in("id",ids as string[]);
 if(pinnedError||!pinned||pinned.length!==new Set(ids).size)return{ok:false as const,message:"One or more pinned record versions are unavailable in this workspace."};
 const programmeVersion=pinned.some(v=>v.entity_type==="programmes"&&v.entity_id===input.programmeId);
 const linkedVersion=pinned.some(v=>String((v.snapshot as Record<string,unknown>|null)?.programme_id??"")===input.programmeId);
 if(!programmeVersion&&!linkedVersion)return{ok:false as const,message:"Pin at least one immutable version from the selected programme or one of its linked records."};
 const unrelated=pinned.filter(v=>!(v.entity_type==="programmes"&&v.entity_id===input.programmeId)&&((v.snapshot as Record<string,unknown>|null)?.programme_id!==input.programmeId));
 if(unrelated.length)return{ok:false as const,message:"Pinned snapshots must belong to the selected programme."};
 const programmeTable=c.supabase.from("programmes" as never) as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{eq:(column:string,value:string)=>{maybeSingle:()=>Promise<{data:unknown;error:unknown}>}}}};
 const {data:programme,error:programmeError}=await programmeTable.select("id,discovery_stage").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle();
 const currentProgramme=programme as {id:string;discovery_stage:string}|null;
 if(programmeError||!currentProgramme||currentProgramme.discovery_stage!==input.fromStage)return{ok:false as const,message:"The programme's current stage has changed. Refresh before submitting."};
 const gateTable=c.supabase.from("stage_gate_decisions" as never) as unknown as {insert:(values:Record<string,unknown>)=>{select:(columns:string)=>{single:()=>Promise<{data:unknown;error:unknown}>}}};
 const {data,error}=await gateTable.insert({organisation_id:c.org,programme_id:input.programmeId,candidate_id:input.candidateId??null,from_stage:input.fromStage,to_stage:input.toStage,status:"pending",submitted_version_reference:{recordVersionIds:ids,candidateId:input.candidateId??null,compoundId:input.versionReference.compoundId??null,pinnedVersions:pinned.map(v=>({id:v.id,entity_type:v.entity_type,entity_id:v.entity_id,version_number:v.version_number,operation:v.operation,changed_at:v.changed_at})),submittedAt:new Date().toISOString()},gate_outcome:input.gateOutcome,decision_rationale:input.rationale.trim(),conditions:input.conditions??"",created_by:c.user.id}).select("*").single();
 if(error)return{ok:false as const,message:"Could not submit stage-gate review."};
 let savedRecord=data;
 if(soloOwner){
  const status=input.gateOutcome==="Conditional Hold (More Evidence Required)"?"held":input.gateOutcome==="No-Go / Archive"?"rejected":"approved";
  const rpcClient=c.supabase as unknown as {rpc:(name:string,args:Record<string,unknown>)=>Promise<{error:unknown}>};
  const {error:ratificationError}=await rpcClient.rpc("decide_stage_gate",{p_decision_id:(data as {id:string}).id,p_status:status,p_rationale:input.rationale.trim(),p_conditions:input.conditions??"",p_gate_outcome:input.gateOutcome});
  if(ratificationError)return{ok:false as const,message:ratificationError instanceof Error?ratificationError.message:"The gate was submitted but solo-owner ratification could not be completed."};
  const {data:ratified,error:refreshError}=await c.supabase.from("stage_gate_decisions").select("*").eq("id",(data as {id:string}).id).eq("organisation_id",c.org).single();
  if(refreshError||!ratified)return{ok:false as const,message:"The decision was ratified, but its saved record could not be reloaded."};
  savedRecord=ratified;
 }
 revalidatePath("/research-governance");revalidatePath("/research-reporting");revalidatePath("/candidate-dossier");revalidatePath("/stage-gate");return{ok:true as const,record:savedRecord};
}
export async function decideStageGate(input:{decisionId:string;status:"approved"|"held"|"rejected";rationale:string;conditions:string;gateOutcome:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","reviewer"]))return{ok:false as const,message:"Only an authorised reviewer can decide a stage gate."};
 if(!input.decisionId||input.rationale.trim().length<5)return{ok:false as const,message:"A review decision and written rationale are required."};
 const rpcClient=c.supabase as unknown as {rpc:(name:string,args:Record<string,unknown>)=>Promise<{error:unknown}>};const {error}=await rpcClient.rpc("decide_stage_gate",{p_decision_id:input.decisionId,p_status:input.status,p_rationale:input.rationale.trim(),p_conditions:input.conditions,p_gate_outcome:input.gateOutcome});
 if(error)return{ok:false as const,message:error instanceof Error?error.message:"Could not record the independent stage-gate decision."};
 revalidatePath("/research-governance");revalidatePath("/research-reporting");revalidatePath("/stage-gates");revalidatePath("/stage-gate");revalidatePath("/candidate-dossier");return{ok:true as const};
}

export async function amendStageGateDecision(input:{decisionId:string;gateOutcome:string;rationale:string;conditions:string}){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(!allowed(c.role,["owner","admin","principal_investigator","reviewer"]))return{ok:false as const,message:"Authorised governance reviewer required."};
 if(!input.decisionId||input.rationale.trim().length<5)return{ok:false as const,message:"A written scientific rationale is required."};
 const rpc=c.supabase as unknown as {rpc:(name:string,args:Record<string,unknown>)=>Promise<{error:unknown}>};
 const {error}=await rpc.rpc("amend_stage_gate_decision",{p_decision_id:input.decisionId,p_gate_outcome:input.gateOutcome,p_rationale:input.rationale.trim(),p_conditions:input.conditions});
 if(error)return{ok:false as const,message:error instanceof Error?error.message:"Could not amend the stage-gate decision."};
 revalidatePath("/research-governance");revalidatePath("/stage-gate");revalidatePath("/candidate-dossier");revalidatePath("/research-reporting");
 return{ok:true as const};
}
export async function resetStageGateDecision(decisionId:string){
 const c=await ctx();if("error"in c)return{ok:false as const,message:c.error};
 if(c.role!=="owner")return{ok:false as const,message:"Only the workspace owner can reset a stage gate."};
 const rpc=c.supabase as unknown as {rpc:(name:string,args:Record<string,unknown>)=>Promise<{error:unknown}>};
 const {error}=await rpc.rpc("reset_stage_gate_decision",{p_decision_id:decisionId});
 if(error)return{ok:false as const,message:error instanceof Error?error.message:"Could not reset the stage-gate decision."};
 revalidatePath("/research-governance");revalidatePath("/stage-gate");revalidatePath("/candidate-dossier");revalidatePath("/research-reporting");
 return{ok:true as const};
}
