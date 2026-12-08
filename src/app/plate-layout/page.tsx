"use client";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Save, Layers3, FileSpreadsheet } from "lucide-react";
import { listResearchRecords, updateResearchRecord } from "@/app/actions/research-records";
import { createAssayObservation } from "@/app/actions/assay-results";
import { WorkspaceShell } from "@/components/workspace-modules";

type Role = "test_sample" | "positive_control" | "negative_control" | "vehicle_control" | "blank";
type ReplicateType = "technical" | "biological";
type Well = { well: string; sampleId: string; label: string; role: Role; compoundId: string; concentration: string; unit: string; replicate: number };
type Defaults = { concentrationUnit: string; replicateType: ReplicateType; readout: string; readoutUnit: string; replicateCount: number };
type Experiment = { id: string; name: string; programmeId: string; manifest: unknown };
type Observation = { well: string; readout: string; value: number; unit: string; concentration?: number; concentrationUnit: string; replicate: number; replicateType: ReplicateType; sampleId: string; compoundId: string; role: Role };
type PlateTemplate = { id: string; name: string; defaults: Defaults; wells: Well[] };
const ROWS = "ABCDEFGH".split("");
const COLS = Array.from({ length: 12 }, (_, i) => i + 1);
const ROLES: Role[] = ["test_sample", "positive_control", "negative_control", "vehicle_control", "blank"];
const UNITS = ["µM", "nM", "mM", "mg/mL", "%"];
const EMPTY_DEFAULTS: Defaults = { concentrationUnit: "µM", replicateType: "technical", readout: "viability", readoutUnit: "%", replicateCount: 3 };
const roleLabel = (role: Role) => role.replaceAll("_", " ");
const emptyWell = (well: string, unit = "µM"): Well => ({ well, sampleId: "", label: "", role: "test_sample", compoundId: "", concentration: "", unit, replicate: 1 });
const roleColors: Record<Role, string> = { test_sample: "border-cyan-700 bg-cyan-950 text-cyan-100", positive_control: "border-emerald-700 bg-emerald-950 text-emerald-100", negative_control: "border-amber-700 bg-amber-950 text-amber-100", vehicle_control: "border-violet-700 bg-violet-950 text-violet-100", blank: "border-slate-600 bg-slate-800 text-slate-200" };
const TEMPLATE_KEY = "markos-bio-plate-templates-v2";
const BUILT_INS: PlateTemplate[] = [
  { id: "blank-96", name: "Blank 96-Well Plate", defaults: EMPTY_DEFAULTS, wells: [] },
  { id: "dose-response", name: "Standard Dose-Response + Controls Starter", defaults: EMPTY_DEFAULTS, wells: [
    ...Array.from({ length: 8 }, (_, i) => ({ ...emptyWell("A" + (i + 1)), sampleId: "Sample-" + String(Math.floor(i / 2) + 1).padStart(2, "0") + "-R" + String(i % 2 + 1), concentration: String([100, 30, 10, 3][Math.floor(i / 2)]), replicate: i % 2 + 1 })),
    ...[["B1", "positive_control"], ["B2", "positive_control"], ["B3", "negative_control"], ["B4", "negative_control"], ["B5", "vehicle_control"], ["B6", "vehicle_control"], ["B7", "blank"], ["B8", "blank"]].map(([well, role]) => ({ ...emptyWell(well), role: role as Role, sampleId: role.toUpperCase() + "-" + well, replicate: 1 })),
  ] },
];
function normalizeWells(list: Well[] = []) { return list.map(w => ({ ...emptyWell(w.well), ...w, label: w.label ?? "", sampleId: w.sampleId ?? "", compoundId: w.compoundId ?? "", concentration: w.concentration ?? "", unit: w.unit || "µM", replicate: Number.isInteger(w.replicate) && w.replicate > 0 ? w.replicate : 1 })); }
function plateIndex(id: string) { const m = /^([A-H])(1[0-2]|[1-9])$/i.exec(id.trim()); return m ? (m[1].toUpperCase().charCodeAt(0) - 65) * 12 + Number(m[2]) - 1 : -1; }
function parseWellRange(value: string) {
  const ids: string[] = [];
  for (const token of value.split(/[;,\s]+/).filter(Boolean)) {
    const parts = token.split(/[:-]/);
    if (parts.length === 1) { if (plateIndex(parts[0]) < 0) throw new Error("Invalid well: " + parts[0]); ids.push(parts[0].toUpperCase()); }
    else { if (parts.length !== 2) throw new Error("Use wells or ranges such as A1:A6, B1:B4."); const a = plateIndex(parts[0]), b = plateIndex(parts[1]); if (a < 0 || b < a) throw new Error("Invalid well range: " + token); for (let i = a; i <= b; i++) ids.push(ROWS[Math.floor(i / 12)] + String(i % 12 + 1)); }
  }
  return [...new Set(ids)];
}
function parseCsvLine(line: string) {
  const cells: string[] = []; let value = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i]; if (ch === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; } else if (ch === '"') quoted = !quoted; else if (ch === "," && !quoted) { cells.push(value.trim()); value = ""; } else value += ch; }
  cells.push(value.trim()); return cells;
}
function parseCsv(text: string) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(x => x.trim());
  if (lines.length < 2) throw new Error("Paste a header and at least one data row.");
  const headers = parseCsvLine(lines[0]).map(x => x.toLowerCase());
  return lines.slice(1).map((line, index) => { const cells = parseCsvLine(line); return { row: index + 2, get: (key: string) => { const i = headers.indexOf(key); return i < 0 ? "" : cells[i] ?? ""; } }; });
}
function downloadCsv(filename: string, rows: unknown[][]) {
  const quote = (value: unknown) => { const s = String(value ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const blob = new Blob([rows.map(row => row.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}
export default function PlateLayoutPage() {
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [compounds, setCompounds] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState("");
  const [wells, setWells] = useState<Record<string, Well>>({});
  const [defaults, setDefaults] = useState<Defaults>(EMPTY_DEFAULTS);
  const [templates, setTemplates] = useState<PlateTemplate[]>([]);
  const [templateId, setTemplateId] = useState("blank-96");
  const [templateName, setTemplateName] = useState("");
  const [rangeText, setRangeText] = useState("A1:A3");
  const [rangeRole, setRangeRole] = useState<Role>("test_sample");
  const [rangeLabel, setRangeLabel] = useState("Sample");
  const [rangeConcentration, setRangeConcentration] = useState("");
  const [rangeCompound, setRangeCompound] = useState("");
  const [rangeUnit, setRangeUnit] = useState("µM");
  const [rangePrefix, setRangePrefix] = useState("Sample");
  const [singleWell, setSingleWell] = useState("A1");
  const [singleRole, setSingleRole] = useState<Role>("test_sample");
  const [singleCompound, setSingleCompound] = useState("");
  const [singleLabel, setSingleLabel] = useState("");
  const [singleSampleId, setSingleSampleId] = useState("Sample-01-R1");
  const [singleConcentration, setSingleConcentration] = useState("");
  const [singleUnit, setSingleUnit] = useState("µM");
  const [singleReplicate, setSingleReplicate] = useState(1);
  const [active, setActive] = useState("A1");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [resultCsv, setResultCsv] = useState("well,value\nA1,92");
  const [preview, setPreview] = useState<Observation[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [hasSaved, setHasSaved] = useState(false);
  const [scrollToActive, setScrollToActive] = useState(false);

  useEffect(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(TEMPLATE_KEY) || "[]") as PlateTemplate[]; setTemplates(Array.isArray(saved) ? saved : []); } catch { setTemplates([]); }
    let live = true;
    Promise.all([listResearchRecords("experiments"), listResearchRecords("compounds")]).then(([e, c]) => {
      if (!live) return;
      if (e.ok) {
        const list = e.records.map((r: Record<string, unknown>) => ({ id: String(r.id), name: String(r.name), programmeId: String(r.programme_id ?? ""), manifest: r.sample_manifest }));
        setExperiments(list); const params = new URLSearchParams(window.location.search); const id = params.get("experimentId") || list[0]?.id || ""; setSelected(id);
        const manifest = list.find(x => x.id === id)?.manifest as { wells?: Well[]; defaults?: Defaults } | null;
        if (manifest?.wells) setWells(Object.fromEntries(normalizeWells(manifest.wells).map(w => [w.well, w])));
        if (manifest?.defaults) setDefaults({ ...EMPTY_DEFAULTS, ...manifest.defaults });
        setHasSaved(Boolean(manifest?.wells?.length));
      } else setError(e.message ?? "Could not load experiments.");
      if (c.ok) setCompounds(c.records.map((r: Record<string, unknown>) => ({ id: String(r.id), name: String(r.preferred_name) })));
    }).catch(() => { if (live) setError("Could not load experiment and compound records."); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const experiment = experiments.find(x => x.id === selected);
  const assignedRows = useMemo(() => Object.values(wells).filter(w => w.sampleId || w.label || w.role !== "test_sample" || w.compoundId || w.concentration).sort((a, b) => plateIndex(a.well) - plateIndex(b.well)), [wells]);
  const assigned = assignedRows.length;
  useEffect(() => { if (!scrollToActive) return; document.getElementById("plate-row-" + active)?.scrollIntoView({behavior:"smooth",block:"center"}); setScrollToActive(false); }, [active, scrollToActive]);
  const tableRows = useMemo(() => { const rows = [...assignedRows]; if (!rows.some(w => w.well === active)) rows.push(wells[active] ?? emptyWell(active, defaults.concentrationUnit)); return rows.sort((a,b) => plateIndex(a.well)-plateIndex(b.well)); }, [assignedRows, active, wells, defaults.concentrationUnit]);

  function loadExperiment(id: string) {
    setSelected(id); setPreview([]); setPreviewWarnings([]); setResultCsv("well,value\nA1,92"); setError(""); setNotice("");
    const manifest = experiments.find(x => x.id === id)?.manifest as { wells?: Well[]; defaults?: Defaults } | null;
    setWells(Object.fromEntries(normalizeWells(manifest?.wells ?? []).map(w => [w.well, w])));
    setDefaults({ ...EMPTY_DEFAULTS, ...(manifest?.defaults ?? {}) }); setHasSaved(Boolean(manifest?.wells?.length)); setActive("A1");
  }
  function patchWell(id: string, patch: Partial<Well>) { setWells(old => ({ ...old, [id]: { ...(old[id] ?? emptyWell(id, defaults.concentrationUnit)), ...patch } })); setHasSaved(false); }
  function saveTemplate() {
    if (!templateName.trim()) { setError("Enter a name for this template."); return; }
    const next = [...templates, { id: "custom-" + Date.now(), name: templateName.trim(), defaults, wells: assignedRows }];
    setTemplates(next); window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next)); setTemplateName(""); setNotice("Template saved in this browser. It stores planned assignments and defaults, not measured results."); setError("");
  }
  function loadTemplate() {
    const item = [...BUILT_INS, ...templates].find(t => t.id === templateId); if (!item) return;
    setWells(Object.fromEntries(item.wells.map(w => [w.well, { ...w }]))); setDefaults({ ...EMPTY_DEFAULTS, ...item.defaults });
    setPreview([]); setPreviewWarnings([]); setHasSaved(false); setNotice("Loaded " + item.name + ". Confirm and save to attach it to the selected experiment."); setError("");
  }
  async function saveLayout() {
    if (!experiment) { setError("Select an experiment first."); return; }
    const invalid = assignedRows.find(w => !Number.isInteger(w.replicate) || w.replicate < 1);
    if (invalid) { setError("Replicate number must be a positive whole number for " + invalid.well + "."); return; }
    setBusy(true); setError(""); setNotice("");
    const manifest = { plateFormat: 96, layoutVersion: 2, defaults, wells: assignedRows, updatedAt: new Date().toISOString() };
    try {
      const result = await updateResearchRecord("experiments", experiment.id, { sampleManifest: manifest });
      if (!result.ok) setError(result.message ?? "Plate layout could not be saved.");
      else { setExperiments(old => old.map(x => x.id === experiment.id ? { ...x, manifest } : x)); setHasSaved(true); setNotice("Saved and persisted to " + experiment.name + ". Planned layout remains separate from measured observations."); }
    } catch { setError("The layout could not be saved. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  function applyRange() {
    try {
      const ids = parseWellRange(rangeText); if (!ids.length) throw new Error("Enter at least one well or range.");
      const next = { ...wells };
      ids.forEach((id, i) => { next[id] = { ...(next[id] ?? emptyWell(id, defaults.concentrationUnit)), well: id,
        sampleId: rangeRole === "test_sample" ? rangePrefix.trim() + "-" + String(Math.floor(i / Math.max(1, defaults.replicateCount)) + 1).padStart(2, "0") + "-R" + String((i % Math.max(1, defaults.replicateCount)) + 1) : rangeRole.toUpperCase() + "-" + id,
        label: rangeLabel, role: rangeRole, concentration: rangeConcentration, unit: rangeUnit, compoundId: rangeCompound, replicate: rangeRole === "test_sample" ? (i % Math.max(1, defaults.replicateCount)) + 1 : 1 }; });
      setWells(next); setHasSaved(false); setNotice("Assigned " + ids.length + " wells. Existing assignments at those positions were replaced."); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not apply range."); }
  }
  function importLayoutFile(file?: File) {
    if (!file) return;
    void file.text().then(text => {
      const lines = parseCsv(text); const next = { ...wells }; const seen = new Set<string>();
      for (const line of lines) {
        const id = line.get("well").toUpperCase(); if (plateIndex(id) < 0) throw new Error("Invalid well on CSV row " + line.row + ": " + id);
        if (seen.has(id)) throw new Error("Duplicate well on CSV row " + line.row + ": " + id); seen.add(id);
        const role = (line.get("role") || "test_sample") as Role; if (!ROLES.includes(role)) throw new Error("Unknown role on CSV row " + line.row + ": " + role);
        const replicate = Number(line.get("replicate") || 1); if (!Number.isInteger(replicate) || replicate < 1) throw new Error("Invalid replicate on CSV row " + line.row);
        next[id] = { well: id, sampleId: line.get("sample_id"), label: line.get("label"), role, compoundId: line.get("compound_id"), concentration: line.get("concentration"), unit: line.get("concentration_unit") || line.get("unit") || defaults.concentrationUnit, replicate };
      }
      setWells(next); setHasSaved(false); setNotice("Imported " + lines.length + " assignments. Review the map, then confirm and save."); setError("");
    }).catch(e => setError(e instanceof Error ? e.message : "Could not import layout CSV."));
  }
  function downloadLayout() { downloadCsv("markos-bio-plate-layout.csv", [["well", "sample_id", "role", "label", "compound_id", "concentration", "concentration_unit", "replicate"], ...assignedRows.map(w => [w.well, w.sampleId, w.role, w.label, w.compoundId, w.concentration, w.unit, w.replicate])]); }
  function previewResults() {
    try {
      if (!experiment) throw new Error("Select an experiment before importing results.");
      if (!hasSaved) throw new Error("Save the current plate layout before importing results.");
      const lines = parseCsv(resultCsv); const output: Observation[] = []; const warnings: string[] = []; const seen = new Set<string>();
      for (const line of lines) {
        const wellId = line.get("well").toUpperCase(); if (plateIndex(wellId) < 0) throw new Error("Invalid well on CSV row " + line.row + ": " + wellId);
        const planned = wells[wellId]; if (!planned) throw new Error("Well " + wellId + " has no saved assignment (CSV row " + line.row + ").");
        const readout = line.get("readout") || defaults.readout; const unit = line.get("unit") || defaults.readoutUnit; const valueText = line.get("value"); const value = Number(valueText);
        if (!readout || valueText === "" || !Number.isFinite(value) || !unit) throw new Error("Missing or invalid readout, numeric value or unit on CSV row " + line.row + ".");
        const concentrationText = line.get("concentration") || planned.concentration; const concentration = concentrationText === "" ? undefined : Number(concentrationText);
        if (concentration !== undefined && (!Number.isFinite(concentration) || concentration < 0)) throw new Error("Invalid concentration on CSV row " + line.row + ".");
        const replicate = line.get("replicate") ? Number(line.get("replicate")) : planned.replicate;
        if (!Number.isInteger(replicate) || replicate < 1) throw new Error("Invalid replicate on CSV row " + line.row + ".");
        const replicateType = (line.get("replicate_type") || defaults.replicateType) as ReplicateType;
        if (!["technical", "biological"].includes(replicateType)) throw new Error("Invalid replicate type on CSV row " + line.row + ".");
        const key = [wellId, readout.toLowerCase(), replicate].join("|"); if (seen.has(key)) throw new Error("Duplicate measurement for " + wellId + " / " + readout + " / replicate " + replicate + "."); seen.add(key);
        output.push({ well: wellId, readout, value, unit, concentration, concentrationUnit: line.get("concentration_unit") || planned.unit || defaults.concentrationUnit, replicate, replicateType, sampleId: planned.sampleId || wellId, compoundId: planned.compoundId, role: planned.role });
        if (!line.get("readout") || !line.get("unit")) warnings.push("CSV row " + line.row + " uses saved experiment defaults for readout or readout unit.");
      }
      setPreview(output); setPreviewWarnings([...new Set(warnings)]); setError(""); setNotice("Preview ready: " + output.length + " harmonized measurements. Review before saving.");
    } catch (e) { setPreview([]); setPreviewWarnings([]); setError(e instanceof Error ? e.message : "Could not validate measured results."); }
  }
  async function saveResults() {
    if (!experiment || !preview.length) return;
    setBusy(true); setError(""); setNotice(""); let saved = 0;
    try {
      for (const row of preview) {
        const result = await createAssayObservation({ experimentId: experiment.id, programmeId: experiment.programmeId || undefined, compoundId: row.compoundId || undefined,
          sampleId: row.sampleId, readout: row.readout, value: row.value, unit: row.unit, concentration: row.concentration, concentrationUnit: row.concentrationUnit,
          replicate: row.replicate, replicateType: row.replicateType, controlRole: row.role, conditions: "Imported from 96-well plate " + row.well + "; plate layout version 2" });
        if (!result.ok) throw new Error("Saved " + saved + " of " + preview.length + " observations. " + result.message); saved++;
      }
      setNotice("Saved " + saved + " measured observations to Assay Results."); setPreview([]); setResultCsv("well,value\n");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save observations."); }
    finally { setBusy(false); }
  }
  function exportHarmonized() {
    downloadCsv("markos-bio-harmonized-results.csv", [["well", "sample_id", "role", "compound_id", "readout", "value", "unit", "concentration", "concentration_unit", "replicate", "replicate_type"],
      ...preview.map(r => [r.well, r.sampleId, r.role, r.compoundId, r.readout, r.value, r.unit, r.concentration ?? "", r.concentrationUnit, r.replicate, r.replicateType])]);
  }

  return <WorkspaceShell active="Plate layout designer" dataMode="supabase"><div className="mx-auto max-w-7xl space-y-5 p-4 text-slate-100 md:p-7">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-xs uppercase tracking-widest text-cyan-300">Experimental science · plate workspace</div><h1 className="mt-2 text-2xl font-semibold">96-well plate workspace</h1><p className="mt-1 text-sm text-slate-400">Design planned assignments, persist layouts and harmonize measurements for downstream analysis.</p></div><Link className="text-sm text-cyan-300" href="/experiments"><ArrowLeft className="mr-1 inline" size={15}/>Experiments</Link></header>
    <section className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="grid gap-1 text-xs text-slate-400">Experiment<select value={selected} onChange={e => loadExperiment(e.target.value)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"><option value="">Select experiment</option>{experiments.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="grid gap-1 text-xs text-slate-400">Load a layout template<select value={templateId} onChange={e => setTemplateId(e.target.value)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{[...BUILT_INS, ...templates].map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <div className="flex items-end gap-2"><button onClick={loadTemplate} disabled={!selected} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"><Layers3 className="mr-1 inline" size={14}/>Load template</button><button onClick={() => void saveLayout()} disabled={!experiment || busy || loading} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-40"><Save className="mr-1 inline" size={14}/>{busy ? "Saving…" : "Confirm & save layout"}</button></div>
      <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3"><div className="flex items-center gap-3 text-xs">{hasSaved ? <span className="text-emerald-300">● Saved & persisted</span> : <span className="text-amber-300">● Unsaved layout changes</span>}<span className="text-slate-500">{assigned}/96 wells assigned</span></div><div className="flex flex-wrap gap-2"><input value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="Name this template" className="w-40 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"/><button onClick={saveTemplate} className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Save as template</button><button onClick={downloadLayout} disabled={!assigned} className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"><Download className="mr-1 inline" size={13}/>Export layout CSV</button></div></div>
    </section>
    {notice && <p role="status" className="rounded-lg border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-200">{notice}</p>}{error && <p role="alert" className="rounded-lg border border-rose-900 bg-rose-950/20 p-3 text-sm text-rose-200">{error}</p>}{loading && <p className="text-sm text-slate-400">Loading experiments and compounds…</p>}
    <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><h2 className="mb-3 text-sm font-semibold">Experiment-wide defaults</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <label className="grid gap-1 text-xs text-slate-400">Concentration unit<select value={defaults.concentrationUnit} onChange={e => setDefaults(d => ({ ...d, concentrationUnit: e.target.value }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white">{UNITS.map(u => <option key={u}>{u}</option>)}</select></label>
      <label className="grid gap-1 text-xs text-slate-400">Replicate type<select value={defaults.replicateType} onChange={e => setDefaults(d => ({ ...d, replicateType: e.target.value as ReplicateType }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"><option value="technical">Technical</option><option value="biological">Biological</option></select></label>
      <label className="grid gap-1 text-xs text-slate-400">Default readout<input value={defaults.readout} onChange={e => setDefaults(d => ({ ...d, readout: e.target.value }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"/></label>
      <label className="grid gap-1 text-xs text-slate-400">Readout unit<input value={defaults.readoutUnit} onChange={e => setDefaults(d => ({ ...d, readoutUnit: e.target.value }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"/></label>
      <label className="grid gap-1 text-xs text-slate-400">Default replicate count<input type="number" min="1" max="96" value={defaults.replicateCount} onChange={e => setDefaults(d => ({ ...d, replicateCount: Math.max(1, Number(e.target.value)) }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"/></label>
    </div></section>
    <section className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">Step 1 · Individual assignment</p><h2 className="mt-1 text-lg font-semibold">Add one well</h2><p className="mt-1 text-xs text-slate-400">Use this when you want to set up a single sample or enter a concentration for one well.</p></div>
        <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-400">Single-well entry</span>
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Well<select value={singleWell} onChange={e=>setSingleWell(e.target.value)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{ROWS.flatMap(row=>COLS.map(col=>row+col)).map(id=><option key={id} value={id}>{id}{wells[id] && (wells[id].sampleId || wells[id].label) ? " · assigned" : ""}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Role<select value={singleRole} onChange={e=>setSingleRole(e.target.value as Role)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{ROLES.map(role=><option key={role} value={role}>{roleLabel(role)}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Compound<select value={singleCompound} onChange={e=>setSingleCompound(e.target.value)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"><option value="">Not assigned</option>{compounds.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Label / description<input value={singleLabel} onChange={e=>setSingleLabel(e.target.value)} placeholder="e.g. Test compound" className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Sample ID<input value={singleSampleId} onChange={e=>setSingleSampleId(e.target.value)} placeholder="Sample-01-R1" className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Concentration<input type="number" min="0" step="any" value={singleConcentration} onChange={e=>setSingleConcentration(e.target.value)} placeholder="Optional" className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Unit<select value={singleUnit} onChange={e=>setSingleUnit(e.target.value)} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{UNITS.map(unit=><option key={unit}>{unit}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Replicate number<input type="number" min="1" value={singleReplicate} onChange={e=>setSingleReplicate(Math.max(1,Number(e.target.value)))} className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
        <p className="text-xs text-slate-500">You can adjust every saved assignment directly in the table below.</p>
        <button type="button" onClick={()=>{const id=singleWell;patchWell(id,{well:id,role:singleRole,compoundId:singleCompound,label:singleLabel,sampleId:singleSampleId,concentration:singleConcentration,unit:singleUnit,replicate:singleReplicate});setActive(id);setNotice("Well "+id+" added to the plate. You can continue editing it in the table.");setError("");}} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-600">Add well to plate</button>
      </div>
    </section>

    <section className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 md:p-5">
      <div className="mb-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">Step 2 · Review and edit</p><h2 className="mt-1 text-lg font-semibold">Assigned wells</h2><p className="mt-1 text-xs text-slate-400">All assigned wells appear here. Edit role, compound, concentration, unit, sample ID and replicate in place.</p></div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-800">
          <div className="overflow-x-auto"><table className="w-full min-w-[940px] border-collapse text-left text-xs"><thead className="bg-slate-900/80"><tr className="border-b border-slate-800 text-slate-400">{["Well","Role","Compound","Label","Concentration","Sample ID","Rep."].map(x=><th key={x} className="p-2.5">{x}</th>)}</tr></thead><tbody>{assignedRows.length?assignedRows.map(w=><tr id={"plate-row-"+w.well} key={w.well} onClick={()=>setActive(w.well)} className={"cursor-pointer border-b border-slate-900 transition hover:bg-slate-900 "+(active===w.well?"bg-slate-900/90":"")}>
            <td className="p-2.5 font-semibold text-emerald-200">{w.well}</td>
            <td className="p-2"><select aria-label={"Role for "+w.well} value={w.role} onChange={e=>patchWell(w.well,{role:e.target.value as Role})} onClick={e=>e.stopPropagation()} className="max-w-36 rounded-md border border-slate-700 bg-slate-900 p-2 text-white">{ROLES.map(role=><option key={role} value={role}>{roleLabel(role)}</option>)}</select></td>
            <td className="p-2"><select aria-label={"Compound for "+w.well} value={w.compoundId} onChange={e=>patchWell(w.well,{compoundId:e.target.value})} onClick={e=>e.stopPropagation()} className="max-w-40 rounded-md border border-slate-700 bg-slate-900 p-2 text-white"><option value="">Not assigned</option>{compounds.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
            <td className="p-2"><input aria-label={"Label for "+w.well} value={w.label} onChange={e=>patchWell(w.well,{label:e.target.value})} onClick={e=>e.stopPropagation()} className="w-32 rounded-md border border-slate-700 bg-slate-900 p-2 text-white"/></td>
            <td className="p-2"><div className="flex items-center gap-1.5 whitespace-nowrap"><input aria-label={"Concentration for "+w.well} type="number" min="0" step="any" value={w.concentration} onChange={e=>patchWell(w.well,{concentration:e.target.value})} onClick={e=>e.stopPropagation()} className="w-20 shrink-0 rounded-md border border-slate-700 bg-slate-900 p-2 text-white"/><select aria-label={"Concentration unit for "+w.well} value={w.unit} onChange={e=>patchWell(w.well,{unit:e.target.value})} onClick={e=>e.stopPropagation()} className="w-[76px] shrink-0 rounded-md border border-slate-700 bg-slate-900 p-2 text-white">{UNITS.map(unit=><option key={unit}>{unit}</option>)}</select></div></td>
            <td className="p-2"><input aria-label={"Sample ID for "+w.well} value={w.sampleId} onChange={e=>patchWell(w.well,{sampleId:e.target.value})} onClick={e=>e.stopPropagation()} className="w-36 rounded-md border border-slate-700 bg-slate-900 p-2 text-white"/></td>
            <td className="p-2"><input aria-label={"Replicate for "+w.well} type="number" min="1" value={w.replicate} onChange={e=>patchWell(w.well,{replicate:Number(e.target.value)})} onClick={e=>e.stopPropagation()} className="w-14 rounded-md border border-slate-700 bg-slate-900 p-2 text-white"/></td>
          </tr>):<tr><td colSpan={7} className="p-8 text-center"><p className="text-sm font-medium text-slate-300">No wells assigned yet</p><p className="mt-1 text-xs text-slate-500">Add one well above or use batch assignment below.</p></td></tr>}</tbody></table></div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/50 px-3 py-2"><span className="text-xs text-slate-500">{assignedRows.length} assigned wells</span><div className="flex flex-wrap gap-2"><button onClick={downloadLayout} disabled={!assigned} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"><Download className="mr-1 inline" size={13}/>Export CSV</button><label className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Import CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={e=>{importLayoutFile(e.target.files?.[0]);e.currentTarget.value="";}}/></label></div></div>
        </div>
        <aside className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
          <div className="mb-3 flex items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">96-well map</h3><p className="text-[11px] text-slate-500">Select a well to jump to its row.</p></div><span className="text-xs text-slate-400">{assigned}/96</span></div>
          <div className="overflow-x-auto pb-1"><div className="grid min-w-[590px] gap-1" style={{gridTemplateColumns:"28px repeat(12, minmax(40px, 1fr))"}}><span/>{COLS.map(c=><span key={"col"+c} className="text-center text-[10px] text-slate-500">{c}</span>)}{ROWS.map(row=><React.Fragment key={row}><span className="flex items-center text-[10px] text-slate-400">{row}</span>{COLS.map(col=>{const id=row+col,w=wells[id];return <button key={id} type="button" title={w?.sampleId||id} onClick={()=>{setActive(id);setScrollToActive(true);}} className={"aspect-square min-w-0 rounded border text-[9px] "+(w?roleColors[w.role]:"border-slate-800 bg-slate-950 text-slate-500")+(active===id?" ring-2 ring-white ring-offset-1 ring-offset-slate-950":"")}>{w?.sampleId?w.sampleId.slice(0,3):id}</button>;})}</React.Fragment>)}</div></div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-2 text-[10px] text-slate-400">{ROLES.map(role=><span key={role}><i className={"mr-1 inline-block h-2 w-2 rounded-sm border "+roleColors[role]}/>{roleLabel(role)}</span>)}</div>
        </aside>
      </div>
    </section>

    <section className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 md:p-5">
      <div className="mb-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">Step 3 · Batch assignment</p><h2 className="mt-1 text-lg font-semibold">Assign a range of wells</h2><p className="mt-1 text-xs text-slate-400">Use this when several wells share the same role, compound, label and concentration. Example: A1:A3 or A1:A3, B1:B3.</p></div>
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Wells / ranges<input value={rangeText} onChange={e=>setRangeText(e.target.value.toUpperCase())} placeholder="A1:A3, B1, C2:C4" className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Role<select value={rangeRole} onChange={e=>setRangeRole(e.target.value as Role)} className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{ROLES.map(role=><option key={role} value={role}>{roleLabel(role)}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Compound<select value={rangeCompound} onChange={e=>setRangeCompound(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"><option value="">Not assigned</option>{compounds.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Label / description<input value={rangeLabel} onChange={e=>setRangeLabel(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Sample ID prefix<input value={rangePrefix} onChange={e=>setRangePrefix(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/></label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-400">Concentration<div className="flex gap-1.5"><input type="number" min="0" step="any" value={rangeConcentration} onChange={e=>setRangeConcentration(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"/><select value={rangeUnit} onChange={e=>setRangeUnit(e.target.value)} className="w-24 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{UNITS.map(unit=><option key={unit}>{unit}</option>)}</select></div></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3"><p className="text-xs text-slate-500">Only the wells in the range are changed. Existing assignments in those positions are replaced.</p><button type="button" onClick={applyRange} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600">Apply batch assignment</button></div>
    </section>

    <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><div className="flex items-center gap-2"><FileSpreadsheet size={17} className="text-emerald-300"/><h2 className="text-sm font-semibold">Measured results · import and harmonize</h2></div>
      <p className="mt-1 text-xs text-slate-400">Minimal CSV: well,value. Full CSV: well,readout,value,unit,concentration,concentration_unit,replicate,replicate_type. Saved layout metadata and experiment defaults fill omitted fields. Multiple readouts per well are supported.</p>
      <textarea value={resultCsv} onChange={e => { setResultCsv(e.target.value); setPreview([]); }} rows={6} className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-white" aria-label="Measured results CSV"/>
      <div className="mt-2 flex flex-wrap items-center gap-2"><button onClick={previewResults} disabled={!experiment || busy} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-40">Validate & Preview</button><button onClick={() => { setResultCsv("well,value\n"); setPreview([]); setPreviewWarnings([]); }} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Clear</button><span className="text-xs text-slate-500">Duplicate well + readout + replicate rows are rejected.</span></div>
      {previewWarnings.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs text-amber-200">{previewWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      {preview.length > 0 && <div className="mt-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Harmonized preview · {preview.length} rows</h3><div className="flex gap-2"><button onClick={exportHarmonized} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"><Download className="mr-1 inline" size={13}/>Export harmonized CSV</button><button onClick={() => void saveResults()} disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-40">{busy ? "Saving…" : "Confirm & save results"}</button></div></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="text-slate-400"><tr>{["Well", "Sample", "Role", "Readout", "Value", "Concentration", "Replicate"].map(x => <th key={x} className="border-b border-slate-800 p-2">{x}</th>)}</tr></thead><tbody>{preview.map((r, i) => <tr key={r.well + "-" + r.readout + "-" + r.replicate + "-" + i} className="border-b border-slate-900"><td className="p-2 text-cyan-200">{r.well}</td><td className="p-2">{r.sampleId}</td><td className="p-2">{roleLabel(r.role)}</td><td className="p-2">{r.readout}</td><td className="p-2">{r.value} {r.unit}</td><td className="p-2">{r.concentration ?? "—"} {r.concentrationUnit}</td><td className="p-2">{r.replicate} · {r.replicateType}</td></tr>)}</tbody></table></div></div>}
    </section>
    
  </div></WorkspaceShell>;
}
