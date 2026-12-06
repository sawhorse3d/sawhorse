import type { Room, V2 } from "./room.js";
import type { Appliance } from "./appliancekinds.js";
export interface Part {
  name: string;
  mat: "appliance" | "appliance_door" | "appliance_trim";
  poly: V2[];
  z0: number;
  z1: number;
}
export declare function fridgeParts(room: Room, a: Appliance): Part[] | null;
