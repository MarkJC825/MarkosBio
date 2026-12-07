import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to view saved docking runs." }, { status: 401 });

  const { data: memberships, error: membershipError } = await supabase
    .from("organisation_memberships")
    .select("organisation_id")
    .eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "No authorised research workspace was found." }, { status: 403 });
  const organisationIds = (memberships as Array<{ organisation_id: string }>).map(row => row.organisation_id);

  const { data, error } = await (supabase as any)
    .from("screening_jobs")
    .select("id,organisation_id,programme_id,target_id,compound_id,name,status,method,engine_name,engine_version,top_affinity_kcal,ranked_modes,parameters,docking_configuration,ligand_selection_snapshot,structure_accession,receptor_chain,structure_suitability,runtime_seconds,created_at,completed_at,artifact_manifest")
    .in("organisation_id", organisationIds)
    .eq("method", "molecular_docking")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: "Could not load saved docking history.", detail: error.message }, { status: 500 });

  const records = await Promise.all((data ?? []).map(async (job: Record<string, any>) => {
    const artifacts = job.artifact_manifest?.artifacts ?? {};
    const signed: Record<string, string> = {};
    for (const [key, artifact] of Object.entries(artifacts) as Array<[string, any]>) {
      if (!artifact?.saved || !artifact.path) continue;
      const { data: link } = await supabase.storage.from("scientific-artifacts").createSignedUrl(artifact.path, 300);
      if (link?.signedUrl) signed[key] = link.signedUrl;
    }
    return { ...job, signed_artifacts: signed };
  }));
  return NextResponse.json({ records });
}
