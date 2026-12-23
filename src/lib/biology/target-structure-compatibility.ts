export const MIN_AUTOMATED_RECEPTOR_TARGET_COVERAGE_PERCENT = 20;

/**
 * Prevent exact local matches to tiny peptides/domains from being promoted as
 * whole-target docking receptors. Sub-threshold fragments may be reviewed as
 * domain constructs, but require an explicitly registered domain target.
 */
export function isEligibleAutomatedReceptorCoverage(targetCoveragePercent: number): boolean {
  return Number.isFinite(targetCoveragePercent) && targetCoveragePercent >= MIN_AUTOMATED_RECEPTOR_TARGET_COVERAGE_PERCENT;
}

export type StructureCompatibility = {
  status: "compatible" | "mismatch" | "unresolved";
  compatible: boolean;
  target_sequence_length: number;
  structure_sequence_length: number;
  aligned_length: number;
  identity_percent: number;
  structure_coverage_percent: number;
  target_sequence_coverage_percent: number;
  substitutions: Array<{ target_position: number; target_residue: string; structure_position: number; structure_residue: string }>;
  message: string;
  method: "pdb-seqres-local-alignment-v1";
};

const THREE_TO_ONE: Record<string, string> = {
  ALA:"A", ARG:"R", ASN:"N", ASP:"D", CYS:"C", GLN:"Q", GLU:"E", GLY:"G",
  HIS:"H", ILE:"I", LEU:"L", LYS:"K", MET:"M", PHE:"F", PRO:"P", SER:"S",
  THR:"T", TRP:"W", TYR:"Y", VAL:"V", ASX:"B", GLX:"Z", SEC:"U", PYL:"O",
  MSE:"M", HYP:"P"
};

export function normaliseProteinSequence(raw: string): string {
  return raw.split(/\r?\n/).filter(line => !line.trim().startsWith(">")).join("").replace(/\s/g, "").toUpperCase();
}

export function extractPdbSeqres(pdbText: string, requestedChain: string): string {
  const residues: string[] = [];
  for (const line of pdbText.replace(/\r/g, "").split("\n")) {
    if (!line.startsWith("SEQRES")) continue;
    const chain = line.slice(11, 12).trim() || " ";
    if (chain !== requestedChain) continue;
    for (const code of line.slice(19, 70).trim().split(/\s+/)) {
      const aminoAcid = THREE_TO_ONE[code.toUpperCase()];
      if (aminoAcid) residues.push(aminoAcid);
      else if (code) residues.push("X");
    }
  }
  return residues.join("");
}

