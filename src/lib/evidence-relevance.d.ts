export type EvidenceRelevance = "direct" | "indirect" | "uncertain" | "not_relevant";
export type EvidenceRelevanceContext = {
  description?: string;
  domainKey?: "human_disease" | "infectious_disease" | "other_biological";
  populationContext?: string;
  biologicalContext?: string;
};
export type EvidenceRelevanceSummary = {
  direct: number;
  indirect: number;
  uncertain: number;
  not_relevant: number;
};
export function tokenizeEvidenceText(value?: string): string[];
export function classifyEvidenceRecords<T extends { title?: string; abstract?: string }>(
  records: T[],
  context?: EvidenceRelevanceContext
): Array<T & { relevance: EvidenceRelevance; relevanceScore: number; relevanceReasons: string[]; relevanceMethod: string }>;
export function summarizeEvidenceRelevance(records?: Array<{ relevance?: EvidenceRelevance }>): EvidenceRelevanceSummary;
