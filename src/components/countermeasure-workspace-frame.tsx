"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-modules";

type CountermeasureTrack="small_molecule_discovery"|"vaccine_immunoinformatics"|"diagnostic_research"|"natural_product_research";
type ResearchTrackInput=CountermeasureTrack|"vaccine"|"immunoinformatics"|"diagnostics";
function resolveTrack(track:ResearchTrackInput):CountermeasureTrack{return track==="vaccine"||track==="immunoinformatics"?"vaccine_immunoinformatics":track==="diagnostics"?"diagnostic_research":track;}
const trackSteps:Record<CountermeasureTrack,{label:string;href:string}[]> = {
 small_molecule_discovery:[{label:"Biological target",href:"/targets"},{label:"Compound Registry",href:"/compounds"},{label:"Ligand analysis",href:"/ligands"},{label:"Similarity screening",href:"/similarity"},{label:"Docking",href:"/docking"},{label:"Candidate registry",href:"/scientific-candidates"}],
 natural_product_research:[{label:"Biological target",href:"/targets"},{label:"Compound Registry",href:"/compounds"},{label:"Ligand analysis",href:"/ligands"},{label:"Candidate registry",href:"/scientific-candidates"}],
 vaccine_immunoinformatics:[{label:"Biological target",href:"/targets"},{label:"Vaccine research",href:"/vaccine-research"},{label:"Candidate registry",href:"/scientific-candidates"}],
 diagnostic_research:[{label:"Biological target",href:"/targets"},{label:"Diagnostic research",href:"/diagnostic-research"},{label:"Candidate registry",href:"/scientific-candidates"}],
};


export function TargetContextBar({ targetContext, track="small_molecule_discovery", active }: { targetContext?: { targetId: string; targetName?: string; structureAccession?: string }; track?:ResearchTrackInput; active?:string }) {
  const targetId = targetContext?.targetId;
  const targetName = targetContext?.targetName;
  if (!targetId) return null;
  const resolvedTrack=resolveTrack(track);
  const steps = trackSteps[resolvedTrack];
  const current = steps.findIndex(step => step.href === active || step.label === active);
  const index = current < 0 ? 0 : current;
  const query = new URLSearchParams({ targetId });
  if (targetName) query.set("targetName", targetName);
  if (targetContext?.structureAccession) query.set("structureAccession", targetContext.structureAccession);
  const href = (path:string) => path + "?" + query.toString();
  const previous = steps[index-1];
  const next = steps[index+1];
  return (
    <section className="mb-6 rounded-lg border border-cyan-900/70 bg-cyan-950/30 px-4 py-3">
      <div className="text-xs font-medium text-cyan-200">Research track: {resolvedTrack.replaceAll("_"," ")} · Target: {targetName || "Selected biological target"}</div>
      <nav aria-label="Target-specific research sequence" className="mt-3 flex flex-wrap items-center gap-2">
        {steps.map((step,i) => <span key={step.href} className={"rounded-md border px-3 py-1.5 text-xs "+(i===index?"border-cyan-500 bg-cyan-900/50 text-cyan-100":"border-slate-700 text-slate-400")}>{i+1}. {step.label}</span>)}
      </nav>
      <div className="mt-3 flex flex-wrap justify-between gap-3 text-xs">
        {previous?<Link href={href(previous.href)} className="text-slate-300 hover:text-cyan-200">← Previous: {previous.label}</Link>:<span/>}
        {next?<Link href={href(next.href)} className="text-cyan-200 hover:text-cyan-100">Next: {next.label} →</Link>:<span className="text-slate-500">Continue to experiments from the experiment workspace</span>}
      </div>
    </section>
  );
}

export function CountermeasureWorkspaceFrame({ children, active, targetContext, activePath, track="small_molecule_discovery" }: { children: ReactNode; active: string; targetContext?: { targetId: string; targetName?: string; structureAccession?: string }; activePath?:string; track?:ResearchTrackInput }) {
  return <WorkspaceShell active={active} dataMode="supabase"><TargetContextBar targetContext={targetContext} track={track} active={activePath??(active==="Ligand & Similarity Workbench"?"/ligands":active==="Molecular Docking & Screening"?"/docking":active)}/>{children}</WorkspaceShell>;
}
