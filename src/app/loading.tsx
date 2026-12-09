export default function Loading() {
  return (
    <main className="workspace-route-loading" role="status" aria-live="polite">
      <div className="workspace-route-loading-card">
        <span className="workspace-route-loading-mark" aria-hidden="true" />
        <div>
          <strong>Opening research workspace</strong>
          <p>Preparing this module. Your records remain محفوظ and available.</p>
        </div>
        <div className="workspace-route-loading-track"><span /></div>
      </div>
    </main>
  );
}
