/** Pixels the pointer must travel with a button down before a press is a drag, not a click:
 * a left click against a selection box (the Select tool), a right click against a pan (the
 * 3D view's menu, #107), and a click against a drag in the Outliner (#117). One number for
 * all of them. */
export const DRAG_PX = 4;

/** #75: Rectangle, Circle and Line draw from a press to a release, but a release closer
 * than this many pixels to its press is a click at the press: a hand that slips while
 * clicking places the point it pressed on and draws no tiny shape. It is past the 10 pixels
 * within which the inference engine snaps to a point (crates/inference, `point_px`), so a
 * release short of it could still have snapped back onto the point that was pressed. */
export const SLIP_PX = 12;
