import { listScientificEngineJobs, listScientificJobAssociations } from "@/app/actions/scientific-engine-jobs";
import ScientificJobsWorkbench from "./scientific-jobs-workbench";

export default async function ScientificJobsPage() {
  const [result, associations] = await Promise.all([listScientificEngineJobs(), listScientificJobAssociations()]);
  if (!result.ok || !associations.ok) {
    return <main style={{maxWidth:900,margin:"0 auto",padding:32}}>
      <h1>Scientific job ledger</h1>
      <p role="alert">{!result.ok ? result.message : associations.message}</p>
    </main>;
  }
  return <ScientificJobsWorkbench initialJobs={result.jobs as never[]} associations={associations as never} />;
}
