import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export const runtime="nodejs";
type J=Record<string,any>;
export async function POST(req:Request){
 const db=await createClient();const {data:{user},error:ae}=await db.auth.getUser();if(ae||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error:me}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);if(me||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const m=members[0] as {organisation_id:string;role:string};if(!["owner","admin","principal_investigator","researcher"].includes(m.role))return NextResponse.json({error:"Insufficient role."},{status:403});
 let b:J;try{b=await req.json()}catch{return NextResponse.json({error:"Valid JSON required."},{status:400})}
 const action=String(b.action??"create_claim");
 if(action==="create_claim"){
  const claim=String(b.claimText??"").trim();if(claim.length<12||claim.length>4000)return NextResponse.json({error:"Claim must contain 12–4000 characters."},{status:400});
  const contextId=b.organismContextId?String(b.organismContextId):null;
  if(contextId){const {data:c,error}=await (db as any).from("organism_contexts").select("id").eq("id",contextId).eq("organisation_id",m.organisation_id).maybeSingle();if(error||!c)return NextResponse.json({error:"Organism context not found."},{status:404})}
  const {data:row,error}=await (db as any).from("biological_claims").insert({organisation_id:m.organisation_id,organism_context_id:contextId,claim_text:claim,claim_type:["identity","mechanism","pathogenicity","host_range","drug_susceptibility","vaccine_response","diagnostic","epidemiology","other"].includes(String(b.claimType))?String(b.claimType):"other",created_by:user.id}).select("*").single();
  if(error)return NextResponse.json({error:"Claim creation failed.",detail:error.message},{status:500});return NextResponse.json({claim:row});
 }
 if(action==="review_evidence"){
  if(!["owner","admin","principal_investigator","reviewer"].includes(m.role))return NextResponse.json({error:"Only an authorised reviewer can assess claim evidence."},{status:403});
  const evidenceId=String(b.evidenceId??""),decision=String(b.decision??"");
  if(!["supports","contradicts","contextual","not_assessed"].includes(decision))return NextResponse.json({error:"Invalid evidence direction."},{status:400});
  const {data:link,error}=await (db as any).from("biological_claim_evidence").update({evidence_direction:decision,evidence_strength:["high","moderate","low","unassessed"].includes(String(b.strength))?String(b.strength):"unassessed",rationale:String(b.rationale??"").trim(),reviewer_status:"reviewed",assessed_by:user.id,assessed_at:new Date().toISOString()}).eq("id",evidenceId).eq("organisation_id",m.organisation_id).select("claim_id").maybeSingle();
  if(error||!link)return NextResponse.json({error:"Evidence review failed.",detail:error?.message},{status:404});
  const {data:items,error:itemsError}=await (db as any).from("biological_claim_evidence").select("evidence_direction,evidence_strength,reviewer_status").eq("claim_id",link.claim_id).eq("organisation_id",m.organisation_id);
  if(itemsError)return NextResponse.json({error:"Evidence reviewed but claim summary could not be refreshed."},{status:500});
  const reviewed=(items??[]).filter((x:J)=>x.reviewer_status==="reviewed");const hasSupport=reviewed.some((x:J)=>x.evidence_direction==="supports"),hasContradiction=reviewed.some((x:J)=>x.evidence_direction==="contradicts");
  const status=hasSupport&&hasContradiction?"mixed":hasSupport?"supported":hasContradiction?"contradicted":"insufficient_evidence";
  const {error:updateError}=await (db as any).from("biological_claims").update({status,reviewer_status:"reviewed",reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq("id",link.claim_id).eq("organisation_id",m.organisation_id);
  if(updateError)return NextResponse.json({error:"Evidence reviewed but claim status update failed.",detail:updateError.message},{status:500});
  return NextResponse.json({claimId:link.claim_id,status,reviewedEvidenceCount:reviewed.length,interpretation:"Claim status is a summary of reviewed user assessments, not an automated systematic review or independent truth determination."});
 }
 if(action==="review_history"){
  const claimId=String(b.claimId??"");
  if(!claimId)return NextResponse.json({error:"Claim identifier required."},{status:400});
  const {data:claim,error:claimError}=await (db as any).from("biological_claims").select("id").eq("id",claimId).eq("organisation_id",m.organisation_id).maybeSingle();
  if(claimError||!claim)return NextResponse.json({error:"Claim not found in this workspace."},{status:404});
  const {data:history,error}=await (db as any).from("biological_claim_evidence_review_audit").select("*").eq("organisation_id",m.organisation_id).eq("claim_id",claimId).order("reviewed_at",{ascending:false});
  if(error)return NextResponse.json({error:"Review history could not be loaded.",detail:error.message},{status:500});
  return NextResponse.json({claimId,history:history??[],immutable:true});
 }
 if(action==="link_evidence"){
  const claimId=String(b.claimId??""),recordId=String(b.recordId??""),rationale=String(b.rationale??"").trim();
  if(rationale.length<10||rationale.length>4000)return NextResponse.json({error:"Provide a 10–4000 character evidence rationale."},{status:400});
  const [{data:claim},{data:record}]=await Promise.all([(db as any).from("biological_claims").select("id").eq("id",claimId).eq("organisation_id",m.organisation_id).maybeSingle(),(db as any).from("external_source_records").select("id").eq("id",recordId).eq("organisation_id",m.organisation_id).maybeSingle()]);
  if(!claim||!record)return NextResponse.json({error:"Claim or source record not found in this workspace."},{status:404});
  const {data:link,error}=await (db as any).from("biological_claim_evidence").insert({organisation_id:m.organisation_id,claim_id:claimId,external_source_record_id:recordId,evidence_direction:["supports","contradicts","contextual","not_assessed"].includes(String(b.direction))?String(b.direction):"not_assessed",evidence_strength:["high","moderate","low","unassessed"].includes(String(b.strength))?String(b.strength):"unassessed",rationale,cited_excerpt:b.citedExcerpt?String(b.citedExcerpt).slice(0,5000):null,assessment_method:"human_review",reviewer_status:"pending",assessed_by:user.id}).select("*").single();
  if(error)return NextResponse.json({error:"Evidence link failed.",detail:error.message},{status:500});return NextResponse.json({evidence:link,interpretation:"Evidence direction is a user-entered preliminary assessment and remains pending review; the platform does not infer support from bibliographic metadata."});
 }
 return NextResponse.json({error:"Unsupported action."},{status:400});
}
