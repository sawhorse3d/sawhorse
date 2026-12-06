import type { Room, Run, Cab, Finding, Heights } from "./room.js";
import type { Appliance, ApplianceKind } from "./appliancekinds.js";
export type Patch = Partial<Omit<Appliance, "clear">> & { clear?: Partial<Appliance["clear"]> };
export declare const applianceState: { kind: ApplianceKind; run: string; edit: number; overDepth: number };
export declare function startSize(kind: ApplianceKind): { width: number; height: number; depth: number; clear: { left: number; right: number; above: number }; counter: "over" | "stop" };
export declare function addAppliance(room: Room, cabs: Cab[], kind: ApplianceKind, runId: string, opt?: { at?: number; bottom?: number; width?: number }): { room: Room; appliance: Appliance } | { error: string };
export declare function changeAppliance(room: Room, cabs: Cab[], id: number, patch: Patch): { room: Room } | { error: string };
export declare function removeAppliance(room: Room, id: number): Room;
export declare function overAppliance(room: Room, id: number, depth: number, heights: Heights | null): { room: Room; run: Run } | { error: string };
export declare function applianceFindings(room: Room, cabs: Cab[], fmt: (m: number) => string): Finding[];
export declare function applianceSection(room: Room, open: boolean, cabs?: Cab[], heights?: Heights | null): any[];
export declare function overSpace(room: Room, id: number, heights: Heights | null): { width: number; height: number; bottom: number } | null;
export declare function widestGap(room: Room, cabs: Cab[], runId: string): number | null;
export declare function applianceChange(room: Room, cabs: Cab[], id: string, v: unknown, num: number | null): { room?: Room; title?: string; error?: string };
export declare function applianceAction(room: Room, cabs: Cab[], id: string, heights: Heights | null): { room?: Room; title?: string; error?: string };

export const PICK_RUN: string;
export function runFor(room: Room, kind: ApplianceKind, runId: string): string | null;
