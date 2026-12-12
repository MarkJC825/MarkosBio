export type AlignmentMetrics = {
  identity: number;
  queryCoverage: number;
  referenceCoverage: number;
  alignedLength: number;
  matches: number;
  mismatches: number;
  gaps: number;
  queryStart: number;
  queryEnd: number;
  referenceStart: number;
  referenceEnd: number;
  cigar: string;
};

const DNA = /^[ACGTRYSWKMBDHVN]+$/i;
const PROTEIN = /^[ACDEFGHIKLMNPQRSTVWYBXZJUO*]+$/i;
function score(a: string, b: string, nucleotide: boolean): number {
  if (a === b) return 2;
  if (nucleotide && "NRYWSKMBDHV".includes(a) && "NRYWSKMBDHV".includes(b)) return 0;
  return -1;
}

/** Deterministic global Needleman-Wunsch alignment; intended for bounded validation sequences, not whole-genome alignment. */
export function alignSequences(queryInput: string, referenceInput: string, molecule: "dna" | "protein" = "dna"): AlignmentMetrics {
  const q = queryInput.replace(/[\s\d]/g, "").toUpperCase();
  const r = referenceInput.replace(/[\s\d]/g, "").toUpperCase();
  const valid = molecule === "dna" ? DNA : PROTEIN;
  if (!q || !r || !valid.test(q) || !valid.test(r)) throw new Error("Sequences must be non-empty and use the supported residue alphabet.");
  if (q.length > 5000 || r.length > 5000 || q.length * r.length > 4_000_000) throw new Error("Sequence exceeds the bounded alignment limit (5,000 residues and 4 million DP cells). Use a dedicated long-read/genome aligner for larger sequences.");
  const rows = q.length + 1, cols = r.length + 1;
  const dp = new Int32Array(rows * cols);
  const trace = new Uint8Array(rows * cols);
  for (let i = 1; i < rows; i++) { dp[i * cols] = -i; trace[i * cols] = 1; }
  for (let j = 1; j < cols; j++) { dp[j] = -j; trace[j] = 2; }
  for (let i = 1; i < rows; i++) for (let j = 1; j < cols; j++) {
    const k = i * cols + j;
    const diagonal = dp[(i - 1) * cols + j - 1] + score(q[i - 1], r[j - 1], molecule === "dna");
    const up = dp[(i - 1) * cols + j] - 1;
    const left = dp[i * cols + j - 1] - 1;
    if (diagonal >= up && diagonal >= left) { dp[k] = diagonal; trace[k] = 0; }
    else if (up >= left) { dp[k] = up; trace[k] = 1; }
    else { dp[k] = left; trace[k] = 2; }
  }
  let i = q.length, j = r.length, matches = 0, mismatches = 0, gaps = 0, queryAligned = 0, referenceAligned = 0;
  const ops: string[] = [];
  while (i || j) {
    const t = trace[i * cols + j];
    if (i && j && t === 0) { if (q[i - 1] === r[j - 1]) matches++; else mismatches++; queryAligned++; referenceAligned++; ops.push("M"); i--; j--; }
    else if (i && (!j || t === 1)) { gaps++; queryAligned++; ops.push("I"); i--; }
    else { gaps++; referenceAligned++; ops.push("D"); j--; }
  }
  const alignedLength = matches + mismatches + gaps;
  const compress = (a: string[]) => {
    const out: string[] = []; let n = 0, last = "";
    for (const op of a.reverse()) { if (op === last) n++; else { if (n) out.push(String(n) + last); last = op; n = 1; } }
    if (n) out.push(String(n) + last);
    return out.join("");
  };
  return {
    identity: alignedLength ? matches / alignedLength : 0,
    queryCoverage: q.length ? queryAligned / q.length : 0,
    referenceCoverage: r.length ? referenceAligned / r.length : 0,
    alignedLength, matches, mismatches, gaps,
    queryStart: 1, queryEnd: q.length, referenceStart: 1, referenceEnd: r.length,
    cigar: compress(ops),
  };
}

