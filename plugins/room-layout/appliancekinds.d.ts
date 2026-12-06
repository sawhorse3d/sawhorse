export type ApplianceKind = "range" | "refrigerator" | "dishwasher" | "wine" | "microwave" | "other";
export declare const KINDS: Record<ApplianceKind, { label: string; run: "base" | "tall" | "wall"; width: number; height: number; depth: number; left: number; right: number; above: number; counter: "over" | "stop" }>;
export declare function aKind(kind: ApplianceKind, capital?: boolean): string;
export declare const OPENS: ("front" | "left" | "right")[];
export declare const KIND_KEYS: ApplianceKind[];
export type FridgeStyle = "french" | "side" | "top" | "bottom" | "single";
export declare const FRIDGE_STYLES: FridgeStyle[];
export declare const FRIDGE_LABEL: Record<FridgeStyle, string>;
export interface FridgeLook {
  door: number;
  gap: number;
  grille: number;
  handle: number;
  out: number;
  freezer: number;
  sideFreezer: number;
}
export declare const FRIDGE_START: FridgeLook;
export declare const FRIDGE_KEYS: (keyof FridgeLook)[];
export declare function readLook(raw: unknown): Partial<FridgeLook> | undefined;
export interface Appliance {
  id: number;
  kind: ApplianceKind;
  name: string;
  run: string;
  at: number;
  width: number;
  height: number;
  depth: number;
  bottom: number;
  clear: { left: number; right: number; above: number };
  counter: "over" | "stop";
  opens: "front" | "left" | "right";
  style?: FridgeStyle;
  look?: Partial<FridgeLook>;
}
export declare function readAppliance(raw: unknown): Appliance | null;
export declare function readAppliances(raw: unknown): Appliance[];
