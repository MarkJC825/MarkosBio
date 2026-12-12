export type ReviewedEvidenceDirection = "supports" | "contradicts" | "contextual" | "not_assessed";
export type ClaimEvidenceStatus = "mixed" | "supported" | "contradicted" | "insufficient_evidence";
export function deriveClaimEvidenceStatus(items: Array<{ reviewer_status?:string|null; evidence_direction?:string|null }>): ClaimEvidenceStatus {
 const reviewed=items.filter(x=>x.reviewer_status==="reviewed");
 const supports=reviewed.some(x=>x.evidence_direction==="supports");
 const contradicts=reviewed.some(x=>x.evidence_direction==="contradicts");
 return supports&&contradicts?"mixed":supports?"supported":contradicts?"contradicted":"insufficient_evidence";
}
