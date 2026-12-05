import { listScientificEngineJobs, listScientificJobAssociations } from "@/app/actions/scientific-engine-jobs";
import Link from "next/link";
import ScientificJobsWorkbench from "./scientific-jobs-workbench";

export default async function ScientificJobsPage() {
  const [result, associations] = await Promise.all([listScientificEngineJobs(), listScientificJobAssociations()]);
  if (!result.ok || !associations.ok) {
    return <main style={{maxWidth:900,margin:"0 auto",padding:32}}>
      <h1>Scientific job ledger</h1>
      <p role="alert">{!result.ok ? result.message : associations.message}</p>
    </main>;
  }
  return <><ScientificJobsWorkbench initialJobs={result.jobs as never[]} associations={associations as never} /><div style={{maxWidth:1100,margin:"0 auto",padding:"0 20px 32px",textAlign:"right"}}><Link href="/experiments" style={{display:"inline-block",padding:"10px 14px",border:"1px solid #38636a",borderRadius:6,color:"#c8eeee"}}>Computational runs reviewed? Continue to Experiments & Protocols →</Link></div></>;
}
