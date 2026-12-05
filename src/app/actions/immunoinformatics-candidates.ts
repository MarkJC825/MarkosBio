"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

type ShortlistedEpitope = {
  rowIndex: number;
  peptideSequence: string;
  hlaAllele: string;
  percentileRank: number;
  predictionScore: number | null;
  sourceRow: unknown[];
};

export async function createImmunoinformaticsCandidates(input: {
  sourceAnalysisId: string;
  candidates: ShortlistedEpitope[];
}) {
  if (!input || typeof input.sourceAnalysisId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(input.sourceAnalysisId) ||
      !Array.isArray(input.candidates) || input.candidates.length > 100) {
    return { ok: false as const, message: "Invalid immunoinformatics candidate request." };
  }
  if (input.candidates.length === 0) {
    return { ok: true as const, created: 0, message: "No rows were marked for candidate follow-up." };
  }

  const seen = new Set<number>();
  for (const candidate of input.candidates) {
    if (!Number.isSafeInteger(candidate.rowIndex) || candidate.rowIndex < 0 || seen.has(candidate.rowIndex)) {
      return { ok: false as const, message: "Candidate source rows must have unique, valid row indexes." };
    }
    seen.add(candidate.rowIndex);
    if (typeof candidate.peptideSequence !== "string" ||
        !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]{4,40}$/i.test(candidate.peptideSequence)) {
      return { ok: false as const, message: "A shortlisted row has no valid peptide sequence." };
    }
    if (typeof candidate.hlaAllele !== "string" ||
        !/^HLA-[A-Z0-9*:-]+$/i.test(candidate.hlaAllele)) {
      return { ok: false as const, message: "A shortlisted row has no valid HLA allele." };
    }
    if (typeof candidate.percentileRank !== "number" ||
        !Number.isFinite(candidate.percentileRank) ||
        candidate.percentileRank < 0 || candidate.percentileRank > 100) {
      return { ok: false as const, message: "A shortlisted row has no valid percentile rank." };
    }
    if (candidate.predictionScore !== null &&
        (typeof candidate.predictionScore !== "number" || !Number.isFinite(candidate.predictionScore))) {
      return { ok: false as const, message: "Prediction score must be a finite number." };
    }
    if (!Array.isArray(candidate.sourceRow) || candidate.sourceRow.length > 200) {
      return { ok: false as const, message: "The original IEDB row is invalid." };
    }
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { ok: false as const, message: "Sign in before creating scientific candidates." };
  }
  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (membershipError || !memberships?.length) {
    return { ok: false as const, message: "A MARKOS BIO research workspace is required." };
  }
  if (memberships.length !== 1) {
    return { ok: false as const, message: "Select one active research workspace before continuing." };
  }
  const organisationId = (memberships[0] as { organisation_id: string }).organisation_id;

  const { data: source, error: sourceError } = await supabase
    .from("immunoinformatics_analyses")
    .select("id,organisation_id,programme_id,analysis_type,tool_name,tool_version,external_pipeline_id,external_result_id,input_sequence_sha256,tool_parameters")
    .eq("id", input.sourceAnalysisId)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (sourceError || !source) {
    return { ok: false as const, message: "The source IEDB analysis is not available in this research workspace." };
  }
  const analysis = source as {
    id: string; organisation_id: string; programme_id: string | null;
    analysis_type: string; tool_name: string; tool_version: string | null;
    external_pipeline_id: string | null; external_result_id: string | null;
    input_sequence_sha256: string | null; tool_parameters: Record<string, unknown> | null;
  };
  if (!["mhc_i_binding", "mhc_ii_binding"].includes(analysis.analysis_type)) {
    return { ok: false as const, message: "Candidate conversion is only supported for MHC-I and MHC-II binding analyses." };
  }

  const candidateType = analysis.analysis_type === "mhc_i_binding" ? "mhc_i_peptide" : "mhc_ii_peptide";
  const rows = input.candidates.map(candidate => {
    const peptide = candidate.peptideSequence.toUpperCase();
    const allele = candidate.hlaAllele.toUpperCase();
    const key = [analysis.id, candidate.rowIndex, allele, peptide].join(":");
    return {
      organisation_id: organisationId,
      programme_id: analysis.programme_id,
      source_analysis_id: analysis.id,
      candidate_type: candidateType,
      candidate_key: key,
      label: peptide + " · " + allele,
      sequence: peptide,
      hla_allele: allele,
      percentile_rank: candidate.percentileRank,
      prediction_score: candidate.predictionScore,
      prioritisation_method: "IEDB " + analysis.tool_name + " percentile-rank screening",
      prioritisation_explanation:
        "Researcher-marked row from the full IEDB prediction result. Lower percentile rank indicates stronger predicted MHC binding within this tool output; it is not a probability of immunogenicity.",
      evidence_class: "computational_hypothesis",
      review_status: "pending",
      source_snapshot: {
        source_analysis_id: analysis.id,
        tool_name: analysis.tool_name,
        tool_version: analysis.tool_version,
        external_pipeline_id: analysis.external_pipeline_id,
        external_result_id: analysis.external_result_id,
        input_sequence_sha256: analysis.input_sequence_sha256,
        tool_parameters: analysis.tool_parameters,
        original_row_index: candidate.rowIndex,
        original_iedb_row: candidate.sourceRow,
      },
      created_by: user.id,
    };
  });

  const candidatesTable = supabase.from("scientific_candidates" as never) as unknown as {
    upsert: (values: Record<string, unknown>[], options: {
      onConflict: string; ignoreDuplicates: boolean;
    }) => {
      select: (columns: string) => Promise<{
        data: { id: string }[] | null; error: unknown;
      }>;
    };
  };
  const { data, error } = await candidatesTable
    .upsert(rows, {
      onConflict: "organisation_id,source_analysis_id,candidate_key",
      ignoreDuplicates: true,
    })
    .select("id");
  if (error) {
    return { ok: false as const, message: "Could not create candidate records from the selected IEDB rows." };
  }
  return {
    ok: true as const,
    created: data?.length ?? 0,
    message: "Selected epitopes are now linked to their IEDB source analysis and candidate review records.",
  };
}

