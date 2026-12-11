"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { GitBranch, Plus, Trash2, RefreshCw, Link2, Search, CheckCircle2, AlertTriangle, ChevronDown } from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-modules";
import { DualTrackTabs } from "@/components/dual-track-tabs";
import { getActiveProgrammePreference } from "@/app/actions/workspace-preferences";
import {
  createEvidenceRelationship,
  createEvidenceRelationshipsBatch,
  deleteEvidenceRelationship,
  getEvidenceSynthesis,
  listEvidenceRelationships,
  type BatchRelationshipInput,
} from "@/app/actions/evidence-relationships";
import "./evidence-relationships.css";

type EntityType = "biological_target" | "compound" | "screening_workflow" | "experiment" | "dose_response_curve" | "literature_source" | "scientific_candidate";
type Relationship = "supports" | "contradicts" | "contextualizes" | "derived_from" | "validates";
type Confidence = "low" | "moderate" | "high";
type Row = Record<string, any>;
type Option = { id: string; label: string; programmeId: string; meta?: Row };
type Suggestion = BatchRelationshipInput & { id: string; title: string; detail: string; selected: boolean; tier: string };

const entityLabels: Record<EntityType, string> = {
  dose_response_curve: "Saved 4PL curve",
  screening_workflow: "Molecular docking run",
  experiment: "Experiment",
  literature_source: "Literature source",
  compound: "Compound",
  biological_target: "Biological target",
  scientific_candidate: "Scientific candidate",
};
const relationshipOptions: { value: Relationship; label: string; description: string }[] = [
  { value: "supports", label: "Supports", description: "Evidence supports activity, binding, or target engagement." },
  { value: "contradicts", label: "Contradicts", description: "Evidence refutes activity or indicates resistance / loss of potency." },
  { value: "contextualizes", label: "Contextualizes", description: "Provides a comparative baseline or structural reference." },
  { value: "derived_from", label: "Derived from", description: "A computational simulation or curve is derived from a prior evidence anchor." },
  { value: "validates", label: "Validates", description: "Wet-lab measurement confirms an earlier computational prediction." },
];

const asText = (value: unknown, fallback = "") => value == null || value === "" ? fallback : String(value);
const fourSig = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toPrecision(4).replace(/(?:\.0+|(?:(\.\d*?)0+))$/, "$1") : "not recorded";
};
const curvePotency = (curve: Row) => {
  const fit = curve.fit_parameters ?? {};
  return fit.IC50 ?? fit.EC50 ?? fit.Ki ?? fit.Kd ?? fit.potency ?? null;
};
const curveEndpoint = (curve: Row) => asText(curve.response_definition, "Potency endpoint");
const curveConfidence = (curve: Row, experiment?: Row): Confidence => {
  const provenance = asText(curve.provenance_type);
  const r2 = Number(curve.fit_parameters?.R2 ?? curve.fit_parameters?.rSquared);
  const diagnostics = curve.diagnostics ?? {};
  const qc = experiment?.quality_control ?? {};
  const qcPassed = diagnostics.qc_passed === true || diagnostics.passedQC === true || diagnostics.qualityControl?.passed === true || diagnostics.quality_control?.passed === true || qc.passed === true || qc.status === "passed";
  if (provenance === "measured_wet_lab" && r2 >= 0.9 && qcPassed && curve.is_provisional !== true && curve.fit_parameters?.converged !== false) return "high";
  if (provenance === "simulated_tier1_literature") return "moderate";
  return "low";
};
const curveTier = (curve: Row) => {
  const value = asText(curve.provenance_type, "unclassified");
  if (value === "measured_wet_lab") return "Measured wet-lab";
  if (value === "simulated_tier1_literature") return "Tier 1 literature-anchored simulation";
  return value.replaceAll("_", " ");
};

