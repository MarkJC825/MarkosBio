import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Activity = { molecule_chembl_id?: string; standard_type?: string; standard_value?: string; standard_units?: string; standard_relation?: string; pchembl_value?: string; target_pref_name?: string; target_organism?: string; target_chembl_id?: string; assay_chembl_id?: string; document_chembl_id?: string; activity_id?: number };
const timeout = () => AbortSignal.timeout(15000);
const toPic = (value: number, unit: string) => {
  const u = unit.toLowerCase().replace(/[µμ]/g, "u").trim();
  const molar = u === "nm" ? value * 1e-9 : u === "um" || u === "umol/l" ? value * 1e-6 : u === "mm" ? value * 1e-3 : u === "m" ? value : NaN;
  return molar > 0 ? -Math.log10(molar) : NaN;
};

export async function POST(request: Request) {
  try {
    const body = await request.json() as { smiles?: string; target?: string; topK?: number };
    const smiles = String(body.smiles || "").trim();
    const target = String(body.target || "").trim().toLowerCase();
    const topK = Math.max(3, Math.min(20, Math.floor(Number(body.topK) || 10)));
    if (smiles.length < 3 || smiles.length > 2000) return NextResponse.json({ error: "Provide a valid canonical or isomeric SMILES string." }, { status: 400 });
    const similarityUrl = "https://www.ebi.ac.uk/chembl/api/data/similarity/" + encodeURIComponent(smiles) + "/55.json?limit=100";
    const response = await fetch(similarityUrl, { headers: { Accept: "application/json" }, signal: timeout(), next: { revalidate: 3600 } });
    if (!response.ok) return NextResponse.json({ error: "ChEMBL similarity search returned HTTP " + response.status }, { status: 502 });
    const payload = await response.json() as { molecules?: Array<{ molecule_chembl_id?: string; pref_name?: string; similarity?: string }> };
    const analogues = (payload.molecules || []).filter(x => x.molecule_chembl_id && Number(x.similarity) >= 55).slice(0, 40);
    const evidence: Array<{ chemblId: string; name: string; similarity: number; pIC50: number; endpoint: string; target: string; organism: string; citation: string; activityId: number; assayId: string; targetChemblId: string }> = [];
    for (const analogue of analogues) {
      const url = "https://www.ebi.ac.uk/chembl/api/data/activity.json?molecule_chembl_id=" + encodeURIComponent(String(analogue.molecule_chembl_id)) + "&limit=100&order_by=-pchembl_value";
      const activities = await fetch(url, { headers: { Accept: "application/json" }, signal: timeout(), next: { revalidate: 3600 } });
      if (!activities.ok) continue;
      const data = await activities.json() as { activities?: Activity[] };
      for (const row of data.activities || []) {
        if (!["IC50", "EC50"].includes(String(row.standard_type)) || row.standard_relation !== "=") continue;
        const activityTarget = String(row.target_pref_name || "");
        const targetId = String(row.target_chembl_id || "");
        if (target && !activityTarget.toLowerCase().includes(target) && targetId.toLowerCase() !== target) continue;
        const pic = Number(row.pchembl_value);
        const fallback = toPic(Number(row.standard_value), String(row.standard_units || ""));
        const pIC50 = Number.isFinite(pic) ? pic : fallback;
        if (!Number.isFinite(pIC50)) continue;
        evidence.push({ chemblId: String(analogue.molecule_chembl_id), name: String(analogue.pref_name || analogue.molecule_chembl_id), similarity: Number(analogue.similarity), pIC50, endpoint: String(row.standard_type), target: activityTarget, organism: String(row.target_organism || ""), citation: String(row.document_chembl_id || ""), activityId: Number(row.activity_id || 0), assayId: String(row.assay_chembl_id || ""), targetChemblId: targetId });
      }
    }
    const ranked = evidence.sort((a, b) => b.similarity - a.similarity).slice(0, topK);
    if (ranked.length < 3) return NextResponse.json({ error: "Fewer than three qualifying ChEMBL analogues were found. No QSAR estimate is reported.", analogues: ranked }, { status: 422 });
    const selectedRecords = target ? ranked.filter(x => x.target.toLowerCase().includes(target) || x.targetChemblId.toLowerCase() === target) : ranked;
    if (target && selectedRecords.length < 3) return NextResponse.json({ error: "Fewer than three target-matched ChEMBL records; no target-specific estimate is reported.", target, matchingRecords: selectedRecords }, { status: 422 });
    const weights = selectedRecords.map(x => Math.pow(x.similarity / 100, 2));
    const sum = weights.reduce((a, b) => a + b, 0);
    const mean = selectedRecords.reduce((s, x, i) => s + x.pIC50 * weights[i], 0) / sum;
    const variance = selectedRecords.reduce((s, x, i) => s + weights[i] * Math.pow(x.pIC50 - mean, 2), 0) / sum;
    const sd = Math.sqrt(variance);
    const minSimilarity = Math.min(...selectedRecords.map(x => x.similarity));
    const domain = minSimilarity >= 80 && ranked.length >= 5 ? "High" : minSimilarity >= 65 ? "Moderate" : "Out of Domain";
    return NextResponse.json({ method: "Similarity-weighted analogue pIC50 estimate", endpoint: "IC50/EC50", pIC50: mean, pIC50Lower95: mean - 1.96 * sd, pIC50Upper95: mean + 1.96 * sd, predictedPotencyMicroM: Math.pow(10, -mean) * 1e6, uncertaintySD: sd, applicabilityDomain: domain, minimumTanimoto: minSimilarity, analogueCount: selectedRecords.length, analogues: selectedRecords, targetMatched: Boolean(target), targetQuery: target || null, limitations: ["Exploratory nearest-analogue estimate, not a validated QSAR model.", "Uncertainty interval reflects analogue dispersion, not calibrated predictive coverage.", "Target and assay context must be reviewed before use."] });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "QSAR estimate failed." }, { status: 500 });
  }
}
