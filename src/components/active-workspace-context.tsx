"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type ActiveWorkspaceState = {
  activeProgrammeId: string;
  activeInvestigationId: string;
  activeTargetId: string;
  activeCandidateId: string;
  activeExperimentId: string;
  activeProjectId: string;
};
type WorkspaceContextValue = ActiveWorkspaceState & {
  hydrated: boolean;
  setActiveProgrammeId: (id: string, options?: { broadcast?: boolean }) => void;
  setSelection: (key: Exclude<keyof ActiveWorkspaceState, "activeProgrammeId">, id: string) => void;
  setWorkspaceContext: (patch: Partial<ActiveWorkspaceState>, options?: { broadcast?: boolean }) => void;
  clearChildSelections: () => void;
};
const STORAGE_KEY = "markos-active-workspace-context-v1";
const emptyState: ActiveWorkspaceState = {
  activeProgrammeId: "", activeInvestigationId: "", activeTargetId: "",
  activeCandidateId: "", activeExperimentId: "", activeProjectId: "",
};
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const queryKeys: Record<string, keyof ActiveWorkspaceState> = {
  programmeId: "activeProgrammeId", activeProgrammeId: "activeProgrammeId", investigationId: "activeInvestigationId",
  targetId: "activeTargetId", candidateId: "activeCandidateId",
  experimentId: "activeExperimentId", projectId: "activeProjectId",
};

export function ActiveWorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ActiveWorkspaceState>(emptyState);
  const stateRef = useRef<ActiveWorkspaceState>(emptyState);
  const [hydrated, setHydrated] = useState(false);

  const persist = useCallback((next: ActiveWorkspaceState) => {
    stateRef.current = next;
    setState(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  }, []);

  const setWorkspaceContext = useCallback((patch: Partial<ActiveWorkspaceState>, options?: { broadcast?: boolean }) => {
    const current = stateRef.current;
    const programmeChanged = patch.activeProgrammeId !== undefined && patch.activeProgrammeId !== current.activeProgrammeId;
    const next: ActiveWorkspaceState = {
      ...current,
      ...patch,
      ...(programmeChanged ? {
        activeInvestigationId: patch.activeInvestigationId ?? "",
        activeTargetId: patch.activeTargetId ?? "",
        activeCandidateId: patch.activeCandidateId ?? "",
        activeExperimentId: patch.activeExperimentId ?? "",
        activeProjectId: patch.activeProjectId ?? "",
      } : {}),
    };
    const unchanged = (Object.keys(emptyState) as (keyof ActiveWorkspaceState)[])
      .every((key) => next[key] === current[key]);
    if (unchanged) return;
    stateRef.current = next;
    setState(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
    if (options?.broadcast !== false && typeof window !== "undefined") {
      if (programmeChanged) window.dispatchEvent(new CustomEvent("markos-active-programme-change", { detail: next.activeProgrammeId }));
      window.dispatchEvent(new CustomEvent("markos-workspace-context-change", { detail: next }));
    }
  }, []);

  const setActiveProgrammeId = useCallback((id: string, options?: { broadcast?: boolean }) => {
    setWorkspaceContext({ activeProgrammeId: id === "all" ? "" : id }, options);
  }, [setWorkspaceContext]);

  const setSelection = useCallback((key: Exclude<keyof ActiveWorkspaceState, "activeProgrammeId">, id: string) => {
    setWorkspaceContext({ [key]: id } as Partial<ActiveWorkspaceState>);
  }, [setWorkspaceContext]);

  const clearChildSelections = useCallback(() => {
    setWorkspaceContext({
      activeInvestigationId: "", activeTargetId: "", activeCandidateId: "",
      activeExperimentId: "", activeProjectId: "",
    });
  }, [setWorkspaceContext]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<ActiveWorkspaceState>;
        persist({ ...emptyState, ...parsed, activeProgrammeId: parsed.activeProgrammeId === "all" ? "" : parsed.activeProgrammeId ?? "" });
      }
    } catch {}
    setHydrated(true);
  }, [persist]);

  useEffect(() => {
    const onSequentialNavigation = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const url = new URL(anchor.href, window.location.href);
      const patch: Partial<ActiveWorkspaceState> = {};
      let found = false;
      for (const [param, key] of Object.entries(queryKeys)) {
        const value = url.searchParams.get(param);
        if (value) { patch[key] = value; found = true; }
      }
      if (found) setWorkspaceContext(patch);
    };
    document.addEventListener("click", onSequentialNavigation, true);
    return () => document.removeEventListener("click", onSequentialNavigation, true);
  }, [setWorkspaceContext]);

  useEffect(() => {
    const applyUrlContext = () => {
      const params = new URLSearchParams(window.location.search);
      const patch: Partial<ActiveWorkspaceState> = {};
      let hasContext = false;
      for (const [param, key] of Object.entries(queryKeys)) {
        const value = params.get(param);
        if (value) { patch[key] = value; hasContext = true; }
      }
      if (hasContext) setWorkspaceContext(patch);
    };
    applyUrlContext();
    window.addEventListener("popstate", applyUrlContext);
    window.addEventListener("markos-workspace-url-sync", applyUrlContext);
    return () => {
      window.removeEventListener("popstate", applyUrlContext);
      window.removeEventListener("markos-workspace-url-sync", applyUrlContext);
    };
  }, [setWorkspaceContext]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try { const next = { ...emptyState, ...JSON.parse(event.newValue) }; stateRef.current = next; setState(next); } catch {}
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo(() => ({
    ...state, hydrated, setActiveProgrammeId, setSelection, setWorkspaceContext, clearChildSelections,
  }), [state, hydrated, setActiveProgrammeId, setSelection, setWorkspaceContext, clearChildSelections]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useActiveWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useActiveWorkspace must be used inside ActiveWorkspaceProvider");
  return value;
}
