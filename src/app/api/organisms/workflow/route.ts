import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runOrganismWorkflow } from "@/lib/biology/sequence-intelligence";
export const runtime="nodejs";
type J=Record<string,any>;
export async function POST(req:Request){
 const db=await createClient();const {data:{user},error:authError}=await db.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const {data:members,error}=await db.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id);
 if(error||!members?.length)return NextResponse.json({error:"Workspace membership required."},{status:403});
 if(members.length!==1)return NextResponse.json({error:"Select one active workspace."},{status:409});
 const member=members[0] as {organisation_id:string;role:string};
 if(!["owner","admin","principal_investigator","researcher"].includes(member.role))return NextResponse.json({error:"Insufficient role."},{status:403});
 let body:J;try{body=await req.json()}catch{return NextResponse.json({error:"Valid JSON required."},{status:400})}
 const contextId=String(body.organismContextId??"");
 const {data:ctx,error:ce}=await (db as any).from("organism_contexts").select("id,strain,isolate,lineage,host_context,organism_taxa(organism_group)").eq("id",contextId).eq("organisation_id",member.organisation_id).maybeSingle();
 if(ce||!ctx)return NextResponse.json({error:"Organism context not found."},{status:404});
 const tax=Array.isArray(ctx.organism_taxa)?ctx.organism_taxa[0]:ctx.organism_taxa;
 const result=runOrganismWorkflow({organismGroup:String(tax?.organism_group??"other"),sequence:String(body.sequence??""),referenceSequence:String(body.referenceSequence??""),molecule:body.molecule==="protein"?"protein":"dna",strain:ctx.strain,isolate:ctx.isolate,metadata:{assemblyAccession:body.assemblyAccession,segmentDesignation:body.segmentDesignation,lifeStage:body.lifeStage,ploidy:body.ploidy,lineage:ctx.lineage,hostContext:ctx.host_context}});
 const {data:run,error:saveError}=await (db as any).from("organism_workflow_runs").insert({organisation_id:member.organisation_id,organism_context_id:contextId,workflow_key:result.workflowKey,workflow_version:result.workflowVersion,organism_group:String(tax?.organism_group??"other"),input_manifest:{molecule:body.molecule==="protein"?"protein":"dna",queryLength:String(body.sequence??"").length,referenceLength:String(body.referenceSequence??"").length,referenceAccession:body.referenceAccession??null,strain:ctx.strain??null,isolate:ctx.isolate??null,assemblyAccession:body.assemblyAccession??null,segmentDesignation:body.segmentDesignation??null,lifeStage:body.lifeStage??null,ploidy:body.ploidy??null},output_manifest:result.outputs,status:result.status,limitations:result.limitations,executed_by:user.id}).select("id").single();
 if(saveError)return NextResponse.json({error:"Workflow ran but persistence failed.",detail:saveError.message,result},{status:500});
 return NextResponse.json({runId:run.id,...result});
}
