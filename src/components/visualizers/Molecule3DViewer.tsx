"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Sparkles, RotateCw } from "lucide-react";
import "./molecule-3d-viewer.css";

export type Molecule3DViewerProps = {
  receptorData?: string;
  receptorFormat?: "pdb" | "pdbqt";
  ligandData?: string;
  ligandFormat?: "sdf" | "mol" | "pdbqt";
  highlightResidue?: string;
};

type ViewerApi = {
  addModel: (data: string, format: string) => any;
  zoomTo: (selection?: Record<string, unknown>) => void;
  render: () => void;
  resize: () => void;
  clear: () => void;
  spin: (axis: string | false, speed?: number) => void;
  addSurface: (type: number, style: Record<string, unknown>, atomSelection?: Record<string, unknown>, allSelection?: Record<string, unknown>) => void;
  removeAllSurfaces: () => void;
};

export default function Molecule3DViewer({
  receptorData,
  receptorFormat = "pdb",
  ligandData,
  ligandFormat = "sdf",
  highlightResidue,
}: Molecule3DViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ViewerApi | null>(null);
  const receptorRef = useRef<any>(null);
  const ligandRef = useRef<any>(null);
  const [surfaceVisible, setSurfaceVisible] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    let viewer: ViewerApi | null = null;
    let resizeObserver: ResizeObserver | null = null;

    async function initialise() {
      if (!containerRef.current || (!receptorData && !ligandData)) return;
      try {
        const module = await import("3dmol");
        if (disposed || !containerRef.current) return;
        const api = module as unknown as {
          createViewer: (element: HTMLElement, options: Record<string, unknown>) => ViewerApi;
        };
        viewer = api.createViewer(containerRef.current, { backgroundColor: "#020617", antialias: true });
        viewerRef.current = viewer;

        if (receptorData) {
          const receptor = viewer.addModel(receptorData, receptorFormat);
          receptorRef.current = receptor;
          receptor.setStyle({}, { cartoon: { color: "spectrum" } });
          // Keep crystallographic hetero-ligands visible alongside the protein cartoon.
          receptor.addStyle({ hetflag: true }, {
            stick: { radius: 0.22, colorscheme: "greenCarbon" },
            sphere: { scale: 0.3 },
          });
          if (highlightResidue) {
            receptor.addStyle({ resn: highlightResidue }, {
              stick: { radius: 0.18, color: "#f59e0b" },
              sphere: { scale: 0.28, color: "#f59e0b" },
            });
          }
        }
        if (ligandData) {
          const ligand = viewer.addModel(ligandData, ligandFormat);
          ligandRef.current = ligand;
          ligand.setStyle({ stick: { radius: 0.22, colorscheme: "greenCarbon" }, sphere: { scale: 0.3 } });
        }
        if (highlightResidue) viewer.zoomTo({ resn: highlightResidue });
        else viewer.zoomTo();
        viewer.render();
        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => viewer?.resize());
          resizeObserver.observe(containerRef.current);
        }
        setError("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The molecular structure could not be rendered.");
      }
    }

    void initialise();
    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      if (viewer) {
        try { viewer.spin(false); viewer.clear(); } catch { /* Browser may already have released WebGL. */ }
      }
      viewerRef.current = null;
      receptorRef.current = null;
      ligandRef.current = null;
    };
  }, [receptorData, receptorFormat, ligandData, ligandFormat, highlightResidue]);

  function resetView() {
    viewerRef.current?.zoomTo();
    viewerRef.current?.render();
  }

  async function toggleSurface() {
    const viewer = viewerRef.current;
    const receptor = receptorRef.current;
    const ligand = ligandRef.current;
    if (!viewer || !receptor || !ligand) return;
    const next = !surfaceVisible;
    viewer.removeAllSurfaces();
    if (next) {
      try {
        const module = await import("3dmol") as unknown as { SurfaceType?: { VDW?: number } };
        if (viewerRef.current !== viewer) return;
        viewer.addSurface(
          module.SurfaceType?.VDW ?? 1,
          { opacity: 0.42, color: "#94a3b8" },
          { within: { distance: 5, sel: { model: ligand } } },
          { model: receptor },
        );
        viewer.render();
      } catch {
        if (viewerRef.current === viewer) setError("The binding-pocket surface could not be generated.");
        return;
      }
    } else viewer.render();
    setSurfaceVisible(next);
  }

  function toggleSpin() {
    const next = !spinning;
    viewerRef.current?.spin(next ? "y" : false, 1);
    setSpinning(next);
  }

  if (!receptorData && !ligandData) return <div className="molecule-viewer-empty">No molecular coordinates are available to display.</div>;

  return (
    <div className="molecule-viewer-shell">
      <div ref={containerRef} className="molecule-viewer-canvas" aria-label="Interactive 3D molecular structure" />
      <div className="molecule-viewer-controls">
        <button type="button" onClick={resetView} title="Reset view" aria-label="Reset view"><RotateCcw size={14}/><span>Reset View</span></button>
        {receptorData && ligandData && <button type="button" onClick={toggleSurface} title="Toggle binding-pocket surface" aria-pressed={surfaceVisible}><Sparkles size={14}/><span>{surfaceVisible ? "Hide Surface" : "Toggle Surface"}</span></button>}
        <button type="button" onClick={toggleSpin} title="Toggle spin" aria-pressed={spinning}><RotateCw size={14}/><span>{spinning ? "Stop Spin" : "Spin"}</span></button>
      </div>
      {error && <div className="molecule-viewer-error" role="status">{error}</div>}
    </div>
  );
}
