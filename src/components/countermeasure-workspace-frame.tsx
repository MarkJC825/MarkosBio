"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-modules";

const steps = [
  { label: "Compound Registry", href: "/compounds", active: "Compound Registry & Libraries" },
  { label: "Ligand analysis", href: "/ligands", active: "Ligand & Similarity Workbench" },
  { label: "Similarity screening", href: "/similarity", active: "Ligand & Similarity Workbench" },
  { label: "Docking setup", href: "/docking", active: "Molecular Docking & Screening" },
  { label: "Docking execution", href: "/docking", active: "Molecular Docking & Screening" },
];

export function TargetContextBar({ targetContext }: { targetContext?: { targetId: string; targetName?: string; structureAccession?: string } }) {
  const targetId = targetContext?.targetId;
  const targetName = targetContext?.targetName;
  if (!targetId) return null;
  const query = new URLSearchParams({ targetId });
  if (targetName) query.set("targetName", targetName);
  if (targetContext?.structureAccession) query.set("structureAccession", targetContext.structureAccession);
  return (
    <section className="mb-6 rounded-lg border border-cyan-900/70 bg-cyan-950/30 px-4 py-3">
      <div className="text-xs font-medium text-cyan-200">Screening against target: {targetName || "Selected biological target"}</div>
      <nav aria-label="Countermeasure workflow" className="mt-3 flex flex-wrap gap-2">
        {steps.map(step => <Link key={step.href} href={step.href + "?" + query.toString()} className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-700 hover:text-cyan-100">{step.label}</Link>)}
      </nav>
    </section>
  );
}

export function CountermeasureWorkspaceFrame({ children, active, targetContext }: { children: ReactNode; active: string; targetContext?: { targetId: string; targetName?: string; structureAccession?: string } }) {
  return <WorkspaceShell active={active} dataMode="supabase"><TargetContextBar targetContext={targetContext} />{children}</WorkspaceShell>;
}