export type WorkflowInput = { organismGroup: string; sequence?: string; referenceSequence?: string; molecule?: "dna" | "protein"; strain?: string | null; isolate?: string | null; metadata?: Record<string, unknown> };
export function runOrganismWorkflow(input: WorkflowInput) {
  const group = input.organismGroup;
  const profiles: Record<string, { key: string; requirements: string[]; methods: string[] }> = {
    virus: { key: "viral-reference-sequence-assessment", requirements: ["strain or isolate context", "segment designation for segmented viruses"], methods: ["reference accession comparison", "segment-aware interpretation gate"] },
    bacterium: { key: "bacterial-isolate-sequence-assessment", requirements: ["isolate or strain context", "assembly accession for genome-level claims"], methods: ["reference accession comparison", "isolate metadata gate"] },
    archaeon: { key: "archaeal-isolate-sequence-assessment", requirements: ["strain or isolate context"], methods: ["reference accession comparison", "archaeal taxonomy context gate"] },
    fungus: { key: "fungal-strain-sequence-assessment", requirements: ["strain or isolate context", "ploidy when relevant"], methods: ["reference accession comparison", "fungal context gate"] },
    protozoan: { key: "protozoan-stage-aware-sequence-assessment", requirements: ["strain or isolate context", "life-stage context for stage-specific interpretation"], methods: ["reference accession comparison", "life-stage context gate"] },
    helminth: { key: "helminth-stage-aware-sequence-assessment", requirements: ["strain or isolate context", "life-stage context for stage-specific interpretation"], methods: ["reference accession comparison", "life-stage context gate"] },
    other: { key: "general-organism-reference-sequence-assessment", requirements: ["explicit taxon identity review"], methods: ["reference accession comparison", "general identity review gate"] },
  };
  const profile = profiles[group];
  if (!profile) return { status: "blocked" as const, workflowKey: "sequence-reference-comparison", workflowVersion: "1.1.0", outputs: {}, limitations: ["Organism group is not supported by this workflow."] };
  if (!input.sequence || !input.referenceSequence) return { status: "blocked" as const, workflowKey: profile.key, workflowVersion: "1.1.0", outputs: {}, limitations: ["Both an observed sequence and an explicitly selected reference sequence are required."] };
  try {
    const metrics = alignSequences(input.sequence, input.referenceSequence, input.molecule ?? "dna");
    const metadata = input.metadata ?? {};
    const contextGaps = profile.requirements.filter((requirement) => {
      if (requirement.includes("strain or isolate")) return !input.strain && !input.isolate;
      if (requirement.includes("assembly accession")) return !metadata.assemblyAccession;
      if (requirement.includes("segment designation")) return !metadata.segmentDesignation;
      if (requirement.includes("life-stage")) return !metadata.lifeStage;
      if (requirement.includes("ploidy")) return !metadata.ploidy;
      return false;
    });
    return {
      status: "completed" as const,
      workflowKey: profile.key,
      workflowVersion: "1.1.0",
      outputs: {
        ...metrics,
        organismGroup: group,
        strainContextProvided: Boolean(input.strain),
        isolateContextProvided: Boolean(input.isolate),
        contextRequirements: profile.requirements,
        contextGaps,
        methodsExecuted: profile.methods,
        identityInterpretation: "Pairwise sequence similarity to the supplied reference only; strain/isolate attribution requires curated reference provenance and discriminatory loci.",
      },
      limitations: [
        "This workflow performs reference-sequence comparison and organism-context gating; it is not a complete genome annotation, phylogenetic, or strain-classification pipeline.",
        "Context gaps prevent stage-, segment-, assembly-, or strain-specific interpretation even when the alignment completes.",
        "No strain attribution is made from percent identity alone.",
        "This bounded implementation is unsuitable for whole genomes and repetitive or structurally rearranged sequences.",
      ],
    };
  } catch (error) {
    return { status: "failed" as const, workflowKey: profile.key, workflowVersion: "1.1.0", outputs: {}, limitations: [error instanceof Error ? error.message : "Alignment failed."] };
  }
}


/** Smith-Waterman local protein alignment for mapping a target onto an engineered PDB polymer construct. */
export function alignLocalProtein(queryInput: string, referenceInput: string): AlignmentMetrics {
  const q=queryInput.replace(/[\\s\\d]/g,"").toUpperCase(), r=referenceInput.replace(/[\\s\\d]/g,"").toUpperCase();
  if(!q||!r||!PROTEIN.test(q)||!PROTEIN.test(r)) throw new Error("Sequences must be non-empty protein sequences using the supported residue alphabet.");
  if(q.length>5000||r.length>5000||q.length*r.length>4_000_000) throw new Error("Sequence exceeds bounded local-alignment limits.");
  const cols=r.length+1, dp=new Int32Array((q.length+1)*cols), trace=new Uint8Array((q.length+1)*cols);
  let best=0,bestI=0,bestJ=0;
  for(let i=1;i<=q.length;i++) for(let j=1;j<=r.length;j++){
    const k=i*cols+j, diagonal=dp[(i-1)*cols+j-1]+(q[i-1]===r[j-1]?2:-1), up=dp[(i-1)*cols+j]-2, left=dp[i*cols+j-1]-2;
    const value=Math.max(0,diagonal,up,left);dp[k]=value;trace[k]=value===0?0:value===diagonal?1:value===up?2:3;
    if(value>best){best=value;bestI=i;bestJ=j;}
  }
  let i=bestI,j=bestJ,matches=0,mismatches=0,gaps=0,qAligned=0,rAligned=0;
  const ops:string[]=[];
  while(i>0&&j>0&&dp[i*cols+j]>0){
    const t=trace[i*cols+j];
    if(t===1){if(q[i-1]===r[j-1])matches++;else mismatches++;qAligned++;rAligned++;ops.push("M");i--;j--;}
    else if(t===2){gaps++;qAligned++;ops.push("I");i--;}
    else if(t===3){gaps++;rAligned++;ops.push("D");j--;}
    else break;
  }
  const alignedLength=matches+mismatches+gaps;
  const cigarOps=ops.reverse();const cigar:string[]=[];let n=0,last="";
  for(const op of cigarOps){if(op===last)n++;else{if(n)cigar.push(String(n)+last);last=op;n=1;}}if(n)cigar.push(String(n)+last);
  return {identity:alignedLength?matches/alignedLength:0,queryCoverage:q.length?qAligned/q.length:0,referenceCoverage:r.length?rAligned/r.length:0,alignedLength,matches,mismatches,gaps,queryStart:i+1,queryEnd:bestI,referenceStart:j+1,referenceEnd:bestJ,cigar:cigar.join("")};
}
