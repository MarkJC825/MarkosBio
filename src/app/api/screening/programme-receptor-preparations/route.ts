import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const db = (await createClient()) as any;
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data: memberships, error: membershipError } = await db
    .from("organisation_memberships").select("organisation_id").eq("user_id", user.id);
  if (membershipError || !memberships?.length) return NextResponse.json({ error: "Workspace membership required." }, { status: 403 });
  if (memberships.length !== 1) return NextResponse.json({ error: "Select one active workspace." }, { status: 409 });

  const programmeId = new URL(request.url).searchParams.get("programme_id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(programmeId)) return NextResponse.json({ error: "A valid research programme is required." }, { status: 400 });
  const { data: programme, error: programmeError } = await db.from("programmes")
    .select("id").eq("id", programmeId).eq("organisation_id", memberships[0].organisation_id).maybeSingle();
  if (programmeError || !programme) return NextResponse.json({ error: "Research programme not found in this workspace." }, { status: 404 });

  const { data: targets, error } = await db.from("targets")
    .select("id,prepared_receptor_storage_path,prepared_receptor_sha256,prepared_receptor_manifest")
    .eq("organisation_id", memberships[0].organisation_id).eq("programme_id", programmeId);
  if (error) return NextResponse.json({ error: "Could not load persisted receptor preparation records." }, { status: 500 });

  const preparations = (targets || []).flatMap((target: any) => {
    const manifest = target.prepared_receptor_manifest || {};
    const compatibility = manifest.target_sequence_compatibility || {};
    const pocket = manifest.pocket || {};
    const path = String(target.prepared_receptor_storage_path || "");
    const sha256 = String(target.prepared_receptor_sha256 || "");
    const center = pocket.center_angstrom;
    const size = pocket.box_size_angstrom;
    if (!path || !/^[a-f0-9]{64}$/i.test(sha256) || !Array.isArray(center) || center.length !== 3 || !center.every(Number.isFinite)) return [];
    return [{
      target_id: target.id,
      storage_path: path,
      receptor_sha256: sha256,
      compatibility,
      center,
      size: Array.isArray(size) && size.length === 3 && size.every(Number.isFinite) ? size : [20, 20, 20],
      prepared_at: manifest.prepared_at || null,
      pdb_id: manifest.source?.accession || null,
      chain: manifest.selected_chain || null
    }];
  });
  return NextResponse.json({ preparations });
}
