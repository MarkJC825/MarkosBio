"use client";

import Link from "next/link";
import { useActiveWorkspace } from "@/components/active-workspace-context";
import { WorkspaceShell } from "@/components/workspace-modules";
import { ArrowRight, BookOpen, Dna, FlaskConical, ShieldCheck, Target, Workflow, FileCheck2, CheckCircle2 } from "lucide-react";

const stages = [
  {
    code: "A",
    title: "Biological intelligence",
    subtitle: "Define the pathogen and establish a defensible target.",
    steps: [
      ["Organism & disease context", "Register the organism, isolate or strain and investigation.", "/organism-intelligence"],
      ["Target registration", "Retrieve and validate sequence and structure evidence; retain source provenance.", "/targets?stage=copilot"],
      ["Target readiness", "Run human-proteome similarity and conservation checks, inspect flags and select a binding pocket.", "/targets?stage=readiness"],
    ],
    automation: "Sequence and structure retrieval, validation, homology and conservation workflows are initiated from saved records.",
    Icon: Dna,
  },
  {
    code: "B",
    title: "Countermeasure discovery",
    subtitle: "Move from a validated target to ranked, reviewable candidates.",
    steps: [
      ["Resolve compound libraries", "Load the curated starter pack or approved-drug panel and resolve structures.", "/targets?stage=readiness"],
      ["Prepare and screen", "Prepare the selected receptor, use the detected pocket/grid and queue RDKit/Vina execution.", "/targets?stage=readiness"],
      ["Promote candidates", "Review ranked hits and promote selected compounds into the candidate registry.", "/scientific-candidates"],
      ["Experimental follow-through", "Create linked experiment and plate records, then analyse observations and dose response.", "/experiments"],
    ],
    automation: "Compound resolution, chemical standardisation, receptor preparation, grid handoff, batch execution and candidate linking are designed to run from the saved target context.",
    Icon: Workflow,
  },
  {
    code: "C",
    title: "Evidence, decisions & reporting",
    subtitle: "Turn saved work into an attributable, immutable research record.",
    steps: [
      ["Assemble candidate dossier", "Pull screening, assay, literature, provenance and limitations into the six dossier sections.", "/candidate-dossier"],
      ["Review and ratify", "Record human review and create the immutable, checksummed dossier snapshot.", "/candidate-dossier"],
      ["Export report", "Generate the final PDF directly from the selected candidate dossier.", "/candidate-dossier"],
    ],
    automation: "Dossier sections are populated from linked records; ratification and PDF generation remain explicit, reviewable actions.",
    Icon: FileCheck2,
  },
] as const;

export function ResearchJourney() {
  const { activeProgrammeId } = useActiveWorkspace();
  return (
    <WorkspaceShell active="Overview" dataMode="supabase">
      <div className="mx-auto max-w-7xl space-y-7">
        <header className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950/50 p-6 sm:p-8">
          <div className="text-xs font-semibold tracking-[0.22em] text-cyan-300">MARKOS BIO · DISCOVERY OS</div>
          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
            <div>
              <h1 className="max-w-3xl text-3xl font-semibold leading-tight text-white sm:text-4xl">One connected journey from biological question to research evidence.</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">The research workspace is organised into three sequential tracks. Each stage carries the selected programme, target, candidate and experiment context forward. Scientific predictions remain distinct from measured experimental evidence.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/programmes" className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 text-sm font-semibold text-white hover:bg-cyan-500"><BookOpen size={16}/> Start a programme <ArrowRight size={15}/></Link>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-700/80 pt-4 text-sm">
            <span className="text-slate-400">Active programme</span>
            {activeProgrammeId ? <span className="inline-flex items-center gap-2 rounded-full border border-emerald-700/70 bg-emerald-950/50 px-3 py-1.5 text-emerald-200"><CheckCircle2 size={14}/> Programme selected</span> : <span className="rounded-full border border-amber-700/70 bg-amber-950/40 px-3 py-1.5 text-amber-200">Select a programme in the top bar to enable linked research actions.</span>}
          </div>
        </header>

        <div className="grid gap-5">
          {stages.map(({code,title,subtitle,steps,automation,Icon}) => (
            <section key={code} className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/50">
              <div className="flex flex-wrap items-start gap-4 border-b border-slate-800 p-5 sm:p-6">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-800 bg-cyan-950/60 text-lg font-bold text-cyan-200">{code}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-cyan-300"><Icon size={16}/><span className="text-[10px] font-semibold tracking-[0.2em]">TRACK {code}</span></div>
                  <h2 className="mt-1 text-xl font-semibold text-white">{title}</h2>
                  <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
                </div>
              </div>
              <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3">
                {steps.map(([label,description,href],index) => (
                  <Link key={label} href={href} className="group flex min-h-36 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-cyan-700 hover:bg-slate-900">
                    <div className="flex items-center justify-between gap-3"><span className="text-[10px] font-semibold tracking-widest text-slate-500">STEP {index+1}</span><ArrowRight size={15} className="text-slate-500 transition group-hover:translate-x-1 group-hover:text-cyan-300"/></div>
                    <h3 className="mt-3 text-sm font-semibold text-slate-100">{label}</h3>
                    <p className="mt-2 text-xs leading-5 text-slate-400">{description}</p>
                  </Link>
                ))}
              </div>
              <div className="mx-5 mb-5 flex items-start gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-4 sm:mx-6 sm:mb-6">
                <ShieldCheck size={17} className="mt-0.5 shrink-0 text-cyan-300"/>
                <div><div className="text-xs font-semibold text-slate-200">Automation in this track</div><p className="mt-1 text-xs leading-5 text-slate-400">{automation}</p></div>
              </div>
            </section>
          ))}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-4 text-xs text-slate-400">
          <span>Research outputs retain source provenance, workflow versions, parameters and limitations.</span>
          <Link href="/research-activity" className="inline-flex items-center gap-2 text-cyan-300 hover:text-cyan-200">View research activity <ArrowRight size={14}/></Link>
        </footer>
      </div>
    </WorkspaceShell>
  );
}
