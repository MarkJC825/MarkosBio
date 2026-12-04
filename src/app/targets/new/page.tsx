import { TargetWorkspace } from "@/components/target-workspace";
export default async function NewTargetPage({searchParams}:{searchParams:Promise<{investigationId?:string}>}) {
  const params=await searchParams;
  return <TargetWorkspace initialInvestigationId={params.investigationId??""}/>;
}
