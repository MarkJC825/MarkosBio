import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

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

  const value = configuration as { center?: unknown; size?: unknown };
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
  let compounds = Array.isArray(body.compounds) ? body.compounds as Array<Record<string, unknown>> : [];

  if (!targetId || !programmeId || !organismName || !ORGANISM_CLASSES.has(organismClass)) {
    return NextResponse.json({
      error: "Organism name, supported organism class, programme and saved target are required.",
      supportedOrganismClasses: [...ORGANISM_CLASSES],
    }, { status: 400 });
  }
  if (compounds.length < 1 || compounds.length > 100) {
    return NextResponse.json({ error: "Provide between 1 and 100 compounds." }, { status: 400 });
  }
  // Resolve missing molecular structures server-side before creating any run records.
  // The browser sends source identifiers and preferred names; the API owns the database handoff.
  const resolveCompound = async (compound: Record<string, unknown>, index: number) => {
    const preferredName = typeof compound.preferredName === "string" ? compound.preferredName.trim()
      : typeof compound.name === "string" ? compound.name.trim() : "";
    let canonicalSmiles = typeof compound.canonicalSmiles === "string" ? compound.canonicalSmiles.trim()
      : typeof compound.smiles === "string" ? compound.smiles.trim() : "";
    const chemblId = typeof compound.chemblId === "string" ? compound.chemblId.trim().toUpperCase() : "";
    if (!canonicalSmiles && /^CHEMBL\\d+$/.test(chemblId)) {
      try {
        const response = await fetch("https://www.ebi.ac.uk/chembl/api/data/molecule/" + encodeURIComponent(chemblId) + ".json", {
          headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12000),
        });
        if (response.ok) {
          const record = await response.json();
          canonicalSmiles = record?.molecule_structures?.canonical_smiles ?? "";
        }
      } catch { /* Try PubChem by preferred name below. */ }
    }
    if (!canonicalSmiles && preferredName) {
      try {
        const response = await fetch("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/" +
          encodeURIComponent(preferredName) + "/property/ConnectivitySMILES/JSON", {
          headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12000),
        });
        if (response.ok) {
          const record = await response.json();
          canonicalSmiles = record?.PropertyTable?.Properties?.[0]?.ConnectivitySMILES ?? "";
        }
      } catch { /* Report unresolved compounds without creating partial run records. */ }
    }
    return {
      ...compound,
      preferredName,
      name: preferredName,
      canonicalSmiles: typeof canonicalSmiles === "string" ? canonicalSmiles.trim() : "",
      chemblId: chemblId || null,
      source: typeof compound.source === "string" ? compound.source : (chemblId ? "ChEMBL" : "PubChem"),
      sourceOrdinal: index + 1,
    };
  };
  compounds = await Promise.all(compounds.map(resolveCompound));
  const unresolvedCompounds = compounds.filter(compound =>
    typeof compound.preferredName !== "string" || !compound.preferredName ||
    typeof compound.canonicalSmiles !== "string" || !compound.canonicalSmiles
  );
  if (unresolvedCompounds.length) {
    return NextResponse.json({
      error: "Some compounds could not be resolved from ChEMBL or PubChem. No screening run or database records were created.",
      unresolved: unresolvedCompounds.map(compound => compound.preferredName || compound.chemblId || "Unnamed compound"),
    }, { status: 422 });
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
    .select("id,preferred_name,organism,uniprot_accession,structure_accession,programme_id,prepared_receptor_storage_path,prepared_receptor_sha256,prepared_receptor_manifest")
    .eq("id", targetId)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (targetError || !target) {
    return NextResponse.json({ error: "Target not found in the active workspace." }, { status: 404 });
  }
  if (!target.prepared_receptor_storage_path || !target.prepared_receptor_sha256 || !/^[0-9a-f]{64}$/.test(target.prepared_receptor_sha256)) {
    return NextResponse.json({ error: "Prepare and persist a validated target receptor before creating a screening run." }, { status: 422 });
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
      configuration: { center: (body.configuration as any).center, size: (body.configuration as any).size, receptorStoragePath: target.prepared_receptor_storage_path, receptorSha256: target.prepared_receptor_sha256, receptorManifest: target.prepared_receptor_manifest },
      manifest: {
        target: { id: target.id, preferred_name: target.preferred_name, organism: target.organism, structure_accession: target.structure_accession },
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
