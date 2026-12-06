import type { Room, Run, Cab } from "./room.js";
import type { Appliance, ApplianceKind } from "./appliancekinds.js";
export type Sizes = Record<"base" | "wall" | "tall", { depth: number; height: number; bottom: number }>;
export type Refused = { error: string; more?: string };
export type Offer = { ok: true } | ({ ok: false } & Refused);
export declare function besideKinds(room: Room, cabs: Cab[], cabId: number): ApplianceKind[];
export declare function beside(room: Room, cabs: Cab[], cabId: number, side: "left" | "right", kind: ApplianceKind, fmt: (m: number) => string, sizes?: Sizes): { room: Room; appliance: Appliance; run: Run; made: boolean } | Refused;
export declare function besideOffers(room: Room, cabs: Cab[], cabId: number, kinds: ApplianceKind[], fmt: (m: number) => string, sizes?: Sizes): Partial<Record<ApplianceKind, Record<"left" | "right", Offer>>>;
export { besideSection } from "./besidepanel.js";
