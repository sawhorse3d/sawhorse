// @ts-check
// The lines the Run and Opening tools say, as pure functions of what the tool knows, so each can be tested.
// `len` is a length already in the document's unit ("96 in", "2400 mm"), never a bare number.

/** What a tool says when there is no wall to click on. */
export const NO_WALL = "Click Wall in the Room panel first.";

/** What the Run and Opening tools say as they wait for a click, or for a length.
 * @param {{ walls: boolean, first: boolean, kindName: string, plural?: boolean, missed?: boolean, reach?: string }} o
 * `walls`: there is a wall to click on; `first`: the first click is made; `kindName`: what is being marked ("base run",
 * "door", "uppers"); `plural`: it is a plural, so the verb is "start"; `missed`: the last click was not near any wall; `reach`: how near, as a length. */
export function spanStatus(o) {
  if (!o.walls) return NO_WALL;
  if (o.missed) return nothingNear(o.reach ?? "");
  if (!o.first) return `Click on a wall where the ${o.kindName} ${o.plural ? "start" : "starts"}.`;
  return `Click where the ${o.kindName} ${o.plural ? "end" : "ends"}, or Tab, type its length, Enter. Esc starts over.`;
}

/** A click too far from every wall. @param {string} reach the distance, as a length */
export const nothingNear = (reach) => `Nothing near: click within ${reach} of a wall.`;

/** A door's, window's or walkway's top that was higher than the wall, now the wall's height. @param {string} height the wall's height, as a length */
export const topSetLine = (height) => `Top set to the wall's ${height}.`;

/** The panel's first line: what to do, or how many problems, or how many warnings are under it, or that all is well. @param {{ planned: boolean, errors: number, warnings?: number, placed: number, runs: number }} o */
export function roomStatus(o) {
  if (!o.planned) return "Click Wall, then click the room's inside corners.";
  if (o.errors) return `${o.errors} problem${o.errors === 1 ? "" : "s"} to fix before cutting.`;
  return o.placed ? `${o.warnings ? `${o.warnings} thing${o.warnings === 1 ? "" : "s"} to check.` : "No problems."} ${o.placed} cabinet${o.placed === 1 ? "" : "s"} on ${o.runs} run${o.runs === 1 ? "" : "s"}.` : "No cabinets placed yet.";
}

/** A door, window or walkway marked over another. @param {string} kind the one already there @param {string} wall its wall's number */
export const overlapLine = (kind, wall) => `That overlaps the ${kind} on wall ${wall}: start past it, or make it narrower.`;

/** A typed length longer than the wall has left. @param {string} left as a length @param {string} wall @param {string} what "run", "door"... */
export const onlyLeftLine = (left, wall, what) => `Only ${left} of wall ${wall} is left: the ${what} stops at the wall's end.`;

/** A carried cabinet that would not stand where the cursor is: past a run's end, or in another cabinet. @param {string} name @param {string} why as `whyNot` says it */
export const placeNo = (name, why) => `${name} would ${why.startsWith("past ") ? "stick " : "be "}${why}: move it along the run.`;

/** No run has the room for a cabinet. @param {string} width @param {string} name */
export const noRoomLine = (width, name) => `No run has ${width} free for ${name}: make it narrower, or add a run that long.`;

/** The button for one cabinet on no run, at the top of the Room panel. @param {string} name the cabinet's name without its label */
export const placeLabel = (name) => `Place ${name}`;

/** A cabinet is on no run, and there is no wall to put it against. */
export const NO_WALL_TO_PLACE = "Draw a wall first: a cabinet is placed against one.";

/** The note after the buttons for the cabinets on no run, when there are more than the buttons show. @param {number} n how many more */
export const placeMore = (n) => `${n} more in Cabinets, below.`;

/** The last words of the status after a run is drawn: what to do next. Its block at the top of the panel asks what to fill it with. @param {boolean} [several] more than one run was drawn */
export const afterRun = (several = false) => (several ? "Pick one in Runs to fill it from the top of this panel." : "Fill it from the top of the Room panel, or leave it empty.");

/** What "Add uppers over the base runs" made, said as it is made: each run with its length, then the sizes they were given (the
 * panel's "New run: Uppers" ones, which are not on screen while another kind is picked), then what to do next.
 * @param {{ id: string, length: string }[]} runs @param {{ depth: string, height: string, bottom: string }} sizes each written with its unit */
export const uppersMadeLine = (runs, sizes) =>
  `Uppers ${runs.map((r) => `${r.id} ${r.length}`).join(", ")}: ${sizes.depth} deep, ${sizes.height} high, bottoms ${sizes.bottom} above the floor. ${afterRun(runs.length > 1)}`;
