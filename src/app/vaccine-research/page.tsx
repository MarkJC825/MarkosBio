import { CountermeasureResearchModule } from "@/components/countermeasure-research-module";
export default async function VaccineResearchPage({ searchParams }: { searchParams: Promise<{ targetId?: string; targetName?: string; structureAccession?: string }> }) {
  const params = await searchParams;
  const targetContext = params.targetId ? { targetId: params.targetId, targetName: params.targetName ?? "", structureAccession: params.structureAccession ?? "" } : undefined;
  return <CountermeasureResearchModule track="vaccine" targetContext={targetContext}/>;
}