export async function deleteScientificCandidate(id:string){
 if(!/^[0-9a-f-]{36}$/i.test(id))return{ok:false as const,message:"Invalid scientific candidate ID."};
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return{ok:false as const,message:"Authentication required."};
 const {data:memberships,error:membershipError}=await supabase.from("organisation_memberships").select("organisation_id").eq("user_id",user.id);
 if(membershipError||!memberships?.length)return{ok:false as const,message:"No accessible research workspace."};
 if(memberships.length!==1)return{ok:false as const,message:"Select one active workspace before deleting a candidate."};
 const organisationId=(memberships[0] as {organisation_id:string}).organisation_id;
 for(const [table,column] of [["research_project_record_links","scientific_candidate_id"],["vaccine_candidate_epitopes","scientific_candidate_id"],["research_artifacts","source_candidate_id"]] as const){
  const {count,error:dependencyError}=await supabase.from(table).select("id",{count:"exact",head:true}).eq(column,id).eq("organisation_id",organisationId);
  if(dependencyError)return{ok:false as const,message:"Could not verify downstream vaccine, artefact or project links. Nothing was deleted."};
  if((count??0)>0)return{ok:false as const,message:"This scientific candidate is linked to vaccine epitopes, research artefacts or a project. Resolve those dependencies before deleting it."};
 }
 const {data,error}=await supabase.from("scientific_candidates").delete().eq("id",id).eq("organisation_id",organisationId).select("id").maybeSingle();
 if(error||!data)return{ok:false as const,message:"Candidate could not be deleted. It may be linked to downstream evidence or protected by workspace permissions."};
 revalidatePath("/candidate-dossier");revalidatePath("/immunoinformatics");revalidatePath("/vaccine-research");revalidatePath("/research-reporting");return{ok:true as const};
}
