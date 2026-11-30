"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
export async function createProgramme(formData: FormData) {
 const name=String(formData.get("name")||"").trim();
 const diseaseArea=String(formData.get("disease_area")||"").trim();
 const researchQuestion=String(formData.get("research_question")||"").trim();
 const rationale=String(formData.get("rationale")||"").trim();
 if(name.length<2||name.length>160||diseaseArea.length<2||diseaseArea.length>160) redirect("/programmes?error=validation");
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser(); if(!user) redirect("/login");
 const {data:membership}=await supabase.from("organisation_memberships").select("organisation_id,role").eq("user_id",user.id).order("created_at",{ascending:true}).limit(1).maybeSingle();
 const membershipRecord = membership as unknown as { organisation_id: string; role: string } | null;
 if(!membershipRecord) redirect("/onboarding");
 if(!["owner","admin","researcher","contributor"].includes(membershipRecord.role)) redirect("/programmes?error=permission");
 const programmesTable = supabase.from("programmes") as unknown as { insert: (values: Record<string, unknown>) => Promise<{ error: unknown }> };
 const {error}=await programmesTable.insert({organisation_id:membershipRecord.organisation_id,name,disease_area:diseaseArea,research_question:researchQuestion||null,rationale:rationale||null,created_by:user.id});
 if(error) redirect("/programmes?error=create_failed");
 redirect("/programmes?created=1");
}