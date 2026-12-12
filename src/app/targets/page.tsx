import { TargetWorkspace } from "@/components/target-workspace";
export default async function TargetsPage({searchParams}:{searchParams:Promise<{investigationId?:string;stage?:string}>}) {
  const params=await searchParams;
  return <TargetWorkspace initialInvestigationId={params.investigationId??""} initialStage={params.stage??"copilot"}/>;
}
