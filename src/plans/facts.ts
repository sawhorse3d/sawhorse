// What the plans know about each cabinet, read once: the review packet's entry (label, settings,
// where it stands, its run, what stands beside it), the planner's parts and rows (for the parts'
// places), and the planner's summary (doors with their hinge side, hardware). The plans add no
// number the model or the planner does not give.
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { bareName, labelled, type Room } from "../../plugins/room-layout/room.js";
import { reviewPacket, type ReviewInput } from "../review/packet";
import { findRoom } from "../review/roomsummary";

export type Entry = ReturnType<typeof reviewPacket>["cabinets"][number];
export type Planned = ReturnType<typeof planCabinet>;

export interface Fact {
  entry: Entry;
  id: number;
  label: string | null;
  /** The name without its label ("Base 1"). */
  name: string;
  /** "A1 · Base 1", or the bare name on no run. */
  title: string;
  sizes: Sizes | null;
  metric: boolean;
  /** The planner's parts and rows; null when there are no settings. `plan.error` says a refusal. */
  plan: Planned | null;
}

export interface Facts {
  packet: ReturnType<typeof reviewPacket>;
  room: Room | null;
  /** The room's group among the nodes (its cabinets are the others at the top). */
  group: number | null;
  facts: Fact[];
}

/** Every generator cabinet of the kitchen, in the packet's order, planned once. */
export function factsOf(input: ReviewInput): Facts {
  const packet = reviewPacket(input);
  const facts = packet.cabinets.map((entry): Fact => {
    const sizes = entry.settings as Sizes | null;
    const metric = entry.metric ?? false;
    const name = bareName(entry.name);
    return { entry, id: entry.id, label: entry.label, name, title: entry.label ? labelled(entry.label, entry.name) : name, sizes, metric, plan: sizes ? planCabinet(sizes, metric) : null };
  });
  const found = findRoom(input.nodes, input.roomStore);
  return { packet, room: found.room, group: found.group, facts };
}