export default function EvidenceRelationships() {
  const [programmeId, setProgrammeId] = useState("");
  const [programmeName, setProgrammeName] = useState("Active programme");
  const [data, setData] = useState<Row | null>(null);
  const [links, setLinks] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [sourceType, setSourceType] = useState<EntityType>("dose_response_curve");
  const [sourceId, setSourceId] = useState("");
  const [targetType, setTargetType] = useState<EntityType>("compound");
  const [targetId, setTargetId] = useState("");
  const [relationship, setRelationship] = useState<Relationship>("supports");
  const [confidence, setConfidence] = useState<Confidence>("moderate");
  const [rationale, setRationale] = useState("");
  const [reference, setReference] = useState("");
  const [showProvenance, setShowProvenance] = useState(false);

  const refresh = useCallback(async (pid: string) => {
    if (!pid) return;
    setLoading(true);
    const [synthesis, relationships] = await Promise.all([getEvidenceSynthesis(pid), listEvidenceRelationships()]);
    if (!synthesis.ok) setError(synthesis.message ?? "Could not load programme evidence.");
    else {
      setData(synthesis);
      setProgrammeName(asText(synthesis.programme?.name, "Active programme"));
      setError("");
    }
    if (!relationships.ok) setError(relationships.message ?? "Could not load evidence relationships.");
    else setLinks(relationships.records as Row[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    getActiveProgrammePreference().then(preference => {
      if (!active) return;
      if (preference.ok && preference.programmeId) {
        setProgrammeId(preference.programmeId);
        void refresh(preference.programmeId);
      } else {
        setError("Select an active programme to synthesise its evidence.");
        setLoading(false);
      }
    }).catch(() => { if (active) { setError("Could not load the active programme."); setLoading(false); } });
    const sync = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      if (next) { setProgrammeId(next); setData(null); setSuggestions([]); void refresh(next); }
    };
    window.addEventListener("markos-active-programme-change", sync);
    return () => { active = false; window.removeEventListener("markos-active-programme-change", sync); };
  }, [refresh]);

  const records = useMemo(() => {
    if (!data) return {} as Record<EntityType, Option[]>;
    const map = (rows: Row[], label: (row: Row) => string): Option[] => rows.map(row => ({
      id: String(row.id), label: label(row), programmeId: String(row.programme_id ?? programmeId), meta: row,
    }));
    const target = map(data.targets ?? [], row => [asText(row.preferred_name, "Biological target"), asText(row.variant_construct), asText(row.structure_accession)].filter(Boolean).join(" · "));
    const compound = map(data.compounds ?? [], row => asText(row.preferred_name, "Compound"));
    const experiment = map(data.experiments ?? [], row => asText(row.name, "Experiment"));
    const curves = map(data.curves ?? [], row => {
      const experimentRow = (data.experiments ?? []).find((item: Row) => item.id === row.experiment_id);
      const compoundRow = (data.compounds ?? []).find((item: Row) => item.id === row.compound_id);
      const value = curvePotency(row);
      return [
        asText(experimentRow?.name, "Experiment"),
        asText(compoundRow?.preferred_name, "Compound"),
        curveEndpoint(row),
        value == null ? "IC50 / EC50 not recorded" : "IC50 = " + fourSig(value) + " " + asText(row.concentration_unit, "µM"),
        "(" + curveTier(row) + ")",
      ].join(" · ");
    });
    const docking = map(data.docking ?? [], row => {
      const targetRow = (data.targets ?? []).find((item: Row) => item.id === row.target_id);
      const compoundRow = (data.compounds ?? []).find((item: Row) => item.id === row.compound_id);
      return [asText(targetRow?.preferred_name, "Target"), asText(targetRow?.variant_construct), row.structure_accession ? "(" + row.structure_accession + ")" : "", asText(compoundRow?.preferred_name, "Compound"), "Affinity = " + asText(row.top_affinity_kcal, "not recorded") + " kcal/mol"].filter(Boolean).join(" ");
    });
    const candidates = map(data.candidates ?? [], row => asText(row.label, asText(row.candidate_key, "Scientific candidate")));
    const literature = map(data.literature ?? [], row => [asText(row.title, "Literature source"), asText(row.doi), row.pmid ? "PMID " + row.pmid : "", row.accession].filter(Boolean).join(" · "));
    return { biological_target: target, compound, screening_workflow: docking, experiment, dose_response_curve: curves, literature_source: literature, scientific_candidate: candidates };
  }, [data, programmeId]);

  const optionIndex = useMemo(() => {
    const index = new Map<string, Option>();
    Object.entries(records).forEach(([kind, rows]) => rows.forEach(row => index.set(kind + ":" + row.id, row)));
    return index;
  }, [records]);

  const activeLinks = useMemo(() => links.filter(link => link.programme_id === programmeId), [links, programmeId]);
  const existingKeys = useMemo(() => new Set(activeLinks.map(link => [link.source_type, link.source_id, link.target_type, link.target_id, link.relationship].join("|"))), [activeLinks]);

  const trackEnabled = useMemo(() => {
    const enabled = new Set((data?.tracks ?? []).filter((track: Row) => track.enabled).map((track: Row) => String(track.track_key)));
    return enabled;
  }, [data]);
  const trackIsEnabled = (keys: string[]) => keys.some(key => trackEnabled.has(key));

  useEffect(() => {
    if (!data || !programmeId) return;
    const next: Suggestion[] = [];
    const compound = (data.compounds ?? [])[0];
    const add = (input: Omit<Suggestion, "id" | "selected">, key: string) => {
      if (!existingKeys.has(key) && !next.some(item => item.id === key)) next.push({ ...input, id: key, selected: true });
    };
    (data.curves ?? []).forEach((curve: Row) => {
      const compoundId = curve.compound_id || (data.experiments ?? []).find((exp: Row) => exp.id === curve.experiment_id)?.compound_id || compound?.id;
      if (!compoundId || !optionIndex.has("compound:" + compoundId)) return;
      const exp = (data.experiments ?? []).find((item: Row) => item.id === curve.experiment_id);
      const key = ["dose_response_curve", curve.id, "compound", compoundId, "supports"].join("|");
      const val = curvePotency(curve);
      add({
        programmeId, sourceType: "dose_response_curve", sourceId: curve.id, targetType: "compound", targetId: compoundId,
        relationship: "supports", confidence: curveConfidence(curve, exp),
        rationale: "Persisted dose-response fit linked to its registered compound. Confidence is suggested from provenance and fit QC; scientific interpretation remains reviewable.",
        sourceReference: asText(curve.provenance_type),
        title: "Saved 4PL curve → supports → " + (compound?.preferred_name ?? "Compound"),
        detail: [asText(exp?.name), curveEndpoint(curve), val == null ? "Potency not recorded" : "IC50 / EC50 " + fourSig(val) + " " + asText(curve.concentration_unit, "µM")].join(" · "),
        tier: curveTier(curve),
      }, key);
    });
    (data.docking ?? []).forEach((job: Row) => {
      const compoundId = job.compound_id || compound?.id;
      if (!compoundId || !optionIndex.has("compound:" + compoundId)) return;
      const targetRow = (data.targets ?? []).find((item: Row) => item.id === job.target_id);
      const key = ["screening_workflow", job.id, "compound", compoundId, "supports"].join("|");
      add({
        programmeId, sourceType: "screening_workflow", sourceId: job.id, targetType: "compound", targetId: compoundId,
        relationship: "supports", confidence: "low",
        rationale: "Completed molecular docking output is a computational prioritisation signal, not measured binding evidence.",
        sourceReference: [asText(job.structure_accession), asText(job.engine_name), "seed " + asText(job.random_seed)].filter(Boolean).join(" · "),
        title: "Docking " + asText(job.structure_accession, "structure") + " → supports → " + asText(compound?.preferred_name, "Compound"),
        detail: [asText(targetRow?.preferred_name), asText(targetRow?.variant_construct), "Affinity " + asText(job.top_affinity_kcal, "not recorded") + " kcal/mol"].filter(Boolean).join(" · "),
        tier: "Low · Exploratory / In Silico",
      }, key);
    });
    // Surface external citations captured in simulation manifests as auditable
    // curve-to-experiment provenance edges. Deduplicate per unique source reference.
    (data.curves ?? []).forEach((curve: Row) => {
      if (!curve.experiment_id || !optionIndex.has("experiment:" + curve.experiment_id)) return;
      const observations = (data.observations ?? []).filter((row: Row) => row.experiment_id === curve.experiment_id);
      const citationMap = new Map<string, Row>();
      observations.forEach((row: Row) => {
        const manifest = row.simulation_manifest ?? row.provenance_metadata?.simulationManifest ?? {};
        const evidence = Array.isArray(manifest.evidence) ? manifest.evidence : [];
        evidence.forEach((item: Row) => {
          const identity = [item.source, item.citation, item.sourceId, item.sourceUrl].map(value => asText(value).toLowerCase()).join("|");
          if (identity.replaceAll("|", "")) citationMap.set(identity, item);
        });
      });
      citationMap.forEach((citation, identity) => {
        const key = ["dose_response_curve", curve.id, "experiment", curve.experiment_id, "derived_from"].join("|") + "|" + identity;
        add({
          programmeId, sourceType: "dose_response_curve", sourceId: curve.id, targetType: "experiment", targetId: curve.experiment_id,
          relationship: "derived_from", confidence: "moderate",
          rationale: "The persisted simulation manifest records this external literature or bioactivity citation as an input anchor for the simulated curve.",
          sourceReference: [asText(citation.source), asText(citation.citation), citation.sourceId ? "PubMed " + citation.sourceId : "", asText(citation.sourceUrl)].filter(Boolean).join(" · "),
          title: "Simulation citation → derived from → " + asText((data.experiments ?? []).find((exp: Row) => exp.id === curve.experiment_id)?.name, "Experiment"),
          detail: [asText(citation.endpoint), asText(citation.value), asText(citation.unit), asText(citation.organism)].filter(Boolean).join(" · "),
          tier: "Moderate · Manifest-recorded literature anchor",
        }, key);
      });
    });
    (data.literature ?? []).filter((item: Row) => item.programme_id === programmeId).forEach((literature: Row) => {
      const compoundId = compound?.id;
      if (!compoundId || !optionIndex.has("compound:" + compoundId)) return;
      const key = ["literature_source", literature.id, "compound", compoundId, "contextualizes"].join("|");
      add({
        programmeId, sourceType: "literature_source", sourceId: literature.id, targetType: "compound", targetId: compoundId,
        relationship: "contextualizes", confidence: "moderate",
        rationale: "Programme literature registry entry provides context for the candidate compound; confirm relevance before treating it as compound-specific evidence.",
        sourceReference: literature.doi ? "DOI: " + literature.doi : literature.pmid ? "PMID " + literature.pmid : literature.accession ?? literature.url ?? undefined,
        title: "Literature source → contextualizes → " + asText(compound?.preferred_name, "Compound"),
        detail: [asText(literature.title), asText(literature.authors), asText(literature.publication_year), asText(literature.accession)].filter(Boolean).join(" · "),
        tier: "Moderate · Programme literature registry",
      }, key);
    });
    (data.literatureLinks ?? []).forEach((link: Row) => {
      const literature = (data.literature ?? []).find((item: Row) => item.id === link.literature_source_id);
      const entityType = link.entity_type === "target" ? "biological_target" : link.entity_type === "compound" ? "compound" : link.entity_type === "experiment" ? "experiment" : null;
      if (!literature || !entityType || !optionIndex.has(entityType + ":" + link.entity_id)) return;
      const targetEntity = entityType === "experiment" ? compound?.id : link.entity_id;
      const finalTargetType: EntityType = entityType === "experiment" ? "compound" : entityType;
      if (!targetEntity || !optionIndex.has(finalTargetType + ":" + targetEntity)) return;
      const key = ["literature_source", literature.id, finalTargetType, targetEntity, "contextualizes"].join("|");
      add({
        programmeId, sourceType: "literature_source", sourceId: literature.id, targetType: finalTargetType, targetId: targetEntity,
        relationship: "contextualizes", confidence: "moderate",
        rationale: "Primary literature is linked to this programme record; the citation provides source context and is not itself a new experimental measurement.",
        sourceReference: literature.doi ? "DOI: " + literature.doi : literature.pmid ? "PMID: " + literature.pmid : literature.accession ?? undefined,
        title: "Literature source → contextualizes → " + asText(literature.title, "programme evidence"),
        detail: [asText(literature.authors), asText(literature.publication_year), asText(literature.doi || literature.pmid || literature.accession)].filter(Boolean).join(" · "),
        tier: "Moderate · Primary literature",
      }, key);
    });
    setSuggestions(next);
  }, [data, programmeId, optionIndex, existingKeys]);

  useEffect(() => {
    if (targetType === "compound" && !targetId && (records.compound ?? []).length) setTargetId(records.compound[0].id);
  }, [records, targetType, targetId]);

  const sourceOptions = records[sourceType] ?? [];
  const targetOptions = records[targetType] ?? [];
  const selectedSuggestions = suggestions.filter(item => item.selected);
  const filteredLinks = activeLinks.filter(link => {
    const source = optionIndex.get(link.source_type + ":" + link.source_id);
    const target = optionIndex.get(link.target_type + ":" + link.target_id);
    const text = [source?.label, target?.label, link.relationship, link.rationale].join(" ").toLowerCase();
    return text.includes(query.toLowerCase());
  });

  const handleBatch = async () => {
    if (!selectedSuggestions.length) return;
    setBusy(true); setError(""); setNotice("");
    const result = await createEvidenceRelationshipsBatch(selectedSuggestions.map(({ id, title, detail, selected, tier, ...input }) => input));
    if (!result.ok) setError(result.message ?? "The evidence operation could not be completed.");
    else {
      setNotice("Linked " + result.inserted + " new relationships. " + (result.requested - result.inserted) + " were already present.");
      await refresh(programmeId);
    }
    setBusy(false);
  };

  const handleManualSubmit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const result = await createEvidenceRelationship({
      programmeId, sourceType: sourceType as any, sourceId, targetType: targetType as any, targetId,
      relationship: relationship as any, confidence: confidence as any, rationale, sourceReference: reference,
    });
    if (!result.ok) setError(result.message ?? "The evidence operation could not be completed.");
    else { setNotice("Evidence relationship saved and Candidate Dossier Section 5 refreshed."); setSourceId(""); setTargetId(""); setRationale(""); setReference(""); await refresh(programmeId); }
    setBusy(false);
  };

  const toggleSuggestion = (id: string) => setSuggestions(items => items.map(item => item.id === id ? { ...item, selected: !item.selected } : item));
  const allSelected = suggestions.length > 0 && suggestions.every(item => item.selected);
  const relationshipColor = (kind: string) => kind === "supports" ? "#36b37e" : kind === "contradicts" ? "#e06b6b" : kind === "contextualizes" ? "#58a6e7" : kind === "validates" ? "#b18ce3" : "#d6a85d";

  const nodeNames = useMemo(() => {
    const keys = new Set<string>();
    filteredLinks.forEach(link => { keys.add(link.source_type + ":" + link.source_id); keys.add(link.target_type + ":" + link.target_id); });
    return [...keys].map(key => ({ key, label: optionIndex.get(key)?.label ?? "Evidence record", kind: key.split(":")[0] }));
  }, [filteredLinks, optionIndex]);

  return (
    <WorkspaceShell active="Evidence relationships" dataMode="supabase">
      <main className="rel-page rel-unified">
        <DualTrackTabs programmeId={programmeId||undefined} active="therapeutics" therapeuticsHref="/evidence-relationships" vaccinesHref="/vaccines" />
        <section className="rel-hero">
          <small>SCIENTIFIC PROVENANCE · EVIDENCE SYNTHESIS · TRACEABLE CLAIMS</small>
          <h1>Unified Evidence Synthesis</h1>
          <p>Completed research workflows are assembled into a programme-scoped evidence graph. Suggested links are provenance-aware and reviewable; they do not turn computational predictions into experimental validation.</p>
          <div className="rel-programme-chip"><span>ACTIVE PROGRAMME</span><b>{programmeName}</b><button type="button" onClick={() => void refresh(programmeId)} disabled={loading}><RefreshCw size={13}/> Refresh</button></div>
        </section>

        {error && <div className="rel-alert rel-alert-error"><AlertTriangle size={16}/><span>{error}</span></div>}
        {notice && <div className="rel-alert rel-alert-success"><CheckCircle2 size={16}/><span>{notice}</span></div>}

        <section className="rel-synthesis-banner">
          <div className="rel-section-heading">
            <div><small>UNLINKED EVIDENCE DETECTOR</small><h2>Auto-synthesise programme evidence</h2><p>Completed docking runs, persisted 4PL fits and literature already linked to programme entities.</p></div>
            <span className="rel-count">{suggestions.length} suggestions</span>
          </div>
          {loading ? <div className="rel-loading">Scanning programme records…</div> : suggestions.length === 0 ? (
            <div className="rel-empty"><CheckCircle2 size={20}/><b>No unlinked evidence detected</b><p>All eligible completed workflows and linked literature already have a recorded relationship, or need a compound association before they can be suggested.</p></div>
          ) : (
            <>
              <div className="rel-suggestion-tools"><label><input type="checkbox" checked={allSelected} onChange={event => setSuggestions(items => items.map(item => ({ ...item, selected: event.target.checked })))}/> Select all</label><span>{selectedSuggestions.length} selected</span></div>
              <div className="rel-suggestions">
                {suggestions.map(item => <article key={item.id} className="rel-suggestion">
                  <label className="rel-suggestion-check"><input type="checkbox" checked={item.selected} onChange={() => toggleSuggestion(item.id)}/></label>
                  <div className="rel-suggestion-body"><b>{item.title}</b><p>{item.detail}</p><div><span className={"rel-claim rel-claim-" + item.relationship}>{item.relationship.replaceAll("_", " ")}</span><span className={"rel-confidence rel-confidence-" + item.confidence}>{item.confidence}</span><span>{item.tier}</span></div></div>
                </article>)}
              </div>
              <button className="rel-primary-action" type="button" onClick={() => void handleBatch()} disabled={busy || !selectedSuggestions.length}><Link2 size={15}/>{busy ? "Linking evidence…" : "Link Selected Evidence (1-Click)"}</button>
            </>
          )}
        </section>

        <section className="rel-form-wrap rel-manual">
          <div className="rel-section-heading"><div><small>MANUAL REVIEW · CURATED SCIENTIFIC CLAIM</small><h2>Register an evidence relationship</h2><p>Use this when the automatic detector cannot infer a defensible connection.</p></div></div>
          <form onSubmit={handleManualSubmit}>
            <div className="rel-manual-grid">
              <div className="rel-entity">
                <label>Evidence source<select value={sourceType} onChange={event => { setSourceType(event.target.value as EntityType); setSourceId(""); }}>
                  {Object.entries(entityLabels).filter(([kind]) => kind !== "scientific_candidate" || trackIsEnabled(["small_molecule_discovery","vaccine_immunoinformatics","diagnostic_research"])).map(([kind,label]) => <option key={kind} value={kind}>{label}</option>)}
                </select></label>
                <label>Source record<select required value={sourceId} onChange={event => setSourceId(event.target.value)}><option value="">Select evidence source…</option>{sourceOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              </div>
              <div className="rel-manual-arrow"><GitBranch size={18}/></div>
              <div className="rel-entity">
                <label>Target entity<select value={targetType} onChange={event => { setTargetType(event.target.value as EntityType); setTargetId(""); }}>
                  <option value="compound">Compound</option><option value="biological_target">Biological target</option><option value="experiment">Experiment</option><option value="scientific_candidate">Scientific candidate</option><option value="literature_source">Literature source</option>
                </select></label>
                <label>Target record<select required value={targetId} onChange={event => setTargetId(event.target.value)}><option value="">Select target entity…</option>{targetOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              </div>
            </div>
            <div className="rel-manual-grid rel-claim-grid">
              <label>Relationship type<select value={relationship} onChange={event => setRelationship(event.target.value as Relationship)}>{relationshipOptions.map(item => <option key={item.value} value={item.value}>{item.label} — {item.description}</option>)}</select></label>
              <label>Evidence confidence<select value={confidence} onChange={event => setConfidence(event.target.value as Confidence)}><option value="high">High</option><option value="moderate">Moderate</option><option value="low">Low (Exploratory / In Silico)</option></select></label>
            </div>
            <label className="rel-full-field">Scientific rationale<textarea value={rationale} onChange={event => setRationale(event.target.value)} rows={3} placeholder="Describe the recorded evidence relationship and its limitations."/></label>
            <label className="rel-full-field">Supporting reference / locator<input value={reference} onChange={event => setReference(event.target.value)} placeholder="DOI, ChEMBL / PubMed ID, PDB accession, run ID…"/></label>
            <button className="rel-primary-action" type="submit" disabled={busy || !sourceId || !targetId}><Plus size={15}/> Add relationship</button>
          </form>
        </section>

        <section className="rel-register rel-graph-panel">
          <div className="rel-section-heading"><div><small>PROGRAMME EVIDENCE GRAPH</small><h2>Visual Evidence Map</h2><p>Edges are colour-coded by the recorded scientific relationship. Select a node to filter the register.</p></div><span className="rel-count">{filteredLinks.length} links</span></div>
          {filteredLinks.length === 0 ? <div className="rel-empty"><GitBranch size={20}/><b>No relationships in this programme yet</b><p>Use the one-click detector or add a curated relationship above.</p></div> : (
            <div className="rel-graph-layout">
              <div className="rel-graph-nodes">
                {nodeNames.map(node => <button key={node.key} type="button" onClick={() => setQuery(optionIndex.get(node.key)?.label ?? "")} className="rel-graph-node"><span>{entityLabels[node.kind as EntityType] ?? node.kind}</span><b>{node.label}</b></button>)}
              </div>
              <div className="rel-graph-edges">
                {filteredLinks.map(link => {
                  const source = optionIndex.get(link.source_type + ":" + link.source_id);
                  const target = optionIndex.get(link.target_type + ":" + link.target_id);
                  return <article key={link.id} className="rel-graph-edge">
                    <div><b>{source?.label ?? "Evidence source"}</b><span>{entityLabels[link.source_type as EntityType] ?? link.source_type}</span></div>
                    <div className="rel-edge-claim" style={{ borderColor: relationshipColor(link.relationship), color: relationshipColor(link.relationship) }}>{String(link.relationship).replaceAll("_", " ")}</div>
                    <div><b>{target?.label ?? "Target entity"}</b><span>{entityLabels[link.target_type as EntityType] ?? link.target_type} · {asText(link.confidence, "unassessed")} confidence</span></div>
                    <button type="button" aria-label="Delete relationship" onClick={async () => { if (!window.confirm("Delete this evidence relationship?")) return; const result = await deleteEvidenceRelationship(String(link.id)); if (!result.ok) setError(result.message ?? "The evidence operation could not be completed."); else { setNotice("Relationship removed."); await refresh(programmeId); } }}><Trash2 size={13}/></button>
                  </article>;
                })}
              </div>
            </div>
          )}
          <div className="rel-legend"><span><i style={{ background: "#36b37e" }}/> Supports</span><span><i style={{ background: "#e06b6b" }}/> Contradicts</span><span><i style={{ background: "#58a6e7" }}/> Contextualizes</span><span><i style={{ background: "#d6a85d" }}/> Derived from</span><span><i style={{ background: "#b18ce3" }}/> Validates</span></div>
        </section>

        <section className="rel-register rel-register-panel">
          <div className="rel-section-heading"><div><small>VALIDATED REGISTER</small><h2>Relationship register</h2><p>Persisted links in the active programme. These same records are consumed by Candidate Evidence Dossier Section 5.</p></div>
            <label className="rel-search"><Search size={14}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter relationships…"/></label>
          </div>
          {filteredLinks.length === 0 ? <div className="rel-empty">No matching relationships.</div> : <div className="rel-register-table-wrap"><table className="rel-register-table"><thead><tr><th>Evidence source</th><th>Relationship</th><th>Target entity</th><th>Confidence</th><th>Rationale</th><th/></tr></thead><tbody>{filteredLinks.map(link => <tr key={link.id}><td><b>{optionIndex.get(link.source_type + ":" + link.source_id)?.label ?? link.source_type}</b><small>{entityLabels[link.source_type as EntityType] ?? link.source_type}</small></td><td><span className="rel-claim" style={{ color: relationshipColor(link.relationship) }}>{String(link.relationship).replaceAll("_", " ")}</span></td><td><b>{optionIndex.get(link.target_type + ":" + link.target_id)?.label ?? link.target_type}</b><small>{entityLabels[link.target_type as EntityType] ?? link.target_type}</small></td><td>{asText(link.confidence, "unassessed")}</td><td>{asText(link.rationale, "No rationale recorded")}</td><td><button type="button" onClick={async () => { const result = await deleteEvidenceRelationship(String(link.id)); if (!result.ok) setError(result.message ?? "The evidence operation could not be completed."); else await refresh(programmeId); }} aria-label="Delete relationship"><Trash2 size={13}/></button></td></tr>)}</tbody></table></div>}
        </section>

        <section className="rel-register rel-provenance-panel">
          <details open={showProvenance} onToggle={event => setShowProvenance(event.currentTarget.open)}>
            <summary><div><small>SIMULATION TRACEABILITY</small><b>Show well-level simulation provenance manifest ({(data?.observations ?? []).filter((row: Row) => String(row.provenance_type ?? "").startsWith("simulated_")).length} wells across {new Set((data?.observations ?? []).filter((row: Row) => String(row.provenance_type ?? "").startsWith("simulated_")).map((row: Row) => row.experiment_id)).size} runs) ▾</b><span>Persisted well records remain available for audit without dominating the evidence graph.</span></div><ChevronDown size={16}/></summary>
            <div className="rel-provenance-list">{(data?.observations ?? []).filter((row: Row) => String(row.provenance_type ?? "").startsWith("simulated_")).map((row: Row) => {
              const manifest = row.simulation_manifest ?? row.provenance_metadata?.simulationManifest ?? {};
              const experiment = (data?.experiments ?? []).find((item: Row) => item.id === row.experiment_id);
              return <article key={row.id}><b>{asText(experiment?.name, "Simulation experiment")} · {asText(row.well_coordinate ?? row.well_id ?? row.sample_id, "Well")}</b><span>{asText(row.endpoint)} · {asText(row.value_numeric)} {asText(row.unit)} · {asText(row.provenance_type)} · seed {asText(manifest.seed ?? manifest.randomSeed, "not recorded")}</span></article>;
            })}</div>
          </details>
        </section>
      </main>
    </WorkspaceShell>
  );
}
