import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const ORGANISM_CLASSES = new Set([
  "virus",
  "bacterium",
  "archaeon",
  "protozoan",
  "helminth",
  "fungus",
  "other",
  "unresolved",
]);

function validateDockingConfiguration(configuration: unknown) {
  if (!configuration || typeof configuration !== "object") {
    return "A docking configuration is required.";
  }

  const value = configuration as {
    receptorPdbqt?: unknown;
    center?: unknown;
    size?: unknown;
  };
  if (typeof value.receptorPdbqt !== "string" || value.receptorPdbqt.length > 5_000_000) {
    return "Prepared receptor PDBQT is missing or exceeds the 5 MB limit.";
  }

  const atomLines = value.receptorPdbqt
    .split(/\r?\n/)
    .filter((line) => /^(ATOM  |HETATM)/.test(line));
  if (atomLines.length === 0) {
    return "Prepared receptor PDBQT must contain ATOM or HETATM records.";
  }

  const validAtoms = atomLines.every((line) => {
    if (line.length < 54) return false;
    return [line.slice(30, 38), line.slice(38, 46), line.slice(46, 54)]
      .every((coordinate) => coordinate.trim() !== "" && Number.isFinite(Number(coordinate)));
  });
  if (!validAtoms) {
    return "One or more receptor atom records contain invalid Cartesian coordinates.";
  }

  const center = value.center;
  const size = value.size;
  if (
    !Array.isArray(center) ||
    center.length !== 3 ||
    !center.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
  ) {
    return "Grid centre must contain three finite Cartesian coordinates.";
  }
  if (center.every((coordinate) => Math.abs(coordinate) < 1e-9)) {
    return "The default origin (0, 0, 0) is not an acceptable docking grid centre. Define a target pocket centre.";
  }
  if (
    !Array.isArray(size) ||
    size.length !== 3 ||
    !size.every((dimension) => typeof dimension === "number" && Number.isFinite(dimension) && dimension >= 4 && dimension <= 40)
  ) {
    return "Each docking box dimension must be between 4 and 40 Å.";
  }
  return null;
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const targetId = typeof body.targetId === "string" ? body.targetId : "";
  const programmeId = typeof body.programmeId === "string" ? body.programmeId : "";
  const organismName = typeof body.pathogenName === "string" ? body.pathogenName.trim() : "";
  const organismClass = typeof body.pathogenClass === "string" ? body.pathogenClass : "";
  const compounds = Array.isArray(body.compounds) ? body.compounds : [];

  if (!targetId || !programmeId || !organismName || !ORGANISM_CLASSES.has(organismClass)) {
    return NextResponse.json({
      error: "Organism name, supported organism class, programme and saved target are required.",
      supportedOrganismClasses: [...ORGANISM_CLASSES],
    }, { status: 400 });
  }
  if (compounds.length < 1 || compounds.length > 100) {
    return NextResponse.json({ error: "Provide between 1 and 100 compounds." }, { status: 400 });
  }
  const validCompounds = compounds.every((compound) => {
    if (!compound || typeof compound !== "object") return false;
    const item = compound as Record<string, unknown>;
    return typeof item.preferredName === "string" &&
      item.preferredName.trim().length > 0 &&
      typeof item.canonicalSmiles === "string" &&
      item.canonicalSmiles.trim().length > 0;
  });
  if (!validCompounds) {
    return NextResponse.json({
      error: "Every compound must include a preferred name and a non-empty canonical SMILES structure.",
    }, { status: 400 });
  }

  const configurationError = validateDockingConfiguration(body.configuration);
  if (configurationError) {
    return NextResponse.json({ error: configurationError }, { status: 400 });
  }

  const { data: memberships, error: membershipError } = await (supabase as any)
    .from("organisation_memberships")
    .select("organisation_id,role")
    .eq("user_id", user.id);
  if (membershipError || !memberships?.length) {
    return NextResponse.json({ error: "Workspace membership required" }, { status: 403 });
  }

  const roles = new Set(["owner", "admin", "principal_investigator", "researcher"]);
  const eligibleMembership = (memberships as Array<{ organisation_id: string; role: string }>).find((membership) => roles.has(membership.role));
  if (!eligibleMembership) {
    return NextResponse.json({ error: "Insufficient role" }, { status: 403 });
  }
  const organisationId = eligibleMembership.organisation_id;

  const { data: target, error: targetError } = await (supabase as any)
    .from("targets")
    .select("id,preferred_name,organism,uniprot_accession,structure_accession,programme_id")
    .eq("id", targetId)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (targetError || !target) {
    return NextResponse.json({ error: "Target not found in the active workspace." }, { status: 404 });
  }
  if (target.programme_id && target.programme_id !== programmeId) {
    return NextResponse.json({
      error: "Selected target belongs to a different programme. Select a target linked to this programme.",
    }, { status: 409 });
  }

  const { data: programme, error: programmeError } = await (supabase as any)
    .from("programmes")
    .select("id")
    .eq("id", programmeId)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (programmeError || !programme) {
    return NextResponse.json({ error: "Programme not found in the active workspace." }, { status: 404 });
  }

  const { data: run, error: insertError } = await (supabase.from("batch_screening_runs") as any)
    .insert({
      organisation_id: organisationId,
      programme_id: programmeId,
      target_id: targetId,
      pathogen_name: organismName,
      pathogen_class: organismClass,
      status: "queued",
      configuration: body.configuration,
      manifest: {
        target,
        compounds,
        organism: { name: organismName, organismClass },
        createdAt: new Date().toISOString(),
      },
      total_compounds: compounds.length,
      created_by: user.id,
    })
    .select("*")
    .single();

  if (insertError || !run) {
    return NextResponse.json({ error: insertError?.message ?? "Batch create failed" }, { status: 400 });
  }

  return NextResponse.json({
    run,
    resultsCreated: 0,
    note: "Screening manifest created. Submit ligands through the RDKit/Vina batch worker to generate results; no docking scores are fabricated.",
  }, { status: 201 });
}
