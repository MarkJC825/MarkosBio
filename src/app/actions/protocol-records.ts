"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
type ProtocolInput = { programmeId?: string; kind: "protocol"|"batch_record"|"protocol_deviation"; title: string; protocolCode?: string; version?: string; status?: string; owner?: string; scope?: string; materials?: string; equipment?: string; steps?: string; acceptance?: string; protocolRef?: string; experimentRef?: string; operator?: string; performedAt?: string; materialLots?: string; equipmentIds?: string; observations?: string; deviationRef?: string; impact?: string; containment?: string; capa?: string; reviewStatus?: string; literatureSourceIds?: string[] };
async function ctx() {
 const supabase = await createClient();
 const { data: { user } } = await supabase.auth.getUser();
 if (!user) return { error: "Authentication required." as const };
 const db = supabase as unknown as { from: (table: string) => any };
 const { data, error } = await db.from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
 if (error || !data?.length) return { error: "No accessible research workspace." as const };
 if (data.length !== 1) return { error: "Select one active research workspace." as const };
 return { supabase: db, user, org: data[0].organisation_id };
}
export async function listProtocolRecords() {
 const c = await ctx();
 if ("error" in c) return { ok: false as const, message: c.error, records: [], programmes: [], experiments: [], sources: [] };
 const [records, programmes, experiments, sources] = await Promise.all([
  c.supabase.from("research_protocol_records").select("*").eq("organisation_id",c.org).order("created_at",{ascending:false}),
  c.supabase.from("programmes").select("id,name").eq("organisation_id",c.org).order("name"),
  c.supabase.from("experiments").select("id,name").eq("organisation_id",c.org).order("name"),
  c.supabase.from("evidence_sources").select("id,title").eq("organisation_id",c.org).order("title")
 ]);
 if (records.error || programmes.error || experiments.error || sources.error) return { ok:false as const, message:"Could not load research protocol registers.", records:[], programmes:[], experiments:[], sources:[] };
 return { ok:true as const, records:records.data??[], programmes:programmes.data??[], experiments:experiments.data??[], sources:sources.data??[] };
}
export async function createProtocolRecord(input: ProtocolInput) {
 const c = await ctx();
 if ("error" in c) return { ok:false as const, message:c.error };
 if (!input.title?.trim() || !["protocol","batch_record","protocol_deviation"].includes(input.kind)) return { ok:false as const, message:"A title and valid protocol record type are required." };
 if (input.kind==="protocol" && (!input.protocolCode?.trim() || !input.version?.trim() || !input.steps?.trim())) return { ok:false as const, message:"Protocol code, version and procedure steps are required." };
 if (input.kind==="batch_record" && (!input.protocolRef?.trim() || !input.performedAt)) return { ok:false as const, message:"Link the executed protocol and enter its execution date." };
 if (input.kind==="protocol_deviation" && (!input.deviationRef?.trim() || !input.impact?.trim())) return { ok:false as const, message:"A deviation reference and impact assessment are required." };
 if (input.programmeId) { const {data}=await c.supabase.from("programmes").select("id").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle(); if (!data) return {ok:false as const,message:"Programme not found in this organisation."}; }
 const {data,error}=await c.supabase.from("research_protocol_records").insert({organisation_id:c.org,programme_id:input.programmeId||null,protocol_kind:input.kind,title:input.title.trim(),protocol_code:input.protocolCode||null,version:input.version||null,status:input.status||"draft",owner:input.owner||null,scope:input.scope||null,materials:input.materials||null,equipment:input.equipment||null,procedure_steps:input.steps||null,acceptance_criteria:input.acceptance||null,protocol_reference:input.protocolRef||null,experiment_reference:input.experimentRef||null,operator_identifier:input.operator||null,performed_at:input.performedAt||null,material_lots:input.materialLots||null,equipment_ids:input.equipmentIds||null,observations:input.observations||null,deviation_reference:input.deviationRef||null,impact_assessment:input.impact||null,containment:input.containment||null,capa:input.capa||null,review_status:input.reviewStatus||"not_reviewed",literature_source_ids:input.literatureSourceIds??[],created_by:c.user.id}).select("*").single();
 if (error) return {ok:false as const,message:"Could not save protocol record. Check linked records and permissions."};
 revalidatePath("/protocols"); revalidatePath("/experiments"); return {ok:true as const,record:data};
}

export async function updateProtocolRecord(id:string,input: ProtocolInput) {
 const c=await ctx(); if ("error" in c) return {ok:false as const,message:c.error};
 if (!id || !input.title?.trim() || !["protocol","batch_record","protocol_deviation"].includes(input.kind)) return {ok:false as const,message:"A record ID, title and valid record type are required."};
 if (input.kind==="protocol" && (!input.protocolCode?.trim() || !input.version?.trim() || !input.steps?.trim())) return {ok:false as const,message:"Protocol code, version and procedure steps are required."};
 if (input.kind==="batch_record" && (!input.protocolRef?.trim() || !input.performedAt)) return {ok:false as const,message:"Link the executed protocol and enter its execution date."};
 if (input.kind==="protocol_deviation" && (!input.deviationRef?.trim() || !input.impact?.trim())) return {ok:false as const,message:"A deviation reference and impact assessment are required."};
 if (input.programmeId) { const {data}=await c.supabase.from("programmes").select("id").eq("id",input.programmeId).eq("organisation_id",c.org).maybeSingle(); if (!data) return {ok:false as const,message:"Programme not found in this organisation."}; }
 const patch={programme_id:input.programmeId||null,title:input.title.trim(),protocol_code:input.protocolCode||null,version:input.version||null,status:input.status||"draft",owner:input.owner||null,scope:input.scope||null,materials:input.materials||null,equipment:input.equipment||null,procedure_steps:input.steps||null,acceptance_criteria:input.acceptance||null,protocol_reference:input.protocolRef||null,experiment_reference:input.experimentRef||null,operator_identifier:input.operator||null,performed_at:input.performedAt||null,material_lots:input.materialLots||null,equipment_ids:input.equipmentIds||null,observations:input.observations||null,deviation_reference:input.deviationRef||null,impact_assessment:input.impact||null,containment:input.containment||null,capa:input.capa||null,review_status:input.reviewStatus||"not_reviewed",updated_at:new Date().toISOString()};
 const {data,error}=await c.supabase.from("research_protocol_records").update(patch).eq("id",id).eq("organisation_id",c.org).eq("protocol_kind",input.kind).select("*").maybeSingle();
 if(error||!data)return {ok:false as const,message:"Protocol record not found or update is not permitted."};
 revalidatePath("/protocols");revalidatePath("/experiments");return {ok:true as const,record:data};
}

export async function deleteProtocolRecord(id:string) {
 const c=await ctx(); if ("error" in c) return {ok:false as const,message:c.error};
 const {data,error}=await c.supabase.from("research_protocol_records").delete().eq("id",id).eq("organisation_id",c.org).select("id").maybeSingle();
 if (error||!data) return {ok:false as const,message:"Protocol record not found or deletion is not permitted."};
 revalidatePath("/protocols"); return {ok:true as const};
}
