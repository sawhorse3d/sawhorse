// @ts-check
// The one next step the Cabinet panel's status line ends with, by what the document holds. Pure:
// main.js reads the model and the project and says the result after its own note. Short (at most
// nine words), and said only when the state is clear: any other state says nothing.

/**
 * `cabinets` how many of ours are in the model, `hasProject` a project is stored, `room` what the
 * Room layout plugin's room holds ("none": no Room; "runs": a Room with runs; "bare": a Room
 * without runs), `selected` a cabinet is selected or was just generated (the panel is editing it).
 * @typedef {{ cabinets: number, hasProject: boolean, room: "none" | "runs" | "bare", selected: boolean }} NextState
 */

/** The next step as a sentence, or "" when there is none to say. @param {NextState} s */
export function nextStep(s) {
  if (s.cabinets === 0) return s.hasProject ? "" : "Next: Shop > Project setup.";
  if (s.room === "runs") return s.selected ? "Next: Room layout > Place a cabinet." : "";
  if (s.room === "none") return "Next: Cut list > Nesting.";
  // A room is drawn but no run is: the cabinet is on none.
  return "Next: Room layout, to place it on a run.";
}

/** A note with its next step after it (a note that is empty or has no step is as it was). @param {string} text @param {NextState} s */
export const withNext = (text, s) => {
  const step = nextStep(s);
  return step ? `${text} ${step}` : text;
};
