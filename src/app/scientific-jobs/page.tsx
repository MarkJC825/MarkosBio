import { listScientificEngineJobs } from "@/app/actions/scientific-engine-jobs";
import ScientificJobsWorkbench from "./scientific-jobs-workbench";

export default async function ScientificJobsPage() {
  const result = await listScientificEngineJobs();
  if (!result.ok) {
    return <main style={{maxWidth:900,margin:"0 auto",padding:32}}>
      <h1>Scientific job ledger</h1>
      <p role="alert">{result.message}</p>
    </main>;
  }
  return <ScientificJobsWorkbench initialJobs={result.jobs as never[]} />;
}
