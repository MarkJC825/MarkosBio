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
    queryCoverage: q.length ? (q.length - (gaps - (alignedLength - matches - mismatches))) / q.length : 0,
    referenceCoverage: r.length ? (r.length - (gaps - (alignedLength - matches - mismatches))) / r.length : 0,
    alignedLength, matches, mismatches, gaps,
    queryStart: 1, queryEnd: q.length, referenceStart: 1, referenceEnd: r.length,
    cigar: compress(ops),
  };
}

export type WorkflowInput = { organismGroup: string; sequence?: string; referenceSequence?: string; molecule?: "dna" | "protein"; strain?: string | null; isolate?: string | null };
export function runOrganismWorkflow(input: WorkflowInput) {
  const supported = ["virus", "bacterium", "archaeon", "fungus", "protozoan", "helminth", "other"];
  if (!supported.includes(input.organismGroup)) return { status: "blocked" as const, workflowKey: "sequence-reference-comparison", workflowVersion: "1.0.0", outputs: {}, limitations: ["Organism group is not supported by this workflow."] };
  if (!input.sequence || !input.referenceSequence) return { status: "blocked" as const, workflowKey: "sequence-reference-comparison", workflowVersion: "1.0.0", outputs: {}, limitations: ["Both an observed sequence and an explicitly selected reference sequence are required."] };
  try {
    const metrics = alignSequences(input.sequence, input.referenceSequence, input.molecule ?? "dna");
    return { status: "completed" as const, workflowKey: "sequence-reference-comparison", workflowVersion: "1.0.0", outputs: { ...metrics, strainContextProvided: Boolean(input.strain), isolateContextProvided: Boolean(input.isolate), identityInterpretation: "Pairwise sequence similarity to the supplied reference only; strain/isolate attribution requires curated reference provenance and discriminatory loci." }, limitations: ["Global pairwise alignment is not a phylogenetic inference or taxonomic classifier.", "No strain attribution is made from percent identity alone.", "This bounded implementation is unsuitable for whole genomes and repetitive/structurally rearranged sequences."] };
  } catch (error) {
    return { status: "failed" as const, workflowKey: "sequence-reference-comparison", workflowVersion: "1.0.0", outputs: {}, limitations: [error instanceof Error ? error.message : "Alignment failed."] };
  }
}
