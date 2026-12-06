// @ts-check
// The lines the Run and Opening tools say, as pure functions of what the tool knows, so each can be tested.
// `len` is a length already in the document's unit ("96 in", "2400 mm"), never a bare number.

/** What the Run and Opening tools say as they wait for a click, or for a length.
 * @param {{ walls: boolean, first: boolean, kindName: string, plural?: boolean, missed?: boolean, reach?: string }} o
 * `walls`: there is a wall to click on; `first`: the first click is made; `kindName`: what is being marked ("base run",
 * "door", "uppers"); `plural`: it is a plural, so the verb is "start"; `missed`: the last click was not near any wall; `reach`: how near, as a length. */
export function spanStatus(o) {
  if (!o.walls) return "Sketch a wall first (Room layout › Sketch the room).";
  if (o.missed) return nothingNear(o.reach ?? "");
  if (!o.first) return `Click on a wall where the ${o.kindName} ${o.plural ? "start" : "starts"}.`;
  return `Click where the ${o.kindName} ${o.plural ? "end" : "ends"}, or Tab, type its length, Enter. Esc starts over.`;
}

/** A click too far from every wall. @param {string} reach the distance, as a length */
export const nothingNear = (reach) => `Nothing near: click within ${reach} of a wall.`;

/** A door's, window's or walkway's top that was higher than the wall, now the wall's height. @param {string} height the wall's height, as a length */
export const topSetLine = (height) => `Top set to the wall's ${height}.`;
