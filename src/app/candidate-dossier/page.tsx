"use client";

import { getActiveProgrammePreference } from "@/app/actions/workspace-preferences";
import { WorkspaceShell } from "@/components/workspace-modules";
import { DualTrackTabs } from "@/components/dual-track-tabs";
import { SectionTabs } from "@/components/section-tabs";
import { getCandidateDossierData, getRatifiedCandidateDossierSnapshot } from "@/app/actions/candidate-dossier";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, Printer, FileDown, AlertTriangle } from "lucide-react";
import { downloadDossierPdf } from "@/lib/dossier-pdf";
import "./candidate-dossier.css";

type Row = Record<string, any>;
const sig = (value: unknown, digits = 4) => {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isFinite(n) ? n.toPrecision(digits) : "—";
};
const manifestOf = (row: Row) => (row.simulation_manifest ?? row.provenance_metadata?.simulationManifest ?? {}) as Row;
const toMicromolar = (value: unknown, unit: unknown) => {
  const n = Number(value); if (!Number.isFinite(n)) return NaN;
  const u = String(unit ?? "µM").toLowerCase().replace("μ", "µ");
  if (u === "nm" || u === "nanomolar") return n / 1000;
  if (u === "mm" || u === "millimolar") return n * 1000;
  if (u === "m" || u === "mol/l" || u === "molar") return n * 1_000_000;
  return n;
};
const assayName = (experiment?: Row) => experiment?.experiment_type === "biochemical_assay"
  ? "Biochemical" : experiment?.experiment_type === "cell_based_assay" ? "Cellular / organism" : "General / biophysical";
const assayBadge = (experiment?: Row) => experiment?.experiment_type === "biochemical_assay"
  ? "Biochemical Target Assay" : experiment?.experiment_type === "cell_based_assay"
    ? "Functional Cell/Organism Assay" : "General Bioactivity Assay";
const sourceLink = (compound: Row) => {
  const id = String(compound.source_reference ?? "");
  if (/^CHEMBL\d+$/i.test(id)) return "https://www.ebi.ac.uk/chembl/compound_report_card/" + id.toUpperCase();
  if (/^\d+$/.test(id)) return "https://pubchem.ncbi.nlm.nih.gov/compound/" + id;
  try {
    const url = new URL(id);
    if (url.protocol === "https:" && (
      (url.hostname === "pubchem.ncbi.nlm.nih.gov" && /^\/compound\/\d+\/?$/.test(url.pathname)) ||
      (url.hostname === "www.ebi.ac.uk" && /^\/chembl\/compound_report_card\/CHEMBL\d+\/?$/i.test(url.pathname))
    )) return url.toString();
  } catch {}
  return compound.source_url ?? null;
};

