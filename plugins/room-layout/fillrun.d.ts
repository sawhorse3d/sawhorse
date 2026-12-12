import type { Cab, Frame, FrameBox, Room, Run } from "./room.js";

export interface Offer {
  count: number;
  width: number;
  depth: number;
  height: number;
  widths?: number[];
}
export const PACK_MOST: number;
export function packId(k: number): string;
export function packLabel(widths: number[], fmt: (m: number) => string): string;
export function packDoneLine(id: string, count: number, widths: string, ladder: string | null): string;
export const CABINETS: string;
export const OFFERS: string;
export const MAKE: string;
export const COUNTS: number[];
export const LEAVE_ID: string;
export function withUnit(shown: string, system: string, short: string): string;
export interface Span {
  a: number;
  b: number;
}
export function offersAsk(r: Run, length?: number): { kind: string; length: number; counts: number[] };
export function spanFree(room: Room, r: Run, cabs: Cab[], a: number, b: number): boolean;
export function readOffers(answer: unknown, length: number): { offers: Offer[] | null; packs: Offer[]; why: string };
export function ladderOf(answer: unknown): string | null;
export function fillNote(id: string, length: string, offers: Offer[] | null, why?: string, where?: string, kept?: string): { text: string; more?: string };
export function scribeRoom(metric: boolean): number;
export function widthStep(metric: boolean): number;
export function wallsAt(room: Room, r: Run, a: number, b: number): { left: boolean; right: boolean };
export function scribeSpan(room: Room, r: Run, a: number, b: number, metric: boolean): { a: number; b: number; left: boolean; right: boolean };
export function roundOffers(read: { offers: Offer[] | null; packs: Offer[]; why: string }, step: number, walled: boolean): { offers: Offer[] | null; packs: Offer[]; why: string };
export function fillStart(s: { a: number; b: number; left: boolean; right: boolean }, total: number): number;
export function scribeWords(s: { left: boolean; right: boolean }, room: string): string;
export function fillButtons(offers: Offer[], fmt: (m: number) => string, packs?: Offer[]): { id: string; label: string }[];
export function doneLine(id: string, count: number, width: string, ladder: string | null): string;
export function emptySpans(room: Room, cabs: Cab[]): { run: string; a: number; b: number; where: string }[];
export function emptyLine(s: { run: string; a: number; b: number; where: string }, fmt: (m: number) => string): string;
export function runNeeds(room: Room, r: Run, cabs: Cab[]): number | null;
export function filledRuns(next: Room, room: Room, id: string, cabs: Cab[]): Run[];
export function fillPlan(
  room: Room,
  r: Run,
  offer: Offer,
  cabs: Cab[],
  span?: Span,
  floor?: { frames: FrameBox[]; ladder: boolean },
): { error: string } | { error?: undefined; data: { kind: string; count: number; width: number; widths?: number[]; frames: Frame[]; labels: string[]; title: string }; cabs: Cab[] };
