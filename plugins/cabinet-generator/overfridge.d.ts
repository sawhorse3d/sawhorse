export const FRIDGE_SIDE: number;
export const FRIDGE_ABOVE: number;

/** A cabinet that may stand beside the new one: its faces along the wall (`from` its left, `to` its right), its back
 * (the wall line) and its span up the wall. */
export interface Beside {
  name: string;
  from: number;
  to: number;
  back: number;
  z0: number;
  z1: number;
}

export function overFridgeSpace(p: {
  /** Writes a length with the document's unit (none: eighths of an inch). */
  fmt?: (m: number) => string;
  left: number;
  right: number;
  top: number;
  upperTop: number;
  side?: number;
  above?: number;
  beside: Beside[];
}): { error: string } | { x0: number; x1: number; width: number; z0: number; height: number; left: Beside | null; right: Beside | null };

export function frameOver(
  front: [number, number, number],
  x0: number,
  wall: number,
  depth: number,
  z0: number,
): { linear: number[][]; translation: [number, number, number] };
