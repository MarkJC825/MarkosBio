declare module "3dmol" {
  export const createViewer: (element: HTMLElement, options?: Record<string, unknown>) => any;
  export const SurfaceType: { VDW: number; [key: string]: number };
}
