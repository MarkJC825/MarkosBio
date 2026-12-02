"use client";

import Link from "next/link";
import { useMemo } from "react";

type Step = { title: string; purpose: string; href: string; areas: string[] };
const shared: Step[] = [
  { title: "Frame the research question", purpose: "Define the intended outcome, scope, system and uncertainties.", href: "/disease-intelligence", areas: ["Disease intelligence"] },
  { title: "Build biological context", purpose: "Review organism, host, pathway and disease evidence.", href: "/biological-intelligence", areas: ["Disease intelligence", "Biological intelligence"] },
];
const pathways: Record<string, Step[]> = {
  biology: [
    { title: "Generate candidate targets", purpose: "Register molecular hypotheses and their biological rationale.", href: "/targets", areas: ["Targets"] },
    { title: "Assess target evidence", purpose: "Evaluate essentiality, selectivity, conservation, tractability and unknowns.", href: "/targets", areas: ["Targets"] },
    { title: "Retrieve and validate sequence", purpose: "Verify accession, source, version, sequence integrity and provenance.", href: "/sequences", areas: ["Sequence validator"] },
    { title: "Inspect molecular structure", purpose: "Review structure source, model confidence, chains, missing regions and limitations.", href: "/structures", areas: ["Structure inspector"] },
  ],
  vaccine: [
    { title: "Select antigen hypotheses", purpose: "Record antigen, strain/life-stage rationale and evidence.", href: "/vaccine-research", areas: ["Vaccine research"] },
    { title: "Validate antigen sequence", purpose: "Check sequence identity, provenance and conservation before predictions.", href: "/sequences", areas: ["Immunoinformatics"] },
    { title: "Run immunoinformatics analyses", purpose: "Evaluate epitope, HLA restriction and relevant safety predictions.", href: "/immunoinformatics", areas: ["Immunoinformatics"] },
    { title: "Review construct and evidence", purpose: "Interpret predictions as hypotheses and define experimental follow-up.", href: "/vaccine-research", areas: ["Vaccine research"] },
  ],
  therapeutic: [
    { title: "Establish target and mechanism", purpose: "Link a therapeutic hypothesis to biological evidence.", href: "/targets", areas: ["Compounds", "Molecular workbench", "Screening", "Docking setup"] },
    { title: "Register and standardise compounds", purpose: "Preserve submitted identity and standardisation decisions.", href: "/compounds", areas: ["Compounds", "Molecular library", "Compound libraries"] },
    { title: "Analyse and screen molecules", purpose: "Review descriptors, similarity and screening methods.", href: "/molecules", areas: ["Molecular workbench", "Ligand analysis", "Similarity screening", "Screening"] },
    { title: "Dock and review poses", purpose: "Use prepared inputs; interpret scores as prioritisation evidence, not proof of binding.", href: "/docking", areas: ["Docking setup"] },
  ],
  diagnostic: [
    { title: "Define intended use and population", purpose: "Specify use case, population, sample type and reference method.", href: "/diagnostic-research", areas: ["Diagnostic research"] },
    { title: "Assess biomarker evidence", purpose: "Document analyte rationale, source evidence and uncertainty.", href: "/diagnostic-research", areas: ["Diagnostic research"] },
    { title: "Design analytical validation", purpose: "Plan precision, accuracy, LoD/LoQ, interference and reproducibility.", href: "/protocols", areas: ["Diagnostic research"] },
    { title: "Review experimental results", purpose: "Inspect controls, replicates, QC and deviations.", href: "/assay-results", areas: ["Diagnostic research"] },
  ],
  experimental: [
    { title: "Version the protocol", purpose: "Record method, materials, controls and acceptance criteria.", href: "/protocols", areas: ["Experiments", "Assay results", "Assay analysis", "Assay QC", "Dose-response"] },
    { title: "Record experiment and observations", purpose: "Capture conditions, controls, replicates and raw observations.", href: "/experiments", areas: ["Experiments"] },
    { title: "Analyse and quality-check", purpose: "Review assay data, deviations and analysis assumptions.", href: "/assay-analysis", areas: ["Assay results", "Assay analysis", "Assay QC", "Dose-response"] },
    { title: "Document decision and evidence", purpose: "Retain supporting, contradicting and inconclusive findings.", href: "/evidence-relationships", areas: ["Candidate decisions", "Candidate evidence dossier", "Evidence relationships"] },
  ],
};

function pathwayFor(active: string) {
  if (["Disease intelligence", "Biological intelligence", "Targets", "Sequence validator", "Structure inspector"].includes(active)) return "biology";
  if (["Vaccine research", "Immunoinformatics"].includes(active)) return "vaccine";
  if (["Compounds", "Molecular library", "Compound libraries", "Molecular workbench", "Ligand analysis", "Similarity screening", "Screening", "Docking setup"].includes(active)) return "therapeutic";
  if (active === "Diagnostic research") return "diagnostic";
  if (["Experiments", "Assay results", "Assay analysis", "Assay QC", "Dose-response", "Protocols & SOPs"].includes(active)) return "experimental";
  return "shared";
}

export function ResearchWorkflowGuide({ active }: { active: string }) {
  const pathway = pathwayFor(active);
  const steps = useMemo(() => pathway === "shared" ? shared : pathways[pathway], [pathway]);
  const labels: Record<string, string> = { biology: "Biological target discovery", vaccine: "Vaccine and immunoinformatics", therapeutic: "Therapeutic and cheminformatics", diagnostic: "Diagnostic research", experimental: "Experimental research", shared: "Research lifecycle" };
  return <section aria-label="Scientific workflow guidance" style={{ margin: "0 0 22px", padding: "16px 18px", border: "1px solid var(--border, #d8dee8)", borderRadius: 12, background: "var(--panel, #fff)" }}>
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
      <div><div style={{ fontSize: 11, letterSpacing: ".09em", fontWeight: 700, opacity: .68 }}>SCIENTIFIC WORKFLOW GUIDE</div><h2 style={{ margin: "5px 0 3px", fontSize: 17 }}>{labels[pathway]}</h2></div>
      <span style={{ fontSize: 11, opacity: .65 }}>Guidance · not an execution status indicator</span>
    </div>
    <ol style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(205px,1fr))", gap: 9, padding: 0, margin: "13px 0 0", listStyle: "none" }}>
      {steps.map((step, index) => <li key={step.title} style={{ minWidth: 0, padding: "10px 11px", borderRadius: 9, background: "var(--muted, #f5f7fa)", border: "1px solid var(--border, #e1e5eb)" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><span style={{ display: "inline-grid", placeItems: "center", width: 22, height: 22, flex: "0 0 22px", borderRadius: "50%", background: "var(--accent-soft, #e7edf5)", fontSize: 11, fontWeight: 700 }}>{index + 1}</span><Link href={step.href} style={{ fontSize: 13, fontWeight: 650, textDecoration: "none" }}>{step.title}</Link></div>
        <p style={{ margin: "7px 0 0 30px", fontSize: 11, lineHeight: 1.45, opacity: .78 }}>{step.purpose}</p>
      </li>)}
    </ol>
    <p style={{ margin: "11px 0 0", fontSize: 11, lineHeight: 1.5, opacity: .72 }}>This pathway starts from its own scientific objective or an existing input record. Disease investigations and biological context can be linked when relevant, but are not mandatory prerequisites for every project. Steps are conditional and iterative: follow only applicable dependencies, run independent analyses in parallel where appropriate, and return to earlier steps when evidence changes. This guide is not a job-status indicator. Predictions, imported data and experimental observations remain distinct.</p>
  </section>;
}
