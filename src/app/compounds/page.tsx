import { RegistryModule } from "@/components/workspace-modules";
export default async function CompoundsPage({ searchParams }: { searchParams: Promise<{ targetId?: string; targetName?: string; structureAccession?: string }> }) {
  const params = await searchParams;
  return <RegistryModule moduleKey="compounds" targetContext={params.targetId ? { targetId: params.targetId, targetName: params.targetName ?? "", structureAccession: params.structureAccession ?? "" } : undefined} />;
}
