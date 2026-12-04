import { RegistryModule } from "@/components/workspace-modules";
import Link from "next/link";

export default function Experiments() {
  return <>
    <RegistryModule moduleKey="experiments" />
    <section style={{maxWidth:1180,margin:"0 auto",padding:"0 20px 32px",color:"var(--foreground)"}}>
      <div style={{border:"1px solid var(--border)",borderRadius:12,padding:18,display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,flexWrap:"wrap"}}>
        <div><h2 style={{margin:"0 0 6px",fontSize:18}}>Experimental evidence chain</h2><p style={{margin:0,opacity:.7,fontSize:13}}>Define a protocol, record observations, review plate quality, then analyse replicates and dose-response.</p></div>
        <nav style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <Link href="/protocols">Research protocols</Link>
          <Link href="/assay-results">Assay results register</Link>
          <Link href="/assay-qc">Plate quality control</Link>
          <Link href="/assay-analysis">Replicate analysis</Link>
          <Link href="/evidence-relationships">Evidence graph</Link>
        </nav>
      </div>
    </section>
  </>;
}
