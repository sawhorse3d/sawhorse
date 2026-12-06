import type { Cab, Frame, Room, Run } from "./room.js";

export interface Offer {
  count: number;
  width: number;
  depth: number;
  height: number;
}
export const CABINETS: string;
export const OFFERS: string;
export const MAKE: string;
export const COUNTS: number[];
export const LEAVE_ID: string;
export function withUnit(shown: string, system: string, short: string): string;
export function offersAsk(r: Run): { kind: string; length: number; counts: number[] };
export function readOffers(answer: unknown, length: number): { offers: Offer[] | null; why: string };
export function ladderOf(answer: unknown): string | null;
export function fillNote(id: string, length: string, offers: Offer[] | null, why?: string): { text: string; more?: string };
export function fillButtons(offers: Offer[], fmt: (m: number) => string): { id: string; label: string }[];
export function doneLine(id: string, count: number, width: string, ladder: string | null): string;
export function runNeeds(room: Room, r: Run, cabs: Cab[]): number | null;
export function fillPlan(
  room: Room,
  r: Run,
  offer: Offer,
  cabs: Cab[],
): { error: string } | { error?: undefined; data: { kind: string; count: number; width: number; frames: Frame[]; labels: string[]; title: string }; cabs: Cab[] };
