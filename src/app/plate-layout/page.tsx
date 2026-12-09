"use client";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Save, Layers3, FileSpreadsheet } from "lucide-react";
import { listResearchRecords, updateResearchRecord } from "@/app/actions/research-records";
import { createAssayObservationsBatch } from "@/app/actions/assay-results";
import { WorkspaceShell } from "@/components/workspace-modules";

type Role = "test_sample" | "positive_control" | "negative_control" | "vehicle_control" | "blank";
type ReplicateType = "technical" | "biological";
type Well = { well: string; sampleId: string; label: string; role: Role; compoundId: string; concentration: string; unit: string; replicate: number };
type RangeRow = { id: string; wells: string; role: Role; compoundId: string; label: string; concentration: string; replicates: number };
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
function rangeFromStart(startText:string,count:number){const start=plateIndex(startText);if(start<0)throw new Error("Enter a valid starting well, such as A1.");if(!Number.isInteger(count)||count<1)throw new Error("Replicates must be a positive whole number.");const row=Math.floor(start/12),col=start%12;if(col+count>12)throw new Error("Replicate range must stay within the same plate row.");return startText.toUpperCase()+"-"+ROWS[row]+String(col+count);}
function rangeCount(value:string){return parseWellRange(value).length;}
function expandRangeRows(rows: RangeRow[], defaults: Defaults): Well[] {
 const out: Well[]=[]; rows.forEach((r,ri)=>parseWellRange(r.wells).forEach((well,i)=>out.push({well,sampleId:r.role==="test_sample"?(r.label.trim()||"Sample")+"-"+String(ri+1).padStart(2,"0")+"-R"+(i+1):r.role.toUpperCase()+"-"+well,label:r.label,role:r.role,compoundId:r.compoundId,concentration:r.concentration,unit:defaults.concentrationUnit,replicate:i+1}))); return out;
}
function compressWells(list: Well[]): RangeRow[] {
 const out:RangeRow[]=[];
 for(const w of normalizeWells(list).sort((a,b)=>plateIndex(a.well)-plateIndex(b.well))){
  const p=out[out.length-1];
  const pWells=p?(()=>{try{return parseWellRange(p.wells)}catch{return []}})():[];
  const last=pWells[pWells.length-1];
  const consecutive=!!p&&!!last&&Math.floor(plateIndex(last)/12)===Math.floor(plateIndex(w.well)/12)&&plateIndex(w.well)===plateIndex(last)+1;
  if(p&&p.role===w.role&&p.compoundId===w.compoundId&&p.label===(w.label||w.sampleId.replace(/-R\d+$/,""))&&p.concentration===w.concentration&&consecutive){
   const first=pWells[0];p.wells=first===w.well?first:first+"-"+w.well;p.replicates=pWells.length+1;
  }else out.push({id:"range-"+w.well,wells:w.well,role:w.role,compoundId:w.compoundId,label:w.label||w.sampleId.replace(/-R\d+$/,""),concentration:w.concentration,replicates:1});
 }
 return out;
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
  const [rangeRows,setRangeRows]=useState<RangeRow[]>([]);
  const [defaults, setDefaults] = useState<Defaults>(EMPTY_DEFAULTS);
  const [templates, setTemplates] = useState<PlateTemplate[]>([]);
  const [templateId, setTemplateId] = useState("blank-96");
  const [templateName, setTemplateName] = useState("");
  const [active, setActive] = useState("A1");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [resultCsv, setResultCsv] = useState("well,value\nA1,92");
  const [preview, setPreview] = useState<Observation[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [hasSaved, setHasSaved] = useState(false);

  useEffect(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(TEMPLATE_KEY) || "[]") as PlateTemplate[]; setTemplates(Array.isArray(saved) ? saved : []); } catch { setTemplates([]); }
    let live = true;
    Promise.all([listResearchRecords("experiments"), listResearchRecords("compounds")]).then(([e, c]) => {
      if (!live) return;
      if (e.ok) {
        const list = e.records.map((r: Record<string, unknown>) => ({ id: String(r.id), name: String(r.name), programmeId: String(r.programme_id ?? ""), manifest: r.sample_manifest }));
        setExperiments(list); const params = new URLSearchParams(window.location.search); const id = params.get("experimentId") || list[0]?.id || ""; setSelected(id);
        const manifest = list.find(x => x.id === id)?.manifest as { wells?: Well[]; defaults?: Defaults } | null;
        if (manifest?.wells) { const nw=normalizeWells(manifest.wells); setWells(Object.fromEntries(nw.map(w=>[w.well,w]))); setRangeRows(Array.isArray((manifest as { rangeRows?: RangeRow[] }).rangeRows) ? (manifest as { rangeRows: RangeRow[] }).rangeRows : compressWells(nw)); }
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

  function loadExperiment(id: string) {
    setSelected(id); setPreview([]); setPreviewWarnings([]); setResultCsv("well,value\nA1,92"); setError(""); setNotice("");
    const manifest = experiments.find(x => x.id === id)?.manifest as { wells?: Well[]; defaults?: Defaults; rangeRows?: RangeRow[] } | null;
    const nw=normalizeWells(manifest?.wells ?? []); setWells(Object.fromEntries(nw.map(w=>[w.well,w]))); setRangeRows(Array.isArray(manifest?.rangeRows) ? manifest.rangeRows : compressWells(nw));
    setDefaults({ ...EMPTY_DEFAULTS, ...(manifest?.defaults ?? {}) }); setHasSaved(Boolean(manifest?.wells?.length)); setActive("A1");
  }
  function updateRangeRow(id:string,patch:Partial<RangeRow>){
 setRangeRows(old=>{const next=old.map(r=>{if(r.id!==id)return r;let updated={...r,...patch};
  if(Object.prototype.hasOwnProperty.call(patch,"wells")){try{updated.replicates=rangeCount(updated.wells);}catch{}}
  if(Object.prototype.hasOwnProperty.call(patch,"replicates")){try{const first=parseWellRange(updated.wells)[0];updated.wells=rangeFromStart(first,Number(patch.replicates));updated.replicates=Number(patch.replicates);}catch(e){setError(e instanceof Error?e.message:"Invalid replicate count.");}}
  return updated;});
  try{const ex=expandRangeRows(next,defaults);const seen=new Set<string>();for(const w of ex){if(seen.has(w.well))throw new Error("Overlapping ranges include "+w.well+".");seen.add(w.well);}setWells(Object.fromEntries(ex.map(w=>[w.well,w])));setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid well range.");}
  return next;
 });setHasSaved(false);
}
  function saveTemplate() {
    if (!templateName.trim()) { setError("Enter a name for this template."); return; }
    const next = [...templates, { id: "custom-" + Date.now(), name: templateName.trim(), defaults, wells: assignedRows }];
    setTemplates(next); window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next)); setTemplateName(""); setNotice("Template saved in this browser. It stores planned assignments and defaults, not measured results."); setError("");
  }
  function loadTemplate() {
    const item = [...BUILT_INS, ...templates].find(t => t.id === templateId); if (!item) return;
    const nw=normalizeWells(item.wells); setWells(Object.fromEntries(nw.map(w=>[w.well,{...w}]))); setRangeRows(compressWells(nw)); setDefaults({ ...EMPTY_DEFAULTS, ...item.defaults });
    setPreview([]); setPreviewWarnings([]); setHasSaved(false); setNotice("Loaded " + item.name + ". Confirm and save to attach it to the selected experiment."); setError("");
  }
  async function saveLayout() {
    if (!experiment) { setError("Select an experiment first."); return; }
    const invalid = assignedRows.find(w => !Number.isInteger(w.replicate) || w.replicate < 1);
    if (invalid) { setError("Replicate number must be a positive whole number for " + invalid.well + "."); return; }
    setBusy(true); setError(""); setNotice("");
    const manifest = { plateFormat: 96, layoutVersion: 4, defaults, rangeRows: rangeRows.map(row=>({...row})), wells: assignedRows.map(w=>({...w,unit:defaults.concentrationUnit})), updatedAt: new Date().toISOString() };
    try {
      const result = await updateResearchRecord("experiments", experiment.id, { sampleManifest: manifest });
      if (!result.ok) setError(result.message ?? "Plate layout could not be saved.");
      else { setExperiments(old => old.map(x => x.id === experiment.id ? { ...x, manifest } : x)); setHasSaved(true); setNotice("Saved and persisted to " + experiment.name + ". Planned layout remains separate from measured observations."); }
    } catch { setError("The layout could not be saved. Check your connection and try again."); }
    finally { setBusy(false); }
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
      setWells(next); setRangeRows(compressWells(Object.values(next))); setHasSaved(false); setNotice("Imported assignments grouped into editable ranges."); setError("");
    }).catch(e => setError(e instanceof Error ? e.message : "Could not import layout CSV."));
  }
  function downloadLayout() { downloadCsv("markos-bio-plate-layout.csv", [["well", "sample_id", "role", "label", "compound_id", "compound_name", "concentration", "concentration_unit", "replicate"], ...assignedRows.map(w => [w.well, w.sampleId, w.role, w.label, w.compoundId, compounds.find(c=>c.id===w.compoundId)?.name || w.label, w.concentration, w.unit, w.replicate])]); }
  function downloadObservationTemplate() {
    const header = ["experiment","endpoint","value","unit","replicate","control_role","concentration","concentration_unit","compound","target","sample_id","conditions","raw_data_reference","interpretation","well","replicate_type"];
    const rows = assignedRows.map(w => [experiment?.name || "", defaults.readout, "", defaults.readoutUnit, w.replicate, w.role, w.concentration, w.unit || defaults.concentrationUnit, compounds.find(c=>c.id===w.compoundId)?.name || w.label, "", w.sampleId || w.well, "Plate well "+w.well+"; plate layout version 4", "", "", w.well, defaults.replicateType]);
    downloadCsv("markos-bio-assay-observation-template.csv", [header, ...rows]);
  }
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
    setBusy(true); setError(""); setNotice("");
    try {
      const savedManifest = experiment.manifest as { layoutVersion?: number } | null;
      const layoutVersion = Number(savedManifest?.layoutVersion ?? 3);
      const batch = preview.map(row => ({
        experimentId: experiment.id, programmeId: experiment.programmeId || undefined,
        compoundId: row.compoundId || undefined, sampleId: row.sampleId,
        readout: row.readout, value: row.value, unit: row.unit,
        concentration: row.concentration, concentrationUnit: row.concentrationUnit,
        replicate: row.replicate, replicateType: row.replicateType, controlRole: row.role,
        conditions: "Imported from 96-well plate " + row.well + "; plate layout version " + layoutVersion
      }));
      const result = await createAssayObservationsBatch(batch);
      if (!result.ok) throw new Error(result.message ?? "The observation batch could not be saved.");
      setNotice("Saved " + (result.count ?? preview.length) + " measured observations as one batch. Plate layout version " + layoutVersion + " recorded.");
      setPreview([]); setResultCsv("well,value\n");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save observations."); }
    finally { setBusy(false); }
  }
  function exportHarmonized() {
    downloadCsv("markos-bio-harmonized-results.csv", [["well", "sample_id", "role", "compound_id", "readout", "value", "unit", "concentration", "concentration_unit", "replicate", "replicate_type"],
      ...preview.map(r => [r.well, r.sampleId, r.role, r.compoundId, r.readout, r.value, r.unit, r.concentration ?? "", r.concentrationUnit, r.replicate, r.replicateType])]);
  }

  return <WorkspaceShell active="Plate layout designer" dataMode="supabase"><div className="mx-auto max-w-7xl space-y-5 p-4 text-slate-100 md:p-7">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-xs uppercase tracking-widest text-cyan-300">Experimental science · plate workspace</div><h1 className="mt-2 text-2xl font-semibold">96-well plate workspace</h1><p className="mt-1 text-sm text-slate-400">Design planned assignments, persist layouts and harmonize measurements for downstream analysis.</p></div><Link className="text-sm text-cyan-300" href="/experiments"><ArrowLeft className="mr-1 inline" size={15}/>Experiments</Link></header>
    <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Experiment<select value={selected} onChange={e=>loadExperiment(e.target.value)} className="min-w-0 w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"><option value="">Select experiment</option>{experiments.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Load template<select value={templateId} onChange={e=>setTemplateId(e.target.value)} className="min-w-0 w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white">{[...BUILT_INS,...templates].map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <div className="flex items-end"><button onClick={loadTemplate} disabled={!selected} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"><Layers3 className="mr-1 inline" size={14}/>Load Template</button></div>
    </section>
    {notice && <p role="status" className="rounded-lg border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-200">{notice}</p>}{error && <p role="alert" className="rounded-lg border border-rose-900 bg-rose-950/20 p-3 text-sm text-rose-200">{error}</p>}{loading && <p className="text-sm text-slate-400">Loading experiments and compounds…</p>}
    <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><h2 className="mb-3 text-sm font-semibold">Step 1 · Experiment defaults</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Concentration unit<select value={defaults.concentrationUnit} onChange={e => { const concentrationUnit=e.target.value; setDefaults(d => ({ ...d, concentrationUnit })); setWells(old=>Object.fromEntries(Object.values(old).map(w=>[w.well,{...w,unit:concentrationUnit}]))); setHasSaved(false); }} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white">{UNITS.map(u => <option key={u}>{u}</option>)}</select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Replicate type<select value={defaults.replicateType} onChange={e => setDefaults(d => ({ ...d, replicateType: e.target.value as ReplicateType }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"><option value="technical">Technical</option><option value="biological">Biological</option></select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Default readout<input value={defaults.readout} onChange={e => setDefaults(d => ({ ...d, readout: e.target.value }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"/></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-400">Readout unit<input value={defaults.readoutUnit} onChange={e => setDefaults(d => ({ ...d, readoutUnit: e.target.value }))} className="rounded border border-slate-700 bg-slate-900 p-2 text-sm text-white"/></label>
      
    </div></section>
    <section className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 md:p-5">
      <div className="mb-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">Step 2 · Review plate & save layout</p><h2 className="mt-1 text-lg font-semibold">Review your 96-well plate</h2><p className="mt-1 text-xs text-slate-400">Select any well on the map to jump to its editable row below.</p></div>
      <aside className="mb-5 min-w-0 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
        <div className="mb-3 flex items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">96-well map</h3><p className="text-[11px] text-slate-500">A–H rows · 1–12 columns</p></div><span className="text-xs text-slate-400">{assigned}/96</span></div>
        <div className="max-w-full overflow-x-auto pb-2"><div className="grid min-w-[570px]" style={{display:"grid",gridTemplateColumns:"30px repeat(12, minmax(40px, 1fr))",gap:"4px"}}><span/>{COLS.map(c=><span key={"col"+c} className="text-center text-[10px] text-slate-500">{c}</span>)}{ROWS.map(row=><React.Fragment key={row}><span className="flex items-center text-[10px] text-slate-400">{row}</span>{COLS.map(col=>{const id=row+col,w=wells[id];return <button key={id} type="button" title={w?.sampleId||id} onClick={()=>setActive(id)} className={"aspect-square min-w-0 rounded border text-[9px] "+(w?roleColors[w.role]:"border-slate-800 bg-slate-950 text-slate-500")+(active===id?" ring-2 ring-white ring-offset-1 ring-offset-slate-950":"")}>{w?.sampleId?w.sampleId.slice(0,3):id}</button>;})}</React.Fragment>)}</div></div>
        <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-slate-400">{ROLES.map(role=><span key={role} className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className={"inline-block h-2 w-2 rounded-sm border "+roleColors[role]}/>{roleLabel(role)}</span>)}</div>
      </aside>
      <div className="mb-3"><h3 className="text-sm font-semibold">Plate assignments</h3><p className="mt-1 text-xs text-slate-400">One row per well range. Single wells such as A1 are supported.</p></div>
      <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full min-w-[850px] border-collapse text-left text-xs"><thead className="bg-slate-900/80"><tr className="border-b border-slate-800 text-slate-400"><th className="w-[110px] p-3">Wells</th><th className="p-3">Role &amp; Compound / Label</th><th className="w-[125px] p-3">Concentration ({defaults.concentrationUnit})</th><th className="w-[105px] p-3">Replicates</th></tr></thead><tbody>{rangeRows.map(r=>{let invalid=false;try{parseWellRange(r.wells)}catch{invalid=true}const compoundValue=r.compoundId?(compounds.find(c=>c.id===r.compoundId)?.name||r.label):r.label;const listId="plate-compounds-"+r.id;return <tr key={r.id} className="border-b border-slate-900"><td className="p-2"><input aria-label="Wells range" value={r.wells} onChange={e=>updateRangeRow(r.id,{wells:e.target.value.toUpperCase()})} placeholder="A1-A3" className={"w-[90px] rounded border bg-slate-900 p-2 text-white "+(invalid?"border-rose-600":"border-slate-700")}/></td><td className="p-2"><div className="flex flex-nowrap items-center gap-2 whitespace-nowrap"><select value={r.role} aria-label="Role" onChange={e=>updateRangeRow(r.id,{role:e.target.value as Role})} className="w-[135px] shrink-0 rounded border border-slate-700 bg-slate-900 p-2 text-white">{ROLES.map(x=><option key={x} value={x}>{roleLabel(x)}</option>)}</select><input list={listId} aria-label="Compound or custom label" value={compoundValue||""} onChange={e=>{const match=compounds.find(c=>c.name.toLowerCase()===e.target.value.trim().toLowerCase());updateRangeRow(r.id,match?{compoundId:match.id,label:match.name}:{compoundId:"",label:e.target.value});}} placeholder="Compound / label" className="w-[150px] shrink-0 rounded border border-slate-700 bg-slate-900 p-2 text-white"/><datalist id={listId}>{compounds.map(c=><option key={c.id} value={c.name}/>)}</datalist></div></td><td className="p-2"><input type="number" min="0" step="any" aria-label="Concentration" value={r.concentration} onChange={e=>updateRangeRow(r.id,{concentration:e.target.value})} className="w-[95px] rounded border border-slate-700 bg-slate-900 p-2 text-white"/></td><td className="p-2"><div className="flex flex-nowrap items-center gap-2"><input type="number" min="1" step="1" aria-label="Replicates" value={r.replicates} onChange={e=>updateRangeRow(r.id,{replicates:Number(e.target.value)})} className="w-[65px] rounded border border-slate-700 bg-slate-900 p-2 text-white"/><button type="button" aria-label="Delete range" onClick={()=>{const next=rangeRows.filter(x=>x.id!==r.id);setRangeRows(next);try{const ex=expandRangeRows(next,defaults);setWells(Object.fromEntries(ex.map(w=>[w.well,w])));setHasSaved(false);setError("");}catch(e){setError(e instanceof Error?e.message:"Invalid ranges.");}}} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:text-rose-300">×</button></div></td></tr>})}</tbody></table></div>
      <button type="button" onClick={()=>{setRangeRows(old=>[...old,{id:"range-"+Date.now(),wells:"A1",role:"test_sample",compoundId:"",label:"Sample",concentration:"",replicates:1}]);setHasSaved(false);}} className="mt-3 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">+ Add Row</button>
      <div className="mt-4 flex flex-col gap-3 border-t border-slate-800 pt-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-3 text-xs">{hasSaved?<span className="text-emerald-300">● Saved & persisted</span>:<span className="text-amber-300">● Unsaved layout changes</span>}<span className="text-slate-500">{assigned}/96 wells assigned</span></div><div className="flex flex-wrap items-center gap-2"><button onClick={()=>void saveLayout()} disabled={!experiment||busy||loading} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-40"><Save className="mr-1 inline" size={14}/>{busy?"Saving…":"Confirm & Save Layout"}</button><button onClick={downloadLayout} disabled={!assigned} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"><Download className="mr-1 inline" size={13}/>Export layout CSV</button><button onClick={downloadObservationTemplate} disabled={!assigned||!experiment} className="rounded-lg border border-cyan-800 bg-cyan-950/50 px-3 py-2.5 text-xs text-cyan-100 hover:bg-cyan-900 disabled:opacity-40"><FileSpreadsheet className="mr-1 inline" size={13}/>Export observation CSV template</button></div></div>
      <div className="flex flex-wrap items-center gap-2"><label className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 hover:bg-slate-800">Import layout CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={e=>{importLayoutFile(e.target.files?.[0]);e.currentTarget.value="";}}/></label><input aria-label="Template name" value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder="Name this template" className="w-full max-w-xs rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"/><button onClick={saveTemplate} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 hover:bg-slate-800">Save as Template</button></div></div>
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