export default function CandidateDossier() {
  const [data, setData] = useState<any>(null), [error, setError] = useState("");
  const [loading, setLoading] = useState(true), [programmeId, setProgrammeId] = useState("all");
  const [compoundId, setCompoundId] = useState(""), [showObservations, setShowObservations] = useState(false), [showBibliography, setShowBibliography] = useState(false);
  const [snapshotBusy,setSnapshotBusy]=useState(false),[snapshotMessage,setSnapshotMessage]=useState("");
  const autoPrintStarted = useRef(false);
  useEffect(() => {
    let live = true;
    getActiveProgrammePreference().then(r => { if (live && r.ok) setProgrammeId(r.programmeId || "all"); });
    const sync = (event: Event) => { setProgrammeId((event as CustomEvent<string>).detail || "all"); setCompoundId(""); };
    window.addEventListener("markos-active-programme-change", sync);
    return () => { live = false; window.removeEventListener("markos-active-programme-change", sync); };
  }, []);
  useEffect(() => {
    let live = true;
    getCandidateDossierData().then(r => { if (!live) return; if (r.ok) setData(r); else setError(r.message); })
      .catch(() => { if (live) setError("Could not load organisation-scoped candidate evidence."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(window.location.search);
    const requestedCandidateId = params.get("candidateId");
    const requestedId = params.get("compoundId");
    const candidate = requestedCandidateId ? (data.scientificCandidates ?? []).find((item: Row) => item.id === requestedCandidateId) : null;
    const compoundId = candidate?.source_compound_id ?? requestedId;
    if (!compoundId) return;
    const requested = (data.compounds ?? []).find((item: Row) => item.id === compoundId);
    if (requested) {
      setProgrammeId(requested.programme_id ?? "all");
      setCompoundId(compoundId);
    }
  }, [data]);


  const programmes: Row[] = data?.programmes ?? [];
  const candidates: Row[] = useMemo(() => (data?.compounds ?? []).filter((c: Row) => programmeId === "all" || c.programme_id === programmeId), [data, programmeId]);
  const selected = candidates.find((c: Row) => c.id === compoundId) ?? candidates[0];
  const programme: Row | undefined = programmes.find((p: Row) => p.id === selected?.programme_id);
  const scoped = (key: string): Row[] => (data?.[key] ?? []).filter((r: Row) => r.programme_id === selected?.programme_id);
  const programmeTracks: Row[] = scoped("programmeTracks");
  const trackEnabled = (...keys: string[]) => {
    const row = programmeTracks.find((t: Row) => keys.includes(String(t.track_key ?? "").toLowerCase()));
    if (row) return row.enabled === true;
    const tracks = programme?.tracks ?? {};
    return keys.some(k => tracks[k] === true) || keys.some(k => programme?.[k + "_enabled"] === true);
  };
  const experiments: Row[] = scoped("experiments");
  const directExperiments = experiments.filter((e: Row) => e.compound_id === selected?.id
    || (Array.isArray(e.sample_manifest?.wells) && e.sample_manifest.wells.some((w: Row) => w.compoundId === selected?.id)));
  const experimentIds = new Set<string>(directExperiments.map((e: Row) => e.id));
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const e of experiments) {
      const twinOf = manifestOf(e).simulationTwinOf;
      if (twinOf && experimentIds.has(String(twinOf)) && !experimentIds.has(e.id)) { experimentIds.add(e.id); expanded = true; }
      if (experimentIds.has(e.id) && twinOf && !experimentIds.has(String(twinOf))) { experimentIds.add(String(twinOf)); expanded = true; }
    }
  }
  const dossierExperiments = experiments.filter((e: Row) => experimentIds.has(e.id));
  const observations: Row[] = scoped("observations").filter((o: Row) => experimentIds.has(o.experiment_id) || o.compound_id === selected?.id);
  const curves: Row[] = scoped("doseResponseCurves").filter((c: Row) => experimentIds.has(c.experiment_id) || c.compound_id === selected?.id);
  const screening: Row[] = scoped("screening").filter((s: Row) => s.compound_id === selected?.id || s.ligand_compound_id === selected?.id
    || (s.compound_id == null && dossierExperiments.some((e: Row) => e.target_id && e.target_id === s.target_id)));
  const batchRuns: Row[] = scoped("batchScreeningRuns");
  const batchRunIds = new Set<string>(batchRuns.filter((run: Row) => run.target_id && dossierExperiments.some((e: Row) => e.target_id===run.target_id)).map((run: Row)=>run.id));
  const batchResults: Row[] = scoped("batchScreeningResults").filter((result: Row) =>
    batchRunIds.has(result.batch_run_id) && (result.compound_id===selected?.id || dossierExperiments.some((e: Row)=>e.compound_id===result.compound_id)));

  const curveIds = new Set<string>(curves.map((curve: Row) => curve.id));
  const screeningIds = new Set<string>(screening.map((job: Row) => job.id));
  const candidateIds = new Set<string>(scoped("scientificCandidates").filter((candidate: Row) => candidate.source_compound_id === selected?.id).map((candidate: Row) => candidate.id));
  const linkedLiteratureIds = new Set<string>((data?.literatureSourceLinks ?? []).filter((link: Row) =>
    (link.entity_type === "compound" && link.entity_id === selected?.id)
    || (link.entity_type === "target" && dossierExperiments.some((experiment: Row) => experiment.target_id === link.entity_id))
    || (link.entity_type === "experiment" && experimentIds.has(link.entity_id))
  ).map((link: Row) => link.literature_source_id));
  const relationships: Row[] = scoped("relationships").filter((r: Row) =>
    (r.source_type === "compound" && r.source_id === selected?.id) || (r.target_type === "compound" && r.target_id === selected?.id)
    || (r.source_type === "dose_response_curve" && curveIds.has(r.source_id)) || (r.target_type === "dose_response_curve" && curveIds.has(r.target_id))
    || (r.source_type === "screening_workflow" && screeningIds.has(r.source_id)) || (r.target_type === "screening_workflow" && screeningIds.has(r.target_id))
    || (r.source_type === "scientific_candidate" && candidateIds.has(r.source_id)) || (r.target_type === "scientific_candidate" && candidateIds.has(r.target_id))
    || (r.source_type === "literature_source" && linkedLiteratureIds.has(r.source_id)) || (r.target_type === "literature_source" && linkedLiteratureIds.has(r.target_id))
    || experimentIds.has(r.source_id) || experimentIds.has(r.target_id));
  const targetIds = new Set<string>();
  dossierExperiments.forEach((e: Row) => { if (e.target_id) targetIds.add(e.target_id); });
  curves.forEach((c: Row) => { if (c.target_id) targetIds.add(c.target_id); });
  screening.forEach((s: Row) => { if (s.target_id) targetIds.add(s.target_id); });
  relationships.forEach((r: Row) => {
    if (["target", "biological_target", "biological_targets"].includes(String(r.source_type).toLowerCase())) targetIds.add(r.source_id);
    if (["target", "biological_target", "biological_targets"].includes(String(r.target_type).toLowerCase())) targetIds.add(r.target_id);
  });
  const scientificCandidates: Row[] = scoped("scientificCandidates").filter((candidate: Row) => candidate.source_compound_id === selected?.id);
  scientificCandidates.forEach((candidate: Row) => { if (candidate.target_id) targetIds.add(candidate.target_id); });
  const targets: Row[] = scoped("targets").filter((t: Row) => targetIds.has(t.id));
  const biologicalTargetLinks: Row[] = (data?.scientificEvidenceLinks ?? []).filter((link: Row) =>
    (link.source_type === "compound" && link.source_id === selected?.id && link.target_type === "biological_target")
    || (link.target_type === "compound" && link.target_id === selected?.id && link.source_type === "biological_target"));
  const biologicalTargetIds = new Set<string>(biologicalTargetLinks.map((link: Row) =>
    link.source_type === "biological_target" ? link.source_id : link.target_id));
  const biologicalTargets: Row[] = scoped("biologicalTargets").filter((target: Row) => biologicalTargetIds.has(target.id));
  biologicalTargets.forEach((target: Row) => { if (target.legacy_target_id) targetIds.add(target.legacy_target_id); });
  const targetRegister: Row[] = [
    ...targets,
    ...biologicalTargets.filter((target: Row) => !targets.some((t: Row) => t.id === target.legacy_target_id))
      .map((target: Row) => ({ ...target, id: "biological:" + target.id,
        preferred_name: target.target_classification ?? "Biological target hypothesis",
        biological_rationale: target.therapeutic_rationale ?? target.genetic_evidence ?? target.functional_evidence ?? "Rationale not supplied",
        gene_symbol: target.gene_id ?? "", organism: "", uniprot_accession: target.protein_id ?? "",
        protein_sequence: null, variant_construct: null, biological_target_id: target.id })),
  ];
  const protocols: Row[] = scoped("protocols").filter((p: Row) => dossierExperiments.some((e: Row) => e.protocol_record_id === p.id
    || (e.protocol_reference && e.protocol_reference === p.protocol_reference)));
  const literatureLinks: Row[] = (data?.literatureSourceLinks ?? []).filter((l: Row) =>
    (l.entity_type === "compound" && l.entity_id === selected?.id)
    || (l.entity_type === "target" && targets.some((t: Row) => t.id === l.entity_id))
    || (l.entity_type === "experiment" && experimentIds.has(l.entity_id))
    || (l.entity_type === "biological_target" && biologicalTargetIds.has(l.entity_id))
    || (l.entity_type === "protocol" && protocols.some((p: Row) => p.id === l.entity_id)));
  const protocolLiteratureIds = new Set<string>(protocols.flatMap((protocol: Row) => Array.isArray(protocol.literature_source_ids) ? protocol.literature_source_ids : []));
  const linkedLiterature: Row[] = (data?.literatureSources ?? []).filter((l: Row) => literatureLinks.some((x: Row) => x.literature_source_id === l.id) || protocolLiteratureIds.has(l.id));
  const manifestEvidence = [
    ...observations.flatMap((o: Row) => Array.isArray(manifestOf(o).evidence) ? manifestOf(o).evidence : []),
    ...dossierExperiments.flatMap((e: Row) => Array.isArray(manifestOf(e).evidence) ? manifestOf(e).evidence : []),
  ];
  const targetStructureCitations = targetRegister.flatMap((target: Row) => {
    const pdbIds = [target.structure_accession, target.pdb_accession, target.pdb_id, target.pdbId]
      .flatMap(value => Array.isArray(value) ? value : String(value ?? "").split(/[;,\\s]+/))
      .map((value: string) => String(value).trim().toUpperCase())
      .filter((value: string) => /^[0-9][A-Z0-9]{3}$/i.test(value));
    const structures = pdbIds.map((pdbId: string) => ({
      title: "Protein Data Bank structure " + pdbId, authors: target.structure_authors ?? "",
      year: target.structure_year ?? "", doi: target.structure_doi, pmid: target.structure_pmid,
      sourceId: pdbId, assayId: "", url: "https://www.rcsb.org/structure/" + pdbId,
    }));
    const targetCitation = target.primary_citation ?? target.literature_citation ?? target.citation ?? target.reference;
    const citation = targetCitation ? [{
      title: typeof targetCitation === "string" ? targetCitation : targetCitation.title ?? targetCitation.citation ?? "Target-associated primary literature",
      authors: typeof targetCitation === "object" ? targetCitation.authors ?? "" : target.citation_authors ?? "",
      year: typeof targetCitation === "object" ? targetCitation.year ?? "" : target.citation_year ?? "",
      doi: typeof targetCitation === "object" ? targetCitation.doi ?? target.doi : target.doi,
      pmid: typeof targetCitation === "object" ? targetCitation.pmid ?? target.pmid : target.pmid,
      sourceId: typeof targetCitation === "object" ? targetCitation.source_id ?? targetCitation.sourceId : target.source_id,
      assayId: "", url: target.citation_url ?? target.source_url,
    }] : [];
    return [...structures, ...citation];
  });
  const bibliographyCandidates = [
    ...linkedLiterature.map((l: Row) => ({
      title: l.title ?? l.citation ?? "Primary literature source", authors: l.authors ?? "", year: l.publication_year ?? l.year ?? "",
      doi: l.doi, pmid: l.pmid, sourceId: l.source_id ?? l.sourceId ?? l.chembl_id ?? l.chemblId,
      assayId: l.assay_chembl_id ?? l.assayChemblId, url: l.source_url ?? l.sourceUrl,
    })),
    ...manifestEvidence.map((m: Row) => ({
      title: m.citation ?? m.title ?? m.source ?? "ChEMBL / PubChem activity record", authors: m.authors ?? "", year: m.year ?? "",
      doi: m.doi, pmid: m.pmid ?? m.pubmed_id ?? m.pubmedId, sourceId: m.source_id ?? m.sourceId ?? m.chembl_id ?? m.chemblId,
      assayId: m.assay_chembl_id ?? m.assayChemblId, url: m.source_url ?? m.sourceUrl,
    })),
    ...targetStructureCitations,
  ];
  const bibliographyByIdentity = new Map<string, Row>();
  const bibliographyAliases = new Map<string, string>();
  for (const item of bibliographyCandidates) {
    const doi = String(item.doi ?? "").trim().toLowerCase();
    const pmid = String(item.pmid ?? "").trim();
    const sourceId = String(item.sourceId ?? "").trim().toUpperCase();
    const assayId = String(item.assayId ?? "").trim().toUpperCase();
    const aliases = [doi && "doi:" + doi, sourceId && "source:" + sourceId, assayId && "assay:" + assayId, pmid && "pmid:" + pmid].filter(Boolean) as string[];
    if (!aliases.length) {
      const titleKey = "title:" + String(item.title ?? "").trim().toLowerCase();
      if (titleKey === "title:") continue;
      aliases.push(titleKey);
    }
    const existingKey = aliases.map(alias => bibliographyAliases.get(alias)).find(Boolean);
    const key = existingKey ?? aliases[0];
    if (!bibliographyByIdentity.has(key)) bibliographyByIdentity.set(key, {
      title: item.title, authors: item.authors, year: item.year,
      identifier: doi ? "DOI: " + item.doi : sourceId ? sourceId : assayId ? assayId : pmid ? "PubMed " + pmid : item.url ?? "—",
    });
    aliases.forEach(alias => bibliographyAliases.set(alias, key));
  }
  const bibliography = [...bibliographyByIdentity.values()];
  const stageGates: Row[] = scoped("stageGateDecisions").filter((gate: Row) => gate.submitted_version_reference?.compoundId === selected?.id).sort((a: Row, b: Row) =>
    new Date(b.decided_at ?? b.created_at ?? 0).getTime() - new Date(a.decided_at ?? a.created_at ?? 0).getTime());
  const candidateAssessments: Row[] = scoped("assessments").filter((assessment: Row) =>
    assessment.compound_id === selected?.id || batchResults.some((result: Row) => result.id === assessment.evidence_summary?.result_id));
  const latestGate = stageGates[0];
  const gateDecisionRecorded = Boolean(latestGate && latestGate.status !== "pending");
  const gateOutcome = latestGate?.gate_outcome ?? (latestGate?.status === "approved" ? "Approved" : latestGate?.status === "held" ? "Held" : latestGate?.status === "rejected" ? "Rejected" : null);
  useEffect(() => {
    if (!selected || !data || autoPrintStarted.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("autoprint") !== "true" || params.get("compoundId") !== selected.id) return;
    const timer = window.setTimeout(() => {
      if (autoPrintStarted.current) return;
      autoPrintStarted.current = true;
      window.print();
      const next = new URL(window.location.href);
      next.searchParams.delete("autoprint");
      window.history.replaceState(window.history.state, "", next.pathname + next.search + next.hash);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [selected?.id, data]);
  const experimentFor = (id: string) => dossierExperiments.find((e: Row) => e.id === id);
  const targetFor = (id?: string) => targetRegister.find((t: Row) => t.id === id) ?? targets.find((t: Row) => t.id === id);
  const seedFor = (r: Row) => manifestOf(r).seed ?? r.diagnostics?.seed ?? r.fit_parameters?.seed ?? "—";
  const exportRatifiedSnapshotPdf = async () => {
    const params=new URLSearchParams(window.location.search);
    const requestedCandidateId=params.get("candidateId");
    const candidate=(data?.scientificCandidates??[]).find((item:Row)=>
      item.id===requestedCandidateId || (!requestedCandidateId && item.source_compound_id===selected?.id));
    if(!candidate){setSnapshotMessage("No scientific candidate is linked to this compound.");return;}
    setSnapshotBusy(true);setSnapshotMessage("");
    try{
      const result=await getRatifiedCandidateDossierSnapshot(candidate.id);
      if(!result.ok){setSnapshotMessage(result.message);return;}
      const snapshot=result.snapshot as Row;
      const sections=Object.entries(snapshot).filter(([key])=>!["checksum_sha256","stage_gate_decision_id","candidate_id"].includes(key))
        .map(([key,value])=>({heading:key.replace(/_/g," "),lines:[JSON.stringify(value,null,2)]}));
      sections.unshift({heading:"Snapshot integrity",lines:[
        "Candidate ID: "+candidate.id,
        "Snapshot SHA-256: "+result.checksum,
        "Artifact ID: "+result.artifact.id,
        "Snapshot schema: "+String(snapshot.schema_version??"unknown"),
        "Verified against the persisted immutable snapshot before export."
      ]});
      downloadDossierPdf({title:"Ratified Candidate Dossier",subtitle:String(candidate.label??selected?.preferred_name??candidate.id),
        filename:"ratified-candidate-dossier-"+candidate.id+".pdf",sections});
      setSnapshotMessage("Verified immutable snapshot exported.");
    }catch{setSnapshotMessage("Could not export the ratified snapshot.");}
    finally{setSnapshotBusy(false);}
  };

  const exportDossierPdf = () => {
    const portfolio = !selected;
    const compoundsForPdf: Row[] = portfolio
      ? (data?.compounds ?? []).filter((c: Row) => programmeId === "all" || c.programme_id === programmeId)
      : [selected];
    const lines = (items: Row[], render: (item: Row) => string) => items.length ? items.map(render) : ["No records available."];
    const sections = [
      { heading: "1. Executive candidate profile & readiness", lines: compoundsForPdf.flatMap((c: Row) => [
        "## " + (c.preferred_name ?? "Unnamed candidate"),
        "Registry ID: " + c.id,
        "Molecular formula: " + (c.molecular_formula ?? "Not recorded"),
        "Molecular weight: " + (c.molecular_weight ?? "Not recorded") + " g/mol",
        "SMILES: " + (c.canonical_smiles ?? c.submitted_smiles ?? "Not recorded"),
        "InChIKey: " + (c.inchikey ?? "Not recorded"),
        "Source: " + (c.source_type ?? "Compound registry") + " / " + (c.source_reference ?? "Not recorded")
      ]) },
      { heading: "2. Target & structural rationale", lines: lines(portfolio ? (data?.targets ?? []) : targetRegister, (t: Row) =>
        [t.preferred_name, "Gene: " + (t.gene_symbol ?? "—"), "Organism: " + (t.organism ?? "—"),
         "PDB/UniProt: " + (t.structure_accession ?? t.uniprot_accession ?? "—"),
         "Rationale: " + (t.biological_rationale ?? t.therapeutic_rationale ?? "Not supplied")].join(" | ")) },
      { heading: "3. Computational structure-based evidence", lines: lines(portfolio ? (data?.screening ?? []) : screening, (r: Row) =>
        [r.name ?? "Docking run", "Target: " + (r.target_id ?? "—"), "Structure: " + (r.structure_accession ?? r.pdb_id ?? "—"),
         "Affinity: " + (r.top_affinity_kcal ?? "—") + " kcal/mol", "Engine: " + (r.engine_name ?? r.software_name ?? "—"),
         "Status: " + (r.status ?? "—"), "Receptor SHA-256: " + (r.receptor_sha256 ?? "—"),
         "Ligand SHA-256: " + (r.ligand_sha256 ?? "—")].join(" | ")) },
      { heading: "4. Quantitative pharmacology & dose-response", lines: lines(portfolio ? (data?.doseResponseCurves ?? []) : curves, (c: Row) => {
        const fit = c.fit_parameters ?? {};
        const e = (data?.experiments ?? []).find((x: Row) => x.id === c.experiment_id);
        return [e?.name ?? "Experiment", "Endpoint: " + (c.response_definition ?? e?.protocol_name ?? "—"),
          "Target: " + (c.target_id ?? e?.target_id ?? "—"), "IC50/EC50: " + (fit.IC50 ?? fit.EC50 ?? fit.EC50_uM ?? "—") + " " + (c.concentration_unit ?? "µM"),
          "95% CI: " + (fit.IC50_CI95_low ?? fit.EC50_CI95_low ?? "—") + " to " + (fit.IC50_CI95_high ?? fit.EC50_CI95_high ?? "—"),
          "Hill slope: " + (fit.hillSlope ?? "—"), "R²: " + (fit.R2 ?? "—"),
          "Provenance: " + (c.provenance_type ?? "Unclassified")].join(" | ");
      }) },
      { heading: "5. Evidence synthesis & stage-gate governance", lines: [
        ...lines(portfolio ? (data?.relationships ?? []) : relationships, (r: Row) =>
          [r.relationship, r.source_type + " -> " + r.target_type, "Confidence: " + (r.confidence ?? "—"), "Rationale: " + (r.rationale ?? "Not supplied")].join(" | ")),
        ...lines(portfolio ? (data?.assessments ?? []) : candidateAssessments, (a: Row) =>
          ["Candidate assessment", "Stage: " + (a.assessment_stage ?? "—"), "Decision: " + (a.decision ?? "—"),
           "Rationale: " + (a.rationale ?? "Not supplied"), "Screening result: " + (a.evidence_summary?.result_id ?? "—"),
           "Simulation provenance: " + (a.evidence_summary?.simulation_provenance ?? "Not recorded")].join(" | ")),
        ...(portfolio ? (data?.stageGateDecisions ?? []) : stageGates).map((g: Row) =>
          ["## Stage-gate: " + (g.gate_outcome ?? g.status ?? "Decision"), "Stage: " + (g.from_stage ?? "—") + " -> " + (g.to_stage ?? "—"),
           "Decision rationale: " + (g.decision_rationale ?? "Not supplied"), "Conditions: " + (g.conditions ?? "None recorded"),
           "Governance: " + (g.governance_mode ?? "Not recorded"), "Ratified by: " + (g.ratified_by ?? g.reviewer_id ?? "Not recorded"),
           "Decision date: " + (g.decided_at ?? g.created_at ?? "Not recorded")].join(" | ")),
        "Evidence boundary: simulated observations are model-derived and must remain distinguishable from measured wet-lab data.",
        "Docking scores are model-dependent ranking outputs, not measured binding affinities. Predicted potency requires source-data review and independent experimental confirmation."
      ] },
      { heading: "6. Supporting literature & raw observation appendix", lines: [
        ...lines(portfolio ? (data?.literatureSources ?? []) : bibliography, (b: Row) =>
          [b.title, b.authors, b.year, b.doi, b.identifier, b.source_url].filter(Boolean).join(" | ")),
        ...lines(portfolio ? (data?.observations ?? []) : observations, (o: Row) =>
          ["Observation " + (o.id ?? ""), "Experiment: " + (o.experiment_id ?? "—"), "Well: " + (o.well_coordinate ?? o.well_id ?? "—"),
           "Endpoint: " + (o.endpoint ?? "—"), "Value: " + (o.value_numeric ?? "—") + " " + (o.unit ?? ""),
           "Concentration: " + (o.concentration_numeric ?? "—") + " " + (o.concentration_unit ?? ""),
           "Provenance: " + (o.provenance_type ?? "Unknown") + (o.is_synthetic ? " (simulated)" : "")].join(" | "))
      ] }
    ];
    downloadDossierPdf({
      title: portfolio ? "Markos Bio Research Portfolio" : "Candidate Evidence Dossier",
      subtitle: portfolio ? (programme?.name ?? "All programmes") : (selected.preferred_name ?? "Candidate") + " | " + (programme?.name ?? "Research programme"),
      filename: portfolio ? "markos-bio-" + (programmeId === "all" ? "workspace-portfolio" : "programme-portfolio") + ".pdf"
        : "candidate-evidence-dossier-" + String(selected.preferred_name ?? selected.id).toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".pdf",
      sections
    });
  };

  const exportDossier = () => {
    // Download is intentionally independent of candidate selection. If no compound is
    // selected, export the current programme/workspace portfolio rather than doing nothing.
    const programmeCompounds = (data?.compounds ?? []).filter((c: Row) => programmeId === "all" || c.programme_id === programmeId);
    const payload = {
      generatedAt: new Date().toISOString(),
      exportScope: selected ? "candidate" : "programme_portfolio",
      compound: selected ?? null,
      compounds: selected ? [selected] : programmeCompounds,
      programme: programme ?? (programmeId === "all" ? null : programmes.find((p: Row) => p.id === programmeId) ?? null),
      programmes: programmeId === "all" ? programmes : programmes.filter((p: Row) => p.id === programmeId),
      targets: selected ? targetRegister : data?.targets ?? [],
      experiments: selected ? dossierExperiments : data?.experiments ?? [],
      observations: selected ? observations : data?.observations ?? [],
      curves: selected ? curves : data?.doseResponseCurves ?? [],
      dockingRuns: selected ? screening : data?.screening ?? [],
      relationships: selected ? [...relationships, ...biologicalTargetLinks] : data?.relationships ?? [],
      candidateAssessments: selected ? candidateAssessments : data?.assessments ?? [],
      bibliography: selected ? bibliography : data?.literatureSources ?? [],
      latestStageGate: selected ? latestGate : data?.stageGateDecisions ?? [],
      limitations: ["Simulated observations are not wet-lab measurements.", "Docking scores are model-dependent and do not establish binding affinity.",
        "Potency estimates require fit diagnostics and source-data review.", "This dossier does not establish clinical efficacy or regulatory validation."]
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = selected
      ? "candidate-evidence-dossier-" + selected.id + ".json"
      : "markos-bio-" + (programmeId === "all" ? "workspace" : "programme-portfolio") + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return <WorkspaceShell active="Candidate Evidence Dossier" dataMode="supabase"><main className="dossier-page">
    <DualTrackTabs programmeId={programmeId!=="all"?programmeId:undefined} active="therapeutics" therapeuticsHref="/candidate-dossier" vaccinesHref="/vaccines" />
    <SectionTabs gap="4" tabs={[{ label: "Candidate Dossier", href: "/candidate-dossier" }, { label: "Programme Portfolio Report", href: "/research-reporting" }]} />
    <section className="dossier-hero"><small>TRANSLATIONAL CANDIDATE PROFILE · EVIDENCE TRACEABILITY</small><h1>Candidate Evidence Dossier</h1>
      <p>Executive scientific assessment of molecular identity, target rationale, computational structure evidence, quantitative pharmacology and translational readiness.</p></section>
    {error && <section className="dossier-warning"><AlertTriangle size={17} /><p>{error}</p></section>}
    {loading ? <section className="dossier-empty">Loading organisation-scoped evidence…</section> : !data ? <section className="dossier-empty">No accessible research workspace.</section> : <>
      <section className="dossier-select">
        <label>Programme<select value={programmeId} onChange={e => { setProgrammeId(e.target.value); setCompoundId(""); }}><option value="all">All programmes</option>{programmes.map((p: Row) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Candidate compound<select value={selected?.id ?? ""} onChange={e => setCompoundId(e.target.value)}><option value="">Select compound</option>{candidates.map((c: Row) => <option key={c.id} value={c.id}>{c.preferred_name}</option>)}</select></label>
        <div className="dossier-actions"><button onClick={exportRatifiedSnapshotPdf} disabled={loading||!selected||snapshotBusy}><FileDown size={14} /> {snapshotBusy?"Verifying snapshot…":"Download ratified snapshot PDF"}</button><button onClick={exportDossierPdf} disabled={loading || !data}><FileDown size={14} /> Download draft PDF</button><button onClick={exportDossier} disabled={loading || !data}><Download size={14} /> Download dossier data</button><button onClick={() => window.print()} disabled={loading || !data}><Printer size={14} /> Print / Save PDF</button></div>
      </section>
      {!selected ? <section className="dossier-empty">No compound is registered in this programme. <Link href="/compounds">Open compound registry</Link></section> : <>
        <section className="dossier-section dossier-full dossier-profile">
          <small>SECTION 1 · EXECUTIVE CANDIDATE PROFILE & READINESS</small><h2>{selected.preferred_name}</h2>
          <p className="dossier-smiles">{selected.canonical_smiles ?? selected.submitted_smiles ?? "Structure string not available in the compound registry."}</p>
          <div className="dossier-tags"><span>{selected.molecular_formula ?? "Formula unavailable"}</span><span>{selected.molecular_weight != null ? Number(selected.molecular_weight).toFixed(2) + " g/mol" : "Molecular weight unavailable"}</span>
            <span>{selected.inchikey ?? "InChIKey unavailable"}</span><span>In Silico Validated · Awaiting Wet-Lab Confirmation</span><span className={"dossier-stage-status " + (gateDecisionRecorded ? "ratified" : "pending")}>{gateDecisionRecorded ? "Ratified · " + gateOutcome : "Draft · Pending Stage-Gate Review"}</span></div>
          <p className="dossier-source">Source: {selected.source_type ?? "Compound registry"} · {selected.source_reference ?? "External identifier unavailable"} {sourceLink(selected) && <a href={sourceLink(selected)} target="_blank" rel="noreferrer">Open source record</a>}</p>
          <div className="dossier-metrics">{[["Targets", targetRegister.length], ["Literature citations", bibliography.length], ["Experiments", dossierExperiments.length],
            ["Saved 4PL curves", curves.length], ["Docking runs", screening.length], ["Evidence links", relationships.length + biologicalTargetLinks.length]].map(([label, value]) =>
            <article key={String(label)}><small>{label}</small><b>{value}</b></article>)}</div>
        </section>

        <section className="dossier-section dossier-full"><small>SECTION 2 · TARGET & STRUCTURAL RATIONALE</small><h3>Target and construct register</h3>
          {targetRegister.length ? <div className="dossier-table-wrap"><table className="dossier-table dossier-target-table"><thead><tr><th>Target name & construct</th><th>Gene / organism</th><th>Accession (PDB / UniProt)</th><th>Sequence status</th><th>Biological rationale</th></tr></thead>
            <tbody>{targetRegister.map((t: Row) => <tr key={t.id}><td>{t.preferred_name}{t.variant_construct ? " · " + t.variant_construct : ""}</td><td>{[t.gene_symbol, t.organism].filter(Boolean).join(" / ") || "Not supplied by target record"}</td>
              <td>{[t.structure_accession, t.uniprot_accession].filter(Boolean).join(" / ") || "Not supplied by target record"}</td><td>{t.protein_sequence ? "Sequence recorded" : "Sequence not supplied"}</td><td>{t.biological_rationale ?? "Rationale not supplied by target record"}</td></tr>)}</tbody></table></div>
            : <p>No target records are linked through this candidate’s experiments, curves, docking jobs or evidence relationships.</p>}
        </section>

        <section className="dossier-section dossier-full"><small>SCREENING PROVENANCE · OUTBREAK CO-PILOT</small><h3>Batch virtual-screen results</h3>
          {batchResults.length ? <div className="dossier-table-wrap"><table className="dossier-table"><thead><tr><th>Screening run</th><th>Rank</th><th>Vina affinity</th><th>ChEMBL prior</th><th>QSAR estimate</th><th>Promotion</th></tr></thead><tbody>{batchResults.map((result:Row)=>{const run=batchRuns.find((item:Row)=>item.id===result.batch_run_id);return <tr key={result.id}><td>{run?.pathogen_name??"Batch screening"} · {run?.status??"status unavailable"}</td><td>{result.evidence_rank??result.ordinal??"—"}</td><td>{result.vina_affinity_kcal==null?"—":Number(result.vina_affinity_kcal).toFixed(2)+" kcal/mol"}</td><td>{result.chembl_potency_nm==null?"No measured prior":Number(result.chembl_potency_nm).toPrecision(4)+" nM"} · {result.chembl_assay_count??0} assays</td><td>{result.qsar_prediction_nm==null?"Not estimated":Number(result.qsar_prediction_nm).toPrecision(4)+" nM"} · pIC50: {result.qsar_prediction_pic50??"—"}</td><td>{result.promoted_experiment_id?"Promoted to sandbox twin":"Not promoted"}</td></tr>})}</tbody></table></div>:<p>No batch screening results are linked to this candidate and target.</p>}
          <p className="text-xs text-gray-500">Vina is a docking score; ChEMBL values are public bioactivity priors; QSAR values are predictions. None alone is experimental validation for this target.</p>
        </section>
        <section className="dossier-section dossier-full"><small>SECTION 3 · COMPUTATIONAL STRUCTURE-BASED EVIDENCE</small><h3>Molecular docking comparison</h3>
          {screening.length ? <div className="dossier-table-wrap"><table className="dossier-table dossier-docking-table"><thead><tr><th>Target construct</th><th>PDB / chain</th><th>Top binding affinity (kcal/mol)</th><th>Grid center (X, Y, Z)</th><th>Engine & seed</th><th>Status</th></tr></thead>
            <tbody>{screening.map((s: Row) => { const grid = s.grid_center ?? s.parameters?.center_angstrom ?? s.docking_configuration?.center; return <tr key={s.id}>
              <td>{targetFor(s.target_id)?.preferred_name ?? s.name ?? "Target construct not named in job"}</td><td>{s.structure_accession ?? s.pdb_id ?? s.receptor_pdb_id ?? "PDB accession not supplied"}{s.receptor_chain ?? s.chain ? " / " + (s.receptor_chain ?? s.chain) : ""}</td>
              <td>{s.top_affinity_kcal == null ? "—" : Number(s.top_affinity_kcal).toFixed(2)}</td><td>{Array.isArray(grid) ? grid.map((v: number) => Number(v).toFixed(2)).join(", ") : "Grid center not supplied"}</td>
              <td>{s.engine_name ?? s.software_name ?? "Engine not recorded"} · {s.random_seed ?? s.parameters?.seed ?? "Seed not recorded"}</td><td>{s.status ?? "Status unavailable"}</td></tr>; })}</tbody></table></div>
            : <p>No docking execution records are linked to this candidate.</p>}
          {screening.map((s: Row) => <details className="dossier-technical" key={s.id}><summary>Technical checksums & pose files ▾ · {s.name ?? s.id}</summary>
            <p>Receptor SHA-256: {s.receptor_sha256 ?? "Not supplied"} · Ligand SHA-256: {s.ligand_sha256 ?? "Not supplied"}</p>
            {s.docked_poses_pdbqt && <pre>{s.docked_poses_pdbqt}</pre>}{(s.parameters || s.docking_configuration) && <pre>{JSON.stringify(s.parameters ?? s.docking_configuration, null, 2)}</pre>}</details>)}
        </section>

        <section className="dossier-section dossier-full"><small>SECTION 4 · QUANTITATIVE PHARMACOLOGY & DOSE-RESPONSE</small><h3>Unified saved 4PL results</h3>
          {curves.length ? <div className="dossier-table-wrap"><table className="dossier-table dossier-pharmacology-table"><thead><tr><th>Experiment</th><th>Assay type</th><th>Target</th><th>Endpoint</th><th>IC50 / EC50 (µM)</th><th>95% CI</th><th>Hill slope</th><th>R²</th><th>Provenance badge</th><th>Seed</th></tr></thead>
            <tbody>{curves.map((c: Row) => { const e = experimentFor(c.experiment_id); const fit = c.fit_parameters ?? {}; const potency = fit.IC50 ?? fit.EC50 ?? fit.EC50_uM ?? fit.Ki ?? fit.Kd;
              const low = fit.IC50_CI95_low ?? fit.EC50_CI95_low ?? fit.CI95_low, high = fit.IC50_CI95_high ?? fit.EC50_CI95_high ?? fit.CI95_high; const unit = c.concentration_unit ?? "µM";
              const endpoint = c.response_definition ?? e?.sample_manifest?.endpoint ?? e?.conditions?.endpoint ?? e?.protocol_name ?? "Endpoint defined by parent experiment";
              return <tr key={c.id}><td>{e?.name ?? "Experiment record"}</td><td>{assayName(e)} <span className="dossier-assay-badge">{assayBadge(e)}</span></td>
                <td>{targetFor(c.target_id ?? e?.target_id)?.preferred_name ?? e?.biological_system ?? "Target defined by parent experiment"}</td><td>{endpoint}</td>
                <td>{Number.isFinite(toMicromolar(potency, unit)) ? sig(toMicromolar(potency, unit)) + " µM" : "Potency estimate unavailable"}</td>
                <td>{low != null && high != null ? sig(toMicromolar(low, unit)) + "–" + sig(toMicromolar(high, unit)) + " µM" : "CI not reported by fit"}</td>
                <td>{sig(fit.hillSlope, 3)}</td><td>{fit.R2 == null ? "—" : Number(fit.R2).toFixed(3)}</td>
                <td>{c.provenance_type ?? "Provenance not classified"}{c.workspace_mode ? " · " + c.workspace_mode : ""}</td><td>{seedFor(c)}</td></tr>; })}</tbody></table></div>
            : <p>No saved dose-response curves are linked to this candidate’s experiment set.</p>}
        </section>

        <section className="dossier-section dossier-full"><small>SECTION 5 · EVIDENCE SYNTHESIS & STAGE-GATE GOVERNANCE</small><h3>Recorded evidence relationships</h3>
          {relationships.length ? relationships.map((r: Row) => <article key={r.id}><b>{r.relationship}</b><span>{r.source_type} → {r.target_type} · Confidence: {r.confidence ?? "Not assigned"}</span><p>{r.rationale ?? "No relationship rationale supplied."}</p></article>)
            : <p>No explicit Supports, Derived from or Contradicts relationships have been recorded for this candidate.</p>}
          <h3>Candidate assessments and screening provenance</h3>
          {candidateAssessments.length ? <div className="dossier-table-wrap"><table className="dossier-table"><thead><tr><th>Assessment stage</th><th>Decision</th><th>Rationale</th><th>Evidence provenance</th></tr></thead><tbody>{candidateAssessments.map((a: Row) => <tr key={a.id}><td>{a.assessment_stage ?? "Not specified"}</td><td>{a.decision ?? "Not recorded"}</td><td>{a.rationale ?? "No rationale supplied"}</td><td>{a.evidence_summary?.simulation_provenance ?? "Not recorded"}{a.evidence_summary?.result_id ? " · Result " + a.evidence_summary.result_id : ""}</td></tr>)}</tbody></table></div> : <p>No candidate assessment records are linked to this compound and its screening results.</p>}
          <h3>Epistemic limitations & stage-gate decision</h3><div className="dossier-governance"><p><b>Evidence boundary.</b> Simulated observations are model-derived and must remain distinguishable from measured wet-lab data. Docking scores are ranking outputs, not measured binding affinities. Predicted potency and fitted confidence intervals require source-data review and independent experimental confirmation.</p>
            <p><b>Latest programme stage-gate:</b> {latestGate ? [latestGate.gate_outcome ?? latestGate.status, latestGate.from_stage && latestGate.to_stage ? latestGate.from_stage + " → " + latestGate.to_stage : latestGate.to_stage].filter(Boolean).join(" · ") : "No stage-gate decision is recorded for this programme."}</p>
            {gateDecisionRecorded && <div className="dossier-ratification"><b>Ratification record · {gateOutcome}</b><span>Reviewer: {latestGate.reviewer_id ?? "Reviewer record unavailable"}</span><span>Decision date: {latestGate.decided_at ? new Date(latestGate.decided_at).toLocaleString() : "Date not recorded"}</span><p><b>Decision Rationale &amp; Next-Step Conditions</b></p><p>{latestGate.decision_rationale ?? "No rationale supplied."}</p>{latestGate.conditions && <p><b>Additional conditions:</b> {latestGate.conditions}</p>}<span>Governance mode: {latestGate.governance_mode==="solo_owner_ratification"?"Solo-owner ratification":"Two-person review"}</span></div>}
            {!gateDecisionRecorded && <Link className="dossier-stage-submit" href={"/stage-gate?compoundId=" + encodeURIComponent(selected.id)}>Submit Dossier for Stage-Gate Decision <span aria-hidden="true">→</span></Link>}
          </div>
        </section>

        <section className="dossier-section dossier-full"><small>SECTION 6 · SUPPORTING LITERATURE & RAW OBSERVATION APPENDIX</small><h3>Supporting evidence appendix</h3>
          <details className="dossier-appendix-drawer dossier-bibliography-drawer" open={showBibliography} onToggle={e => setShowBibliography((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Show compiled bibliography ({bibliography.length} unique sources) ▾</summary>
            {bibliography.length ? <ol className="dossier-bibliography">{bibliography.map((b: Row, i: number) => <li key={i}><b>{b.title}</b>{b.authors ? " · " + b.authors : ""}{b.year ? " · " + b.year : ""} · {b.identifier}</li>)}</ol>
              : <p>No linked primary literature citations were found in target, protocol, compound or ChEMBL/PubChem simulation records.</p>}
          </details>
          <details className={"dossier-appendix-drawer dossier-observation-log" + (showObservations ? " expanded" : "")} open={showObservations} onToggle={e => setShowObservations((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Show raw observation appendix ({observations.length} rows) ▾</summary>
            <p className="dossier-appendix-note">{observations.length} persisted observations across {dossierExperiments.length} experiments · measured and simulated records labelled by provenance.</p>
            <div className="dossier-table-wrap dossier-observation-table"><table className="dossier-table"><thead><tr><th>Experiment</th><th>Well</th><th>Endpoint</th><th>Response</th><th>Concentration</th><th>Replicate</th><th>Provenance / seed</th></tr></thead>
              <tbody>{observations.map((o: Row) => <tr key={o.id}><td>{experimentFor(o.experiment_id)?.name ?? "Experiment record"}</td><td>{o.well_coordinate ?? o.well_id ?? o.sample_id ?? "Well not identified"}</td>
                <td>{o.endpoint ?? experimentFor(o.experiment_id)?.sample_manifest?.endpoint ?? "Endpoint defined by parent experiment"}</td><td>{sig(o.value_numeric)} {o.unit ?? ""}</td>
                <td>{o.concentration_numeric ?? "—"} {o.concentration_unit ?? ""}</td><td>{o.replicate_number ?? o.replicate_label ?? "—"}</td>
                <td>{o.provenance_type ?? "Measured provenance not classified"}{o.is_synthetic ? " · Simulated" : " · Measured"} · {seedFor(o)}</td></tr>)}</tbody></table></div>
          </details>
        </section>
      </>}
    </>}
  </main></WorkspaceShell>;
}