export function assessTargetStructureCompatibility(targetRaw: string, structureSequence: string): StructureCompatibility {
  const target = normaliseProteinSequence(targetRaw);
  const structure = structureSequence.replace(/\s/g, "").toUpperCase();
  const unresolved = (message: string): StructureCompatibility => ({
    status:"unresolved", compatible:false, target_sequence_length:target.length,
    structure_sequence_length:structure.length, aligned_length:0, identity_percent:0,
    structure_coverage_percent:0, target_sequence_coverage_percent:0,
    substitutions:[], message, method:"pdb-seqres-local-alignment-v1"
  });
  if (!target || !structure) return unresolved("A complete target sequence and selected-chain SEQRES sequence are required. Compatibility cannot be established.");
  if ([...target].some(x => !"ACDEFGHIKLMNPQRSTVWYBXZJUO".includes(x)) || [...structure].some(x => !"ACDEFGHIKLMNPQRSTVWYBXZJUO".includes(x)))
    return unresolved("The target or structure sequence contains unsupported residues. Resolve sequence annotations before docking.");

  // Chain coverage is relative to the polymer sequence in the PDB. Target
  // coverage is reported separately so a short domain/peptide cannot appear to
  // represent the entire registered protein.
  if (target.includes(structure)) {
    const targetCoverage = structure.length / target.length * 100;
    return {
      status:"compatible", compatible:true, target_sequence_length:target.length,
      structure_sequence_length:structure.length, aligned_length:structure.length,
      identity_percent:100, structure_coverage_percent:100,
      target_sequence_coverage_percent:Number(targetCoverage.toFixed(2)),
      substitutions:[],
      message:"The selected PDB polymer sequence is an exact contiguous segment of the registered target sequence. Target coverage is reported separately; sequence correspondence does not validate construct provenance, biological activity or structure quality.",
      method:"pdb-seqres-local-alignment-v1"
    };
  }
  const rows = target.length + 1, cols = structure.length + 1;
  const scores = Array.from({length:rows}, () => new Int32Array(cols));
  const trace = Array.from({length:rows}, () => new Uint8Array(cols));
  let best = 0, bestI = 0, bestJ = 0;
  for (let i=1;i<rows;i++) for (let j=1;j<cols;j++) {
    const same = target[i-1] === structure[j-1] && target[i-1] !== "X" ? 3 : -2;
    const diagonal = scores[i-1][j-1] + same;
    const up = scores[i-1][j] - 3;
    const left = scores[i][j-1] - 3;
    const value = Math.max(0, diagonal, up, left);
    scores[i][j] = value;
    trace[i][j] = value===0?0:value===diagonal?1:value===up?2:3;
    if (value>best) {best=value;bestI=i;bestJ=j;}
  }
  let i=bestI,j=bestJ,aligned=0,matches=0;
  const substitutions: StructureCompatibility["substitutions"] = [];
  while(i>0&&j>0&&scores[i][j]>0){
    const direction=trace[i][j];
    if(direction===1){
      aligned++;
      if(target[i-1]===structure[j-1]&&target[i-1]!=="X")matches++;
      else substitutions.push({target_position:i,target_residue:target[i-1],structure_position:j,structure_residue:structure[j-1]});
      i--;j--;
    }else if(direction===2){i--;}else if(direction===3){j--;}else break;
  }
  substitutions.reverse();
  const identity = aligned ? matches/aligned*100 : 0;
  const chainCoverage = structure.length ? aligned/structure.length*100 : 0;
  const targetCoverage = target.length ? aligned/target.length*100 : 0;
  if(aligned < Math.min(50, structure.length*0.7) || chainCoverage < 70 || identity < 70)
    return {
      ...unresolved("The selected PDB chain could not be aligned confidently across most of its polymer sequence. Select the correct chain or resolve the construct identity."),
      aligned_length:aligned, identity_percent:Number(identity.toFixed(2)),
      structure_coverage_percent:Number(chainCoverage.toFixed(2)),
      target_sequence_coverage_percent:Number(targetCoverage.toFixed(2))
    };
  if(substitutions.length || identity < 100 || !target.includes(structure)){
    const details=substitutions.slice(0,12).map(x=>"target "+x.target_position+" "+x.target_residue+" / structure "+x.structure_position+" "+x.structure_residue).join("; ");
    return {
      status:"mismatch", compatible:false, target_sequence_length:target.length,
      structure_sequence_length:structure.length, aligned_length:aligned,
      identity_percent:Number(identity.toFixed(2)),
      structure_coverage_percent:Number(chainCoverage.toFixed(2)),
      target_sequence_coverage_percent:Number(targetCoverage.toFixed(2)),
      substitutions,
      message:"Target and selected structure chain are not an exact contiguous sequence match. This may reflect substitutions, insertions or deletions. Register the structure's actual construct/variant as a separate target; docking is blocked. "+(details || "Alignment contains a non-identical sequence segment."),
      method:"pdb-seqres-local-alignment-v1"
    };
  }
  return {
    status:"compatible", compatible:true, target_sequence_length:target.length,
    structure_sequence_length:structure.length, aligned_length:aligned,
    identity_percent:100, structure_coverage_percent:Number(chainCoverage.toFixed(2)),
    target_sequence_coverage_percent:Number(targetCoverage.toFixed(2)),
    substitutions:[],
    message:"The selected PDB polymer sequence matches the target sequence across the aligned construct. This confirms sequence correspondence only; it does not validate biological activity or structure quality.",
    method:"pdb-seqres-local-alignment-v1"
  };
}
