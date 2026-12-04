export interface NextState {
  cabinets: number;
  hasProject: boolean;
  room: "none" | "runs" | "bare";
  selected: boolean;
}
export function nextStep(s: NextState): string;
export function withNext(text: string, s: NextState): string;
