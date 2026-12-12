// @ts-check
// Frameless cabinets for a CNC router. Sizes are metres inside; hardware tables are in
// millimetres because that is how Blum publishes them.
//
// Joinery is the blind ("hidden") dado: each rail sits in a groove that stops short of the
// side's front edge, and the rail's front corners are notched to clear the solid strip the
// groove stops at. The notch runs one bit diameter and 1/32 in past the stop, so the round end the
// router leaves in the groove never meets the rail's square shoulder, and the round inside
// corner the router leaves in the notch never meets the side. The back sits in grooves in
// the sides, the top and the bottom; drawer bottoms slide into grooves in the drawer sides
// and sub-front, under the drawer back.
//
// Hardware is Blum: CLIP top cup hinges on System 32 mounting plates, and TANDEM 563H or
// MOVENTO 763H undermount runners, sized and drilled from Blum's own tables (RUNNERS). Pulls
// are two through holes, placed as asked, or a finger notch in a drawer front. Every hole is
// listed in `rows`, with whether the router drills it or a jig must (an edge bore).
//
// The parts are built in place (left side, right side, ...), so a part that is the mirror of
// another is its own part with its own holes, and the DXF draws it from the face it is cut on.
import { matchFronts } from "./match.js";
import { partMesh } from "./mesh.js";
import { blindIssue, blindLayout, blindOn, blindRows, blindStile } from "./blind.js";
import { normalizeTrim, trimDefaults } from "./trimsizes.js";
import { hasBoxes, hasDoors, hasFaces, hasShelves, normalizeSections, sectionDefaults, sectionLayout, sectionsIssue, sectionsText } from "./sections.js";
import { apronDefaults, apronDoorTop, apronIssue, apronLayout, apronOn, apronRows, normalizeApron } from "./sinkbase.js";
import { trayPlan } from "./trays.js";
import { cleanName } from "./project.js";

const IN = 0.0254;
const MM = 0.001;

/** @typedef {"shelves" | "doors" | "drawers" | "mixed" | "trash" | "sections"} Layout */
/** @typedef {"auto" | "one" | "two"} DoorCount */
/** @typedef {"left" | "right"} HingeSide */
/** @typedef {"none" | "top" | "both"} Nailers */
/** @typedef {"one" | "side" | "deep"} TrashBins */
/** @typedef {"rv35" | "rv50" | "rv27" | "custom"} Bin */
/** A trash pull-out built here (a Blum-runner tray with a bin frame), or a bought unit that screws
 * to the cabinet's floor and carries the front (TRASH_KITS). @typedef {"built" | "rv-4vlwcsc" | "rv-4wcsc"} TrashUnit */
/** @typedef {"overlay" | "inset"} Front */
/** @typedef {"toekick" | "none"} Base */
/** @typedef {"tandem" | "movento"} Slides */
/** @typedef {"full" | "stretchers"} Top */
/** Fixed shelves glued in dados, loose ones on pins, or loose ones in slots: dados open at the front and stopped short of the back, a row of them up the sides. @typedef {"fixed" | "adjustable" | "slots"} ShelfType */
/** @typedef {"equal" | "graduated"} DrawerFronts */
/** @typedef {"vertical" | "horizontal"} Run */
/** @typedef {"vertical" | "any"} SideGrain */
/** @typedef {"any" | "length"} HiddenGrain */
/** The cut list's grain: along a part's length or width, or none (it may turn on the sheet).
 * @typedef {"length" | "width" | "none"} Grain */
/** @typedef {"groove" | "butt"} BackMount */
/** Where the sides' rail dados end: stopped short of the front, or running out of it. @typedef {"stopped" | "through"} DadoEnd */
/** What holds the carcass's rails to the sides when there are no blind dados: nothing drilled
 * (butt joints), 8 mm dowels, or Confirmat screws. @typedef {"none" | "dowels" | "confirmat"} Fastener */
/** Shelf-pin rows: a band around each shelf, or the full height on Blum Process 32's grid.
 * @typedef {"shelves" | "full"} LineBoring */
/** @typedef {"center" | "top" | "notch" | "none"} DrawerPull */
/** @typedef {"vertical" | "horizontal" | "none"} DoorPull */
/** @typedef {"top" | "bottom"} DoorPullFrom */
/** Blum CLIP top hinges with BLUMOTION, self-closing or free swing with TIP-ON.
 * @typedef {"soft" | "self" | "push"} HingeClose */
/** A band's thickness: one REHAU sells (0.018 in, 1, 2, 3 mm), or measured and typed.
 * @typedef {"0.018in" | "1" | "2" | "3" | "custom"} BandSize */
/** Which band a kind of part takes: none, or band 1 to 3 of the list. @typedef {"none" | "1" | "2" | "3"} BandPick */
/**
 * @typedef {{
 *   name: string,
 *   width: number, height: number, depth: number,
 *   thickness: number, frontThickness: number, drawerThickness: number, backThickness: number,
 *   layout: Layout, shelves: number, shelfType: ShelfType, slotStep?: number, drawers: number, drawerFronts: DrawerFronts, drawerFront: number,
 *   top: Top, stretcher: number,
 *   grainDoors: Run, grainFronts: Run, grainSides: SideGrain, grainHidden: HiddenGrain, grainMatch: boolean,
 *   base: Base, toeKick: number, toeSetback: number,
 *   back: boolean, backMount: BackMount, backInset: number, backGrooveDepth: number, wideGroove?: boolean, shopStep?: number,
 *   front: Front, gap: number,
 *   dados: boolean, dadoDepth: number, dadoStop: number, dadoEnd: DadoEnd, fit: number, bit: number,
 *   fastener: Fastener, confirmatLength: number, lineBoring: LineBoring,
 *   slides: Slides, catalog: Catalog, runner: number,
 *   hardware: boolean, hingeInset: number, cupDistance: number, hingeClose: HingeClose,
 *   drawerPull: DrawerPull, drawerPullFromTop: number, pullSpacing: number, notchWidth: number, notchDepth: number,
 *   doorPull: DoorPull, doorPullFrom: DoorPullFrom, doorPullEnd: number, doorPullEdge: number, doorPullSpacing: number,
 *   pullHole: number, drawerTwoAt: number,
 *   doors: DoorCount, hingeSide: HingeSide, nailers: Nailers, nailerHeight: number,
 *   trashBins: TrashBins, trashUnit: TrashUnit, bin: Bin, binWidth: number, binLength: number, binHeight: number, trayHeight: number,
 *   band: boolean, bandCount: number,
 *   band1Size: BandSize, band1Thick: number, band1Name: string, band1Width: number,
 *   band2Size: BandSize, band2Thick: number, band2Name: string, band2Width: number,
 *   band3Size: BandSize, band3Thick: number, band3Name: string, band3Width: number,
 *   bandFronts: BandPick, bandCarcass: BandPick, bandShelves: BandPick,
 *   bandPremill: number, bandWasteEnd: number,
 *   stock: string,
 *   doorThickness: number, doorStock: string,
 * } & import("./trimsizes.js").TrimSizes & import("./sinkbase.js").ApronSizes & import("./sections.js").SectionSizes} Sizes
 */
/** @typedef {import("./mesh.js").Prism} Prism */
/** @typedef {import("./mesh.js").Hole} Hole */
/** @typedef {[number, number, number]} V3 */
/**
 * @typedef {{
 *   name: string,
 *   material: string,
 *   blank: V3,
 *   copies: { at: V3, name?: string }[],
 *   mesh: import("./mesh.js").Mesh,
 *   grain: Grain,
 *   bom?: BomItem[],
 *   finished?: V3,
 *   offset?: V3,
 *   bands?: PartBand[],
 *   together?: { key: string, index: number, stack: "along" | "across" },
 * }} Part
 * A banded part (edge banding on) also says what it is when banded: `blank` is then the cut size
 * (what the mesh and the DXF draw), `finished` the size designed (blank plus bands, less any
 * edgebander pre-mill), `offset` how far the blank's corner sits inside the finished part's (each
 * copy's `at` is the blank's corner), and `bands` its banded edges. Unbanded parts carry none.
 */
/** One banded edge of a part: which edge (the part's front edge, or a front's left, right,
 * bottom or top edge, as it stands in the cabinet), the band (1 to 3, its thickness, width and
 * name), and the edge's banded length, finished, from `span[0]` to `span[1]` along it (a notch at
 * an end shortens it: a rail's tongues, a side's toe kick).
 * `run` is the edge's whole length, notches and all: an edgebander runs the band across a notch at
 * an end and it is trimmed off by hand at the notch's inside corner, so the band bought is the run.
 * @typedef {{ edge: EdgeName, band: number, thickness: number, width: number, name: string, length: number, span: [number, number], run: number }} PartBand */
/** @typedef {"front" | "left" | "right" | "bottom" | "top"} EdgeName */
/** What is bought for each copy of a part beyond its wood, for the shopping list: the kernel's
 * part attribute `bom` (docs/format.md), sent with `set_bom`. Part numbers only where this
 * file already has them (the runner tables, the locking devices).
 * @typedef {{ item: string, sku?: string, qty: number, unit: "each" | "pair" | "m", once?: boolean }} BomItem */

/**
 * Blum runners (millimetres). Two catalogues: Blum Inc.'s (US, inch lengths) and Blum's
 * European one (metric lengths), as a shop buys them.
 * - US: TANDEM plus BLUMOTION 563H (2021 catalog pp. 11-15) and MOVENTO 763H (2026 catalog
 *   pp. 9-13). The box is the runner's length; screws at 37 then Blum's A and B.
 * - Europe: TANDEM 560H (TD-127/3, EN 07.23, pp. 3, 5, 24) and MOVENTO 760H (TD-132/1, EN
 *   06.22, pp. 3, 5, 13). TD-132/1 prints the 760H runners as 760H…1S; Blum's catalogues
 *   (2024/2025 p. 412, 2027/2028 p. 420) list them as 760H…0S, the numbers to order. The box is NL - 10; the least inside depth NL + 3; Blum gives the
 *   underside of the drawer bottom at least 27.5 (TANDEM) or 28.5 (MOVENTO) above the
 *   opening, so with the 13 mm recess the box sits 14.5 or 15.5 up.
 * `minDepth` is the least inside cabinet depth; `screws` the System 32 screw holes from the
 * cabinet front (frameless, overlay); `screwHeight` the screw row above the opening's bottom.
 * @typedef {{ nl: number, part: string, minDepth: number, screws: number[] }} RunnerLength
 * @typedef {{ name: string, lengths: RunnerLength[], screwHeight: number, bottomClearance: number, heightDeduct: number,
 *   boxShort: number, minSide: number, maxSide: number, sides: string, rearNotch: number, thinShift: number, lock: string, extra?: string }} Runner
 * @typedef {"us" | "eu"} Catalog
 */
/** @param {number} nl @param {string} part @param {number} minDepth @param {number[]} screws @returns {RunnerLength} */
const runnerLen = (nl, part, minDepth, screws) => ({ nl, part, minDepth, screws });
const T51_1901 = "T51.1901 R/L locking devices: two 2.5 mm pilot holes each, 10 mm deep at 75 degrees, with the T65.1600.01 template";
const T51_7601 = "T51.7601 R/L locking devices: two 2.5 mm pilot holes each, 10 mm deep at 75 degrees, with the T65.1600.01 template";
// Blum Europe: the 560H's own locking device (TD-127/3 p. 3) and the 760H's (TD-132/1 p. 3), each
// placed with drilling template T65.1000.02 (TD-127/3 p. 5, TD-132/1 p. 5). Blum's pages there
// give no pilot-hole size, so none is given here: the template marks them.
const T51_1700_EU = "T51.1700.04 R/L locking devices, placed with Blum's T65.1000.02 drilling template";
const T51_7601_EU = "T51.7601 R/L locking devices, placed with Blum's T65.1000.02 drilling template";
/** @type {Record<Slides, Runner>} Blum Inc. (US). */
export const RUNNERS = {
  tandem: {
    name: "Blum TANDEM 563H",
    lengths: [
      runnerLen(229, "563H2290B10", 266, [37, 133, 229]),
      runnerLen(305, "563H3050B", 328, [37, 165, 261]),
      runnerLen(381, "563H3810B", 404, [37, 165, 357]),
      runnerLen(457, "563H4570B", 480, [37, 261, 453]),
      runnerLen(533, "563H5330B", 557, [37, 261, 517]),
    ],
    screwHeight: 37,
    // Blum's TANDEM plus BLUMOTION 563H specifications (Blum Inc., (c) 2017, printed p. 15; docs/research/dado-vs-dowel-sources.md section 2):
    // "Bottom clearance 14 (9/16")" and "Maximum drawer height = opening minus 21 (13/16")".
    bottomClearance: 14,
    heightDeduct: 21,
    boxShort: 0,
    // Blum's text says "13 (1/2") to 16 (5/8") drawer thickness" (p. 14) and its deduction table goes
    // down to 12 (15/32") (p. 15). The 11.5 is Sawhorse's own extension, to let 15/32 in plywood in:
    // a starting value, not Blum's figure. Blum's maximum is 16 (p. 15); the 16.2 is Sawhorse's too.
    minSide: 11.5,
    maxSide: 16.2,
    sides: "12 to 16 mm (15/32 to 5/8 in)",
    // A notched back's notch, 35 wide x 13 high (catalog p. 11). Not cut here: the back sits on
    // the bottom, Blum's "no notching" option.
    rearNotch: 35,
    thinShift: 0,
    lock: T51_1901,
  },
  movento: {
    name: "Blum MOVENTO 763H",
    lengths: [
      runnerLen(305, "763H3050S", 328, [37, 165, 261]),
      runnerLen(381, "763H3810S", 404, [37, 165, 357]),
      runnerLen(457, "763H4570S", 480, [37, 261, 453]),
      runnerLen(533, "763H5330S", 557, [37, 261, 517]),
    ],
    screwHeight: 38,
    bottomClearance: 16,
    heightDeduct: 23,
    boxShort: 0,
    minSide: 11.5,
    maxSide: 16.2,
    sides: "12 to 16 mm (15/32 to 5/8 in)",
    rearNotch: 50,
    // "If using 15/32 or 1/2 drawer thickness without T59.K010M, subtract 3 from setback and
    // screw locations" (2026 catalog p. 13). T59.K010M is for 12 and 13 mm sub-fronts: the
    // box's front, here the drawer box stock.
    thinShift: 3,
    lock: T51_7601,
  },
};
/** @type {Record<Slides, Runner>} Blum (Europe): only the System 32 ("B") screw holes are drilled. */
export const RUNNERS_EU = {
  tandem: {
    name: "Blum TANDEM 560H",
    lengths: [
      runnerLen(250, "560H2500B", 253, [37, 69, 133]),
      runnerLen(270, "560H2700B", 273, [37, 69, 133]),
      runnerLen(300, "560H3000B", 303, [37, 69, 261]),
      runnerLen(320, "560H3200B", 323, [37, 69, 261]),
      runnerLen(350, "560H3500B", 353, [37, 69, 261]),
      runnerLen(380, "560H3800B", 383, [37, 69, 261]),
      runnerLen(400, "560H4000B", 403, [37, 69, 229]),
      runnerLen(420, "560H4200B", 423, [37, 69, 229]),
      runnerLen(450, "560H4500B", 453, [37, 69, 261]),
      runnerLen(480, "560H4800B", 483, [37, 69, 261]),
      runnerLen(500, "560H5000B", 503, [37, 69, 261]),
      runnerLen(520, "560H5200B", 523, [37, 69, 261]),
      runnerLen(550, "560H5500B", 553, [37, 69, 261]),
      runnerLen(600, "560H6000B", 603, [37, 69, 261, 325]),
    ],
    screwHeight: 37,
    bottomClearance: 14.5,
    heightDeduct: 21.5,
    boxShort: 10,
    minSide: 11,
    maxSide: 16.2,
    sides: "11 to 16 mm",
    rearNotch: 33,
    thinShift: 0,
    lock: T51_1700_EU,
    extra: "Blum's chipboard-only holes (4 x 15 mm screws, at 19 mm and as its drawing shows) are not drilled",
  },
  movento: {
    name: "Blum MOVENTO 760H",
    lengths: [
      runnerLen(250, "760H2500S", 253, [37, 69, 197]),
      runnerLen(270, "760H2700S", 273, [37, 69, 197]),
      runnerLen(300, "760H3000S", 303, [37, 69, 261]),
      runnerLen(320, "760H3200S", 323, [37, 69, 261]),
      runnerLen(350, "760H3500S", 353, [37, 69, 261]),
      runnerLen(380, "760H3800S", 383, [37, 69, 261, 293]),
      runnerLen(400, "760H4000S", 403, [37, 69, 261, 293]),
      runnerLen(420, "760H4200S", 423, [37, 69, 261, 293]),
      runnerLen(450, "760H4500S", 453, [37, 69, 261, 293]),
      runnerLen(480, "760H4800S", 483, [37, 69, 261, 293]),
      runnerLen(500, "760H5000S", 503, [37, 69, 261, 293]),
      runnerLen(520, "760H5200S", 523, [37, 69, 261, 293]),
      runnerLen(550, "760H5500S", 553, [37, 69, 261, 293]),
      runnerLen(600, "760H6000S", 603, [37, 69, 261, 293]),
    ],
    screwHeight: 38,
    bottomClearance: 15.5,
    heightDeduct: 22.5,
    boxShort: 10,
    minSide: 11,
    maxSide: 16.2,
    sides: "up to 16 mm",
    rearNotch: 75,
    thinShift: 0,
    lock: T51_7601_EU,
    extra: "The 18 mm front hole (a 4 x 15 mm chipboard screw will do) and Blum's chipboard-only holes are not drilled",
  },
};
/** The runner line for these sizes. @param {{ slides: Slides, catalog: Catalog }} s */
export const runnerLine = (s) => (s.catalog === "eu" ? RUNNERS_EU : RUNNERS)[s.slides];

/** Blum drawer rules shared by both runners (mm). Quoted from Blum's TANDEM plus BLUMOTION 563H
 * "Drawer and Cabinet Specifications" (Blum Inc., (c) 2017; docs/research/dado-vs-dowel-sources.md section 2). */
export const BLUM = {
  // "Inside drawer width must equal opening width minus 42 (1-21/32") for TANDEM to align and
  // function optimally." (BL-563H-SPEC p. 15, drawer box specifications, note).
  insideDeduct: 42,
  // "13 (1/2") ... Bottom recess" (p. 15, front view; a drawing label).
  bottomRecess: 13,
  // "Minimum inside drawer width 170 (6-11/16")" (p. 14).
  minInside: 170,
  // The rear hook holes: in the drawer BACK's rear face, one at each end, 7 from the inside
  // face of the drawer side and 11 above the 13 mm notch line (24 up from the bottom of the
  // box), 6 across and 10 deep (TANDEM catalog p. 11, MOVENTO p. 11).
  hookDia: 6,
  hookDepth: 10,
  hookIn: 7,
  hookUp: 24,
};
/** Blum 956.1201 surface adapter, factory gap behind the door. See docs/research/push-open.md.
 * @param {Sizes} s */
export const doorStandOff = (s) => s.hingeClose === "push" && s.front === "overlay" ? 2 * MM : 0;

/** CLIP top: a 35 mm cup 13 mm deep; its centre is 17.5 mm plus the boring distance (3 to 7,
 * Blum's default 4.5) from the hinge edge. System 32 mounting plates sit 37 mm back with their
 * two screws 32 apart. */
export const CUP = { dia: 35, depth: 13, radius: 17.5, minK: 3, maxK: 7, plateSetback: 37, plateSpacing: 32 };
/** CLIP top 110, straight arm, frameless (Blum Inc. hinge catalog (c) 2021 p. 12): overlay = 11 +
 * boring distance - plate height, on plates of 0, 3, 6 or 9 mm (4.5 is for face frames only);
 * the front screw moves the door 2 mm either way (hinge catalog (c) 2016 p. 10). */
const OVERLAY = { base: 11, plates: [0, 3, 6, 9], side: 2 };
/** Blum's minimum reveal (mm) between doors, by door thickness (columns) and boring distance
 * 3 to 7 (rows): CLIP top 110, hinge catalog (c) 2021 p. 12. Over 26 mm Blum asks for a trial. */
const REVEAL = { t: [16, 19, 22, 24, 26], b: [[0.5, 1.0, 1.8, 2.7, 4.3], [0.5, 1.0, 1.7, 2.5, 3.8], [0.5, 0.9, 1.7, 2.4, 3.4], [0.5, 0.9, 1.6, 2.3, 3.2], [0.5, 0.9, 1.6, 2.2, 3.0]] };
/** The reveal for door stock `t` and boring distance `k` (metres): the next thicker column and
 * the next smaller boring distance, so never under Blum's figure. @param {number} t @param {number} k */
const minReveal = (t, k) => {
  const col = REVEAL.t.findIndex((x) => t <= x * MM + 1e-9);
  const row = Math.max(0, Math.min(4, Math.floor(k / MM + 1e-6) - CUP.minK));
  return REVEAL.b[row][col < 0 ? REVEAL.t.length - 1 : col] * MM;
};
/** A pull's screw head (and the washer under it) behind the front: this far round the hole's centre. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const PULL_HEAD = 5 * MM;
/** A single door no wider than this: wider sags on its hinges. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const MAX_LEAF = 36 * IN;
/** A mounting plate's half height plus clearance: it must not sit across a rail or a shelf. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const PLATE_HALF = 26 * MM;
/** The least wood left between a drilled hole and a cut or an edge. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
export const WEB = 3 * MM;
const WEB_MM = 3;
/** System 32 screw holes for runners (5 mm, for Blum system screws). The 5 mm is Blum's system
 * screw 662.1150.HG (BL-563H-SPEC p. 14, "Components") and the "Ø 5 typ." row of Blum's Process 32
 * (BL-P32 p. 3). The 13 mm depth: no maker's figure was found; a starting value
 * (docs/research/dado-vs-dowel-sources.md sections 1 and 2). */
const SYS = { dia: 5, depth: 13 };
/** Hinge mounting plate holes: Blum draws them 5 mm, 11.5 deep, for the plate's pre-mounted
 * system screws (173L8100, 175L8100 ...; the 173L6100 family takes wood screws instead). */
export const PLATE_HOLE = { dia: 5, depth: 11.5 };
/** A rail's tongue stops this short of the bottom of its dado, so the shoulders close. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const RELIEF = 0.5 * MM;
/** Panels in grooves (backs, drawer bottoms) are this much smaller per edge than groove to groove. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const PANEL_GAP = (1 / 32) * IN;
/** Shelf slots: how far apart, bottom to bottom, as a new cabinet with slots starts. A starting value
 * (no maker's figure: a slot is a dado, and the spacing is the owner's choice), typed in the panel. @param {boolean} metric */
export const slotStepStart = (metric) => (metric ? 50 * MM : 2 * IN);
/** A shelf behind an inset door stops this far behind the door's back face: room for the
 * door's bumpers, so the door closes on the cabinet and not on the shelf. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const DOOR_ROOM = 3 * MM;
/** Shelf pin holes: 5 mm, 10 deep, on the System 32 grid (37 from the front, 32 apart). The 5, the
 * 37 and the 32 are Blum's Process 32 drawing ("Ø 5 typ.", "32 c. to c. typ.", "37"; BL-P32 p. 3,
 * docs/research/dado-vs-dowel-sources.md section 1). The 10 mm depth is derived from pin lengths (docs/research/joinery-sources.md
 * section 2); no maker's figure for it was found: a starting value. */
export const PIN = { dia: 5, depth: 10, setback: 37, pitch: 32 };
/** Pin holes stop this far from the bottom and top of the space they serve. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const PIN_END = 64 * MM;
/** Pin holes around each shelf's place: this many each side of it, 32 mm apart (+-64 mm). */
const PIN_REACH = 2;
/**
 * Full-height line boring: Blum's Process 32 drawing (BUS0126, rev. 4/12/04, p. 3) bores a 775 mm
 * (30 1/2 in) side with its first hole 56.5 mm below the top end and its last 46.5 mm above the
 * bottom end, "672 (22 holes)" between (21 x 32). Generalised here (Sawhorse's own reading, not
 * Blum's): the lowest hole is 46.5 mm above the bottom of the box (the bottom panel's underside:
 * the side's bottom end with no toe kick, the top of the toe-kick notch with one), as Blum
 * measures its hinge-plate holes from the bottom, then one every 32 mm up to the highest that is
 * at least 56.5 mm below the side's top end. A 775 mm side gives Blum's 22 holes exactly.
 */
export const LINE_BORE = { bottom: 46.5, top: 56.5 };
/**
 * Dowelled carcass joints, 8 mm dowels (docs/research/joinery-sources.md):
 * - Häfele America catalogue ch. 11 (2017), FC 11.124, the case-dowelling drawing: dowels 37 mm
 *   from the front edge and 37 mm from the back edge; "up to 18"": "Min. 3 dowels", "up to 24"":
 *   "Min. 4 dowels". Häfele gives no count deeper than 24 in, so a deeper joint is refused.
 * - AWS 2nd ed. (2014) sec. 10: a dowel joint "is often based on 1-1/4" (32 mm) spacing of
 *   dowels": the dowels between the front and back ones go on the 32 mm grid from the front one.
 * - Depths are those of ONE product: Häfele's 8 mm permanent assembly dowel (UK catalogue 2023,
 *   p. 7.96, drawing): 25 mm into the shelf's edge, 11 mm into the side panel's face, "for minimum
 *   wood thickness 18 mm". No maker's depth table for a plain 8 mm wood dowel was found.
 * `dia` and the depths are mm; `setback` and `pitch` mm; `upTo` inches, with the least count.
 */
export const DOWEL = { dia: 8, face: 11, edge: 25, setback: 37, pitch: 32, minStock: 18, upTo: /** @type {[number, number][]} */ ([[18, 3], [24, 4]]) };
/**
 * Confirmat (one-piece connector) screws, 7 mm, from the Häfele America catalogue ch. 11 (2017),
 * FC 11.160 to 11.162: a 5 mm pilot hole in the edge ("Drill hole: Ø5 mm"), a 7 mm "through-hole
 * for Confirmat shank" in the face piece, a 10 mm head; the self-countersinking type needs no
 * countersink ("Countersink is not necessary as the nibs countersink hole"). Häfele lists the
 * self-countersinking connector in 50 and 70 mm only (pointed tip, Pozi drive size 3, zinc-plated:
 * 264.44.190 and 264.44.194), so those are the lengths offered. Not found in any maker's document:
 * the pilot's depth, the distance from the edges, the spacing. The pilot's depth is left to the
 * screw maker's instructions, and the screws go where Häfele's dowels go (DOWEL), said as such.
 */
export const CONFIRMAT = {
  through: 7,
  pilot: 5,
  head: 10,
  lengths: /** @type {Record<string, { sku: string }>} */ ({ 50: { sku: "264.44.190" }, 70: { sku: "264.44.194" } }),
};
/** What the panel and the rows say of the Confirmat layout. */
export const CONFIRMAT_LAYOUT = "Häfele's dowel layout; no confirmat spacing was found in a maker's document";
/**
 * What the shopping list names for the hardware, from Blum's own catalogues (read 2026-11-14).
 * Only part numbers Blum prints are given; anything Blum does not number is named in words.
 * - Hinges, CLIP top 110°, screw-on: BLUMOTION (soft close) 71B3550, full overlay, straight arm,
 *   and 71B3750, inset, full-cranked; self-closing 71T3550 and 71T3750. Blum Inc. Concealed
 *   hinges (c) 2025 pp. 10 and 24; Blum catalogue 2024/2025 p. 76, 2027/2028 p. 70.
 * - Mounting plate, 0 mm, pre-mounted system screws, for the 5 x 11.5 mm holes drilled here:
 *   173L8100 (Concealed hinges (c) 2025 p. 48; Blum Inc. lists no 175L8100) and 175L8100 (Blum
 *   catalogue 2024/2025 p. 155, 2027/2028 p. 149). Blum's inset table is for a 0 mm plate too
 *   (Concealed hinges (c) 2025 p. 10).
 * - A screw-on hinge's cup is held to the door with screws: Blum Inc.'s 606N, #6 x 5/8 in
 *   (Concealed hinges (c) 2025 p. 86), or Blum Europe's 609.1700, 3.5 x 17 mm (catalogue
 *   2024/2025 p. 76; MD-029/3 gives the same size).
 * - Blum Inc.'s runner system screw 662.1150.HG, #6 x 11.5 mm, for 5 mm holes (TANDEM plus
 *   BLUMOTION (c) 2025 pp. 14, 34; MOVENTO (c) 2026 p. 12), and its locking-device screw 606N,
 *   #6 x 5/8 in, two per device (TANDEM plus BLUMOTION (c) 2025 p. 11).
 * - Drilling templates, one per shop: T65.1600.01 with its drill bits DB-2.5mm and DB-6mm
 *   (TANDEM plus BLUMOTION (c) 2025 pp. 11, 35) and T65.1000.02 (Blum catalogue 2024/2025 p. 682,
 *   2027/2028 p. 698; Blum Europe's page names no bits), each with tool set T65.9000.
 * - Blum sells no shelf pins.
 * The plate's part number is given only where this plugin drills its holes (overlay doors with
 * hardware holes on): for holes drilled by hand, or an inset door, the plate is named in words.
 * Blum Europe's runner screw: TD-127/3 p. 24 names system screw 661.1450.HG (6 x 14.5 mm) for
 * the 560H, but Blum gives no hole depth for it through a runner, and this plugin drills 5 x 13
 * mm holes, so it is left in words; so are Blum Europe's locking-device screws, which the pages
 * read do not name. Blum gives no pack sizes: everything is each or pair.
 */
const HARDWARE = {
  hinge: {
    soft: {
      overlay: { item: "Blum CLIP top BLUMOTION 110° hinge, full overlay, straight arm, screw-on", sku: "71B3550" },
      inset: { item: "Blum CLIP top BLUMOTION 110° hinge, inset, full-cranked, screw-on", sku: "71B3750" },
    },
    self: {
      overlay: { item: "Blum CLIP top 110° hinge, self-closing, full overlay, straight arm, screw-on", sku: "71T3550" },
      inset: { item: "Blum CLIP top 110° hinge, self-closing, inset, full-cranked, screw-on", sku: "71T3750" },
    },
  },
  plate: { item: "Blum CLIP mounting plate, 0 mm, pre-mounted system screws", us: "173L8100", eu: "175L8100" },
  // Two per hinge, one through each screw hole of the cup; Blum's pages read give the screw's
  // size, not the count.
  hingeScrew: {
    us: { item: "Blum wood screw, #6 x 5/8 in", sku: "606N" },
    eu: { item: "Blum chipboard screw, 3.5 x 17 mm, hinge cup to door", sku: "609.1700" },
    perHinge: 2,
  },
  runnerScrewUs: { item: "Blum system screw, #6 x 11.5 mm, runner to a 5 mm hole", sku: "662.1150.HG" },
  // The same 606N as the hinge screws: one row on the shopping list, with both parts named.
  lockScrewUs: { item: "Blum wood screw, #6 x 5/8 in", sku: "606N" },
  templates: {
    us: [
      { item: "Blum concealed runner template", sku: "T65.1600.01" },
      { item: "Blum drill bit, 2.5 mm, for the runner template", sku: "DB-2.5mm" },
      { item: "Blum drill bit, 6 mm, for the runner template", sku: "DB-6mm" },
      { item: "Blum tool set for the runner template", sku: "T65.9000" },
    ],
    eu: [
      { item: "Blum drilling template for MOVENTO | TANDEM", sku: "T65.1000.02" },
      { item: "Blum tool set for the drilling template", sku: "T65.9000" },
    ],
  },
  shelfPin: "5 mm shelf pins",
};
/** A door wider than this is a pair. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const MAX_DOOR = 24 * IN;
/**
 * Waste bins that hang by their rim in a frame, from Rev-A-Shelf's own drawings (inches):
 * the rim, the height, how far the frame's top is below the rim's top, and the frame's
 * "MINIMUM OPENING" ("CUT OUT DIMENSIONS", at the top of the frame). RV-1024 27 QUART, RV-35
 * 35 QUART and RV-50 50 QUART WASTE CAN customer drawings. Other makers' bins differ (Knape &
 * Vogt's 35 qt is 9 3/16 in deep at the rim, Rev-A-Shelf's 10.46): measure those.
 * @type {Record<Exclude<Bin, "custom">, { label: string, rim: [number, number], height: number, drop: number, cut: [number, number] }>}
 */
export const BINS = {
  rv35: { label: "Rev-A-Shelf 35 qt (RV-35)", rim: [14.21, 10.46], height: 17.85, drop: 1.63, cut: [13.16, 9.56] },
  rv50: { label: "Rev-A-Shelf 50 qt (RV-50)", rim: [14.75, 10.67], height: 21.75, drop: 1.75, cut: [13.59, 9.8] },
  rv27: { label: "Rev-A-Shelf 27 qt (RV-1024)", rim: [10.96, 10.96], height: 17.75, drop: 1.8, cut: [10.1, 10.1] },
};
/**
 * Bought trash pull-outs: a frame that screws to the cabinet's floor, on its own soft-close
 * slides, with brackets for the front (the "DM", door mount, in the part number). The cabinet
 * is a plain box with one full-height front: no drawer box, no runners, nothing drilled in the
 * sides for it. Inches, from the retailers' spec tables (Rev-A-Shelf's own page was not
 * reachable): the least frameless opening (inside the box) and the unit's own size. Sources
 * quoted in docs/research/hardware-sources.md.
 * - `open`: the least opening, frameless (W&W Hardware: 11-3/4 in frameless, 11-1/2 face frame;
 *   Ferguson and Woodworker Express: 21-3/4 deep, 24 high).
 * - `widest`: the widest opening the maker lists it for (Ferguson: 11-1/2 to 15 in), a check;
 *   null when no read page gives one.
 * @type {Record<Exclude<TrashUnit, "built">, { label: string, sku: string, item: string, open: { width: number, depth: number, height: number }, widest: number | null, unit: [number, number, number] }>}
 */
export const TRASH_KITS = {
  "rv-4vlwcsc": {
    label: "Rev-A-Shelf 4VLWCSC-1550DM-1",
    sku: "4VLWCSC-1550DM-1",
    item: "Rev-A-Shelf Value Line bottom-mount pull-out: one 50 qt bin, soft-close slides, door-mount brackets",
    open: { width: 11.75, depth: 21.75, height: 24 },
    widest: 15,
    unit: [11.5, 21.5, 23 + 17 / 32],
  },
  // The full line (Blum slides), not the Value Line: a 12 in opening. BeyondStyle's listing (read):
  // "Minimum Cabinet Opening for a face frame/ frameless cabinet is 12"W x 22.125"D x 23.625"H";
  // the unit "12"W x 22.03"D x 23.38"H". No widest opening was found.
  "rv-4wcsc": {
    label: "Rev-A-Shelf 4WCSC-1550DM-1",
    sku: "4WCSC-1550DM-1",
    item: "Rev-A-Shelf bottom-mount pull-out: one 50 qt bin, Blum soft-close slides, door-mount brackets",
    open: { width: 12, depth: 22.125, height: 23.625 },
    widest: null,
    unit: [12, 22.03, 23.38],
  },
};
/** A cutout is the bin's minimum opening plus this all round (a rim overhangs it by about 0.45 in). A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const CUT_CLEAR = (1 / 32) * IN;
/** A hanging bin's bottom clears the tray floor by this. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const BIN_FLOOR = 0.25 * IN;

/** Room for fingers behind a finger notch: the sub-front is cut this far below the notch. A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const FINGER_ROOM = 25 * MM;

/**
 * Edge banding (docs/research/edge-banding-sources.md has every source, quoted).
 *
 * The rule is geometry, not a maker's: a part is designed at its finished size, and each banded
 * edge's blank is cut short by that band's thickness, so blank plus band comes out at the size
 * designed. No edgeband or machine maker's rule for deducting the band from the cut size was
 * found. Of the trade software read, OptiCut deducts the edging thickness "when working in net
 * dimensions"; Mozaik's help says to set the band to 0 mm when the bander pre-mills it, "to
 * ensure Mozaik is not deducting anything"; Promob's worked example subtracts the band; Microvellum
 * offers pre-mill modes. Every cut (holes, dados, notches) stays where it is in the finished part:
 * Blum gives the cup's boring distance from the door's edge, and the plates and runner screws
 * 37 mm from the side's front edge; with a band on, that edge is the band's face. On the blank
 * each cut is then the band's thickness nearer the raw edge, and the planner's 3 mm of wood (WEB)
 * is kept to that raw edge (after any pre-mill).
 *
 * - Thicknesses: REHAU's stock sizes, .018 in (0.457 mm), 1 mm, 2 mm and 3 mm, in 15/16 in among
 *   other widths (REHAU edgeband technical data, p. 2); Ostermann's standard widths include 23 mm.
 *   Measure your band with calipers: REHAU's tolerance is +-0.10 to +-0.15 mm.
 * - Which edges (AWI/AWMAC/WI Architectural Woodwork Standards, 2009, sec. 10): frameless
 *   "TYPE A" cabinets band the front edges of the body; the "visible front edges of stretchers,
 *   ends, divisions, tops, bottoms, shelves, and nailers" are exposed; "the three non-visible
 *   edges of adjustable shelves" are concealed. Nailers are not banded here: they sit behind the
 *   back, at the rear edge, and show no front edge. Doors and drawer fronts: one owner's spec
 *   (University of Maryland, section 123200) bands "all exposed edges", 3 mm PVC at doors and
 *   drawer fronts and 1 mm elsewhere: one spec, not a standard.
 * - Waste: Microvellum's edgeband report adds 1 in per banded side, then 5%: a software default,
 *   not a standard. Each part carries the 1 in per banded side (the end trim, per edge); the 5% is
 *   the shopping list's banding overage, applied once to the total.
 * - Pre-mill: an edgebander's jointing cutter takes 0 to 3 mm off the edge before the band goes
 *   on (Felder tempora F1000 0-3, SCM olimpic K360 up to 3); the blank is cut that much larger.
 *   An iron-on band takes none.
 */
export const BAND = {
  /** The thicknesses offered, mm, with what the select says. */
  sizes: /** @type {[Exclude<BandSize, "custom">, number, string][]} */ ([
    // REHAU prints the thin band as .018 in, not in millimetres: 0.4572 mm.
    ["0.018in", 0.018 * 25.4, "0.018 in (0.457 mm)"],
    ["1", 1, "1 mm"],
    ["2", 2, "2 mm"],
    ["3", 3, "3 mm"],
  ]),
  /** A typed thickness: at least this... (Sawhorse's limit, not a sourced rule) */
  minThick: 0.1 * MM,
  /** ... and at most 1/4 in: Sawhorse's limit, not a sourced rule (thicker is solid-wood edging). */
  maxThick: 0.25 * IN,
  /** The widest band: 4 in (Ostermann cuts edging to any width from 12 to 100 mm). */
  maxWidth: 4 * IN,
  /** The deepest edgebander pre-mill (Felder tempora F1000, SCM olimpic K360). */
  maxPremill: 3 * MM,
  /** A waste allowance per banded side of at most a foot. */
  maxWasteEnd: 12 * IN,
  /** The longest name a band may have. */
  maxName: 40,
  /** Microvellum's default waste per banded side: 1 in. (Its 5% is the shopping list's overage.) */
  wasteEnd: 1 * IN,
};
/** Where each edge is on a part's blank: its axis, and the low (0) or high (1) end of it. Fronts
 * are [width, thickness, height]; sides [thickness, depth, height]; rails and shelves
 * [length, depth, thickness]: a front edge is low on the depth.
 * @type {Record<EdgeName, [0 | 1 | 2, 0 | 1]>} */
export const EDGE_AXES = { front: [1, 0], left: [0, 0], right: [0, 1], bottom: [2, 0], top: [2, 1] };
/** What a banded edge with a notch at an end asks of you. */
export const END_NOTCH = "The edge has a notch at its end (the toe kick, or the tongues): on an edgebander the band runs across the notch; trim it off by hand at the notch's inside corner (the band counted is the edge's whole run)";
/** The four edges of a door or drawer front. @type {EdgeName[]} */
const FRONT_EDGES = ["left", "right", "bottom", "top"];
/** Parts that move: a band on a front is never "against" them, nor theirs against the carcass. */
// The blind panel is fixed, but it stands in front of the carcass like a door, a gap off it: no
// band of the carcass is against it, nor its against the carcass.
const MOVING = new Set(["Door", "Left door", "Right door", "Drawer front", "Blind panel"]);

const rgba = (/** @type {number[]} */ c) => /** @type {[number, number, number, number]} */ (c);
export const MATERIALS = {
  carcass: { name: "Cabinet plywood", color: rgba([214, 186, 140, 255]) },
  back: { name: "Back plywood", color: rgba([196, 170, 128, 255]) },
  box: { name: "Drawer box plywood", color: rgba([226, 204, 160, 255]) },
  doors: { name: "Door plywood", color: rgba([180, 150, 110, 255]) },
  drawerFronts: { name: "Drawer front plywood", color: rgba([170, 140, 100, 255]) },
};

/** The span past which a 3/4 in plywood shelf is advised a support: 36 in (914.4 mm), where AWS's L/144 sag is 1/4 in (design-tips-sources.md). */
const SHELF_SPAN = 36 * IN;

/** The three carcass-class sheets, which a cabinet's `stock` names (a project sheet). */
const STOCKED = /** @type {const} */ (["carcass", "doors", "drawerFronts"]);

/**
 * The material of a carcass-class part: today's, or, when the cabinet names a sheet (`stock`),
 * today's name with " · <stock>" after it (same colour). The one place that names them: every part
 * made of the carcass, door or drawer front plywood gets its material from here.
 * The doors' and drawer fronts' take `doorStock` (their own sheet) when it is set, else `stock`.
 * @param {"carcass" | "doors" | "drawerFronts"} kind @param {string | undefined} stock @param {string} [doorStock]
 * @returns {{ name: string, color: [number, number, number, number] }}
 */
export function stockMaterial(kind, stock, doorStock) {
  const m = MATERIALS[kind];
  const sheet = kind === "carcass" ? stock : doorStock || stock;
  return sheet ? { name: `${m.name} · ${sheet}`, color: m.color } : m;
}

/** Every material a cabinet's batch defines (when the model lacks it): the five of MATERIALS, with
 * the three carcass-class ones named by the cabinet's `stock` (the doors' and drawer fronts' by `doorStock` when set).
 * @param {string | undefined} stock @param {string} [doorStock] */
export function materialsFor(stock, doorStock) {
  return Object.entries(MATERIALS).map(([k, m]) => (STOCKED.includes(/** @type {never} */ (k)) ? stockMaterial(/** @type {"carcass" | "doors" | "drawerFronts"} */ (k), stock, doorStock) : m));
}

/**
 * Starting points, as on a cabinet shop's order form: each sets the style and the usual sizes,
 * and leaves the stock, joinery and hardware (but the hinges' inset) as they were. Inches, then millimetres.
 * @typedef {{ id: string, label: string, name: string, layout: Layout, shelves: number, drawers: number, base: Base,
 *   in: [number, number, number], mm: [number, number, number], doorPullFrom?: DoorPullFrom, doorPullEnd?: [number, number],
 *   nailers?: Nailers, drawerPull?: DrawerPull, top?: Top, trashBins?: TrashBins, trashUnit?: TrashUnit, bin?: Bin, doors?: DoorCount, hingeInset?: [number, number], blind?: "left" | "right", apron?: "k6489" }} Preset
 * @type {Preset[]}
 */
export const PRESETS = [
  // Blum Inc. asks for the top and bottom hinges to be farther apart than the door is wide
  // (hinge catalog (c) 2016 p. 2): a 24 in (600 mm) base door's hinges go 3 in (80 mm) from its
  // ends, and a 600 mm wall door's 50 mm; a drawer over a door is a pair under the drawer.
  { id: "base", label: "Base · door and shelf", name: "Base", layout: "doors", shelves: 1, drawers: 0, base: "toekick", in: [24, 34.5, 23.25], mm: [600, 870, 560], doorPullFrom: "top", top: "stretchers", hingeInset: [3, 80] },
  // A wide base that runs into an inside corner; the neighbour stands round it. 42 in is a width
  // KraftMaid lists for a blind corner base (face frame); the rest is Sawhorse's own (blind.js).
  { id: "blind", label: "Blind corner base · door, blind right", name: "Blind base", layout: "doors", shelves: 1, drawers: 0, base: "toekick", in: [42, 34.5, 23.25], mm: [1000, 870, 560], doorPullFrom: "top", top: "stretchers", hingeInset: [3, 80], blind: "right" },
  { id: "drawers", label: "Drawer base · 3 drawers", name: "Drawer base", layout: "drawers", shelves: 0, drawers: 3, base: "toekick", in: [18, 34.5, 23.25], mm: [450, 870, 560], top: "stretchers" },
  { id: "sink", label: "Sink base · 2 doors, open top", name: "Sink base", layout: "doors", shelves: 0, drawers: 0, base: "toekick", in: [36, 34.5, 23.25], mm: [900, 870, 560], doorPullFrom: "top", top: "stretchers" },
  { id: "farmhouse", label: "Farmhouse sink base · apron shows", name: "Sink base", layout: "doors", shelves: 0, drawers: 0, base: "toekick", in: [36, 34.5, 23.25], mm: [920, 870, 590], doorPullFrom: "top", doorPullEnd: [3.25, 84], hingeInset: [1, 26], top: "stretchers", doors: "two", apron: "k6489" },
  { id: "mixed", label: "Base · drawer over 2 doors", name: "Base", layout: "mixed", shelves: 1, drawers: 1, base: "toekick", in: [24, 34.5, 23.25], mm: [600, 870, 560], doorPullFrom: "top", top: "stretchers", doors: "two" },
  // One bin: two Rev-A-Shelf bins need 27 in side by side, and front to back more depth than
  // a 21 in runner's box (their own double units ride 22 in slides).
  { id: "trash", label: "Trash pull-out · built here, Blum runners", name: "Trash", layout: "trash", shelves: 0, drawers: 1, base: "toekick", in: [18, 34.5, 23.25], mm: [450, 870, 560], drawerPull: "top", top: "stretchers", trashBins: "one", bin: "rv50" },
  // The slim trash base: Rev-A-Shelf's 4WCSC takes a 12 in opening, 22-1/8 in deep inside. The
  // least is 12 in plus both sides (13.504 on the owner's 0.752 in sheet), rounded up to a clean
  // 13 3/4 in at the owner's word: 12.25 inside on 3/4 in sides, 12.03 even with 0.86 in. 350 mm is
  // 314 inside on 18 mm. 24 in deep (the owner's): 23.28 inside on 23/32 in, 22.56 with an inset
  // front; 23 1/4 in would leave 21.81 with one. 610 mm: 592 inside, 574 inset.
  { id: "trash-kit", label: "Trash pull-out · slim, Rev-A-Shelf 4WCSC", name: "Trash", layout: "trash", shelves: 0, drawers: 1, base: "toekick", in: [13.75, 34.5, 24], mm: [350, 870, 610], drawerPull: "top", top: "stretchers", trashBins: "one", bin: "rv50", trashUnit: "rv-4wcsc" },
  { id: "wall", label: "Wall cabinet · doors, nailers", name: "Wall", layout: "doors", shelves: 2, drawers: 0, base: "none", in: [30, 30, 12], mm: [600, 720, 300], doorPullFrom: "bottom", doorPullEnd: [2.5, 64], nailers: "both", hingeInset: [3.5, 50] },
  { id: "tall", label: "Tall pantry · needs sheets over 4 ft", name: "Pantry", layout: "doors", shelves: 4, drawers: 0, base: "toekick", in: [24, 84, 23.25], mm: [600, 2100, 560], doorPullFrom: "bottom", doorPullEnd: [30, 760], nailers: "top" },
  { id: "pantry", label: "Pull-out pantry · trays below, shelves above", name: "Pantry", layout: "sections", shelves: 0, drawers: 0, base: "toekick", in: [24, 84, 23.25], mm: [600, 2100, 560], nailers: "top" },
  { id: "open", label: "Open shelves · no doors", name: "Shelves", layout: "shelves", shelves: 2, drawers: 0, base: "toekick", in: [30, 34.5, 12], mm: [600, 870, 300] },
];

/**
 * A starting point applied to the sizes: its style, sizes and name. The stock, joinery,
 * hardware, grain and CNC settings are kept. Whatever any starting point sets (the pulls'
 * place, the nailers, the drawer pull, the bins, the drawer count, the doors, the hinges'
 * inset) goes back to where a new
 * cabinet starts unless this one names it, so a base picked after a tall pantry does not keep
 * the pantry's pull 30 in up its door, nor one after a wall cabinet its nailers. The name
 * keeps its number ("Base 3" becomes "Sink base 3").
 * @param {Sizes} s @param {string} id @param {boolean} metric @returns {Sizes}
 */
export function applyPreset(s, id, metric) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return s;
  const d = defaults(metric);
  const [w, h, dp] = metric ? p.mm.map((v) => v * MM) : p.in.map((v) => v * IN);
  const n = /(\d+)$/.exec(s.name)?.[1] ?? "1";
  /** @type {Sizes} */
  const out = { ...s, name: `${p.name} ${n}`, layout: p.layout, shelves: p.shelves, drawers: p.drawers || d.drawers, base: p.base, width: w, height: h, depth: dp };
  out.doorPullFrom = p.doorPullFrom ?? d.doorPullFrom;
  out.doorPullEnd = p.doorPullEnd ? (metric ? p.doorPullEnd[1] * MM : p.doorPullEnd[0] * IN) : d.doorPullEnd;
  out.nailers = p.nailers ?? d.nailers;
  out.drawerPull = p.drawerPull ?? d.drawerPull;
  // A base cabinet's top is two stretchers under the countertop; a wall or tall cabinet's shows.
  out.top = p.top ?? "full";
  out.trashBins = p.trashBins ?? d.trashBins;
  out.trashUnit = p.trashUnit ?? d.trashUnit;
  out.bin = p.bin ?? d.bin;
  out.doors = p.doors ?? d.doors;
  out.hingeInset = p.hingeInset ? (metric ? p.hingeInset[1] * MM : p.hingeInset[0] * IN) : d.hingeInset;
  // A blind corner is part of a starting point too: every other one starts with none.
  out.blind = p.blind ?? "none";
  out.blindWidth = d.blindWidth;
  out.blindPanel = d.blindPanel;
  Object.assign(out, apronDefaults(), p.apron ? { apron: p.apron } : {}, sectionDefaults(metric));
  return out;
}

/**
 * A stock thickness exactly: "23/32 in" (to 1/64, else three decimals) or "18 mm". A
 * document's display precision would round 23/32 to 3/4, the very difference that matters.
 * @param {number} m @param {boolean} metric
 */
export function exactThickness(m, metric) {
  if (metric) return `${Math.round(m / MM * 100) / 100} mm`;
  const n = Math.round((m / IN) * 64);
  if (Math.abs(n / 64 - m / IN) > 1e-6) return `${(m / IN).toFixed(3)} in`;
  const whole = Math.floor(n / 64);
  let num = n % 64;
  let den = 64;
  while (num && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  return `${whole ? `${whole}${num ? " " : ""}` : ""}${num ? `${num}/${den}` : whole ? "" : "0"} in`;
}

/**
 * One line on what the cabinet comes to: its parts, the stocks they need and the cuts.
 * @param {Sizes} s @param {{ parts: Part[], rows: string[][], runner: RunnerLength | null, holes: number }} planned @param {boolean} metric
 */
export function summary(s, planned, metric) {
  void metric;
  const parts = planned.parts.reduce((n, p) => n + p.copies.length, 0);
  const thick = new Set(planned.parts.map((p) => Math.round(p.blank.reduce((a, b) => Math.min(a, b)) * 1e6))).size;
  const out = [`${parts} parts`, `${thick} ${thick === 1 ? "thickness" : "thicknesses"}`];
  if (planned.holes) out.push(`${planned.holes} holes`);
  if (planned.runner) out.push(`${runnerLine(s).name.replace(/^Blum /, "")} ${planned.runner.part}`);
  return out.join(" · ");
}

/** @param {string} system */
export const isMetric = (system) => system === "mm" || system === "cm" || system === "m";

/**
 * Edge banding as a new cabinet starts: off, so a cabinet is what it was before banding came.
 * Turned on, it follows the AWS rule (the front edges of the carcass and of adjustable shelves)
 * and bands doors and drawer fronts all round (one owner's spec: all exposed edges), all with one
 * 1 mm band: REHAU sells 1 mm in 15/16 in; Ostermann's standard widths include 23 mm. The waste is
 * Microvellum's default. A second and third band are there to pick (3 mm, the spec's for fronts,
 * and 2 mm), unused until chosen.
 * @param {number} width
 */
function bandDefaults(width) {
  return {
    band: false,
    bandCount: 1,
    band1Size: /** @type {BandSize} */ ("1"), band1Thick: 1 * MM, band1Name: "", band1Width: width,
    band2Size: /** @type {BandSize} */ ("3"), band2Thick: 3 * MM, band2Name: "", band2Width: width,
    band3Size: /** @type {BandSize} */ ("2"), band3Thick: 2 * MM, band3Name: "", band3Width: width,
    bandFronts: /** @type {BandPick} */ ("1"), bandCarcass: /** @type {BandPick} */ ("1"), bandShelves: /** @type {BandPick} */ ("1"),
    bandPremill: 0, bandWasteEnd: BAND.wasteEnd,
  };
}

/** Joinery as a new cabinet starts: blind dados (no fastener), pins around each shelf, and a 50 mm
 * Confirmat should Confirmat be picked. */
function joineryDefaults() {
  return { fastener: /** @type {Fastener} */ ("none"), confirmatLength: 50, lineBoring: /** @type {LineBoring} */ ("shelves") };
}

/** @param {boolean} metric @returns {Sizes} */
export function defaults(metric) {
  return metric
    ? {
        name: "Cabinet 1",
        // 870 with the toe kick: a 720 carcass on a 150 plinth, under a worktop at about 900.
        width: 600 * MM, height: 870 * MM, depth: 560 * MM,
        // Drawer fronts are door stock, so a drawer over a door is flush with it.
        thickness: 18 * MM, frontThickness: 18 * MM, drawerThickness: 12 * MM, backThickness: 6 * MM,
        layout: "shelves", shelves: 1, shelfType: "adjustable", drawers: 3, drawerFronts: "equal", drawerFront: 150 * MM,
        top: "full", stretcher: 100 * MM,
        grainDoors: "vertical", grainFronts: "horizontal", grainSides: "vertical", grainHidden: "any", grainMatch: false,
        base: "toekick", toeKick: 100 * MM, toeSetback: 75 * MM,
        back: true, backMount: "groove", backInset: 12 * MM, backGrooveDepth: 8 * MM,
        front: "overlay", gap: 3 * MM,
        // Laminated stock (melamine, laminate-faced) does not compress as raw plywood does: 0.4 mm (0.015 in) clearance.
        dados: true, dadoDepth: 6 * MM, dadoStop: 12 * MM, dadoEnd: "stopped", fit: 0.4 * MM, bit: 6 * MM,
        ...joineryDefaults(),
        slides: "tandem", catalog: "eu", runner: 0,
        hardware: true, hingeInset: 100 * MM, cupDistance: 5 * MM, hingeClose: "soft",
        drawerPull: "center", drawerPullFromTop: 38 * MM, pullSpacing: 96 * MM, notchWidth: 100 * MM, notchDepth: 25 * MM,
        doorPull: "vertical", doorPullFrom: "top", doorPullEnd: 64 * MM, doorPullEdge: 38 * MM, doorPullSpacing: 96 * MM,
        pullHole: 5 * MM, drawerTwoAt: 0,
        doors: "auto", hingeSide: "left", nailers: "none", nailerHeight: 75 * MM,
        // Placeholders (measure your bins): two 180 mm cutouts front to back fit the 457 mm runner
        // a 560 mm box takes.
        trashBins: "deep", trashUnit: "built", bin: "rv35", binWidth: 280 * MM, binLength: 180 * MM, binHeight: 430 * MM, trayHeight: 150 * MM,
        ...bandDefaults(23 * MM),
        ...trimDefaults(true),
        ...apronDefaults(),
        ...sectionDefaults(true),
        stock: "", doorThickness: 0, doorStock: "",
      }
    : {
        name: "Cabinet 1",
        // Starting values, here and in the metric block above, with no maker's or standard's figure found
        // (audit 2026-12-05): stretcher 4 in, backInset 1/2 in, gap 1/8 in, dadoDepth 1/4 in, dadoStop
        // 1/2 in, fit 0.015 in, hingeInset 3.5 in, the pull figures (drawerPullFromTop, pullSpacing,
        // notchWidth, notchDepth, doorPullEnd, doorPullEdge, doorPullSpacing), pullHole 3/16 in and
        // nailerHeight 3 in. cupDistance 5 mm is Sawhorse's own: Blum's default boring distance is 4.5
        // (see CUP).
        // "3/4" plywood is 23/32 in, "1/2" is 15/32, "1/4" is 7/32 (the stock library says the
        // same). Measure yours and type it in: every joint is cut to these numbers.
        // A frameless box 23 1/4 in deep is 24 in with its door; and its side and top share a 4 x 4 sheet.
        width: 24 * IN, height: 34.5 * IN, depth: 23.25 * IN,
        // Drawer fronts are door stock, so a drawer over a door is flush with it.
        thickness: (23 / 32) * IN, frontThickness: (23 / 32) * IN, drawerThickness: (15 / 32) * IN, backThickness: (7 / 32) * IN,
        layout: "shelves", shelves: 1, shelfType: "adjustable", drawers: 3, drawerFronts: "equal", drawerFront: 6 * IN,
        top: "full", stretcher: 4 * IN,
        grainDoors: "vertical", grainFronts: "horizontal", grainSides: "vertical", grainHidden: "any", grainMatch: false,
        base: "toekick", toeKick: 4 * IN, toeSetback: 3 * IN,
        back: true, backMount: "groove", backInset: 0.5 * IN, backGrooveDepth: (5 / 16) * IN,
        front: "overlay", gap: 0.125 * IN,
        dados: true, dadoDepth: 0.25 * IN, dadoStop: 0.5 * IN, dadoEnd: "stopped", fit: 0.015 * IN, bit: 0.25 * IN,
        ...joineryDefaults(),
        slides: "tandem", catalog: "us", runner: 0,
        hardware: true, hingeInset: 3.5 * IN, cupDistance: 5 * MM, hingeClose: "soft",
        drawerPull: "center", drawerPullFromTop: 1.5 * IN, pullSpacing: 3 * IN, notchWidth: 4 * IN, notchDepth: 1 * IN,
        doorPull: "vertical", doorPullFrom: "top", doorPullEnd: 2.5 * IN, doorPullEdge: 1.5 * IN, doorPullSpacing: 3 * IN,
        // 3/16 in: the usual drill for the 8-32 screws US pulls take.
        pullHole: (3 / 16) * IN, drawerTwoAt: 0,
        doors: "auto", hingeSide: "left", nailers: "none", nailerHeight: 3 * IN,
        // Bin cutouts are placeholders: measure your bins just under the lip.
        trashBins: "deep", trashUnit: "built", bin: "rv35", binWidth: 11 * IN, binLength: 8.5 * IN, binHeight: 17 * IN, trayHeight: 6 * IN,
        ...bandDefaults((15 / 16) * IN),
        ...trimDefaults(false),
        ...apronDefaults(),
        ...sectionDefaults(false),
        stock: "", doorThickness: 0, doorStock: "",
      };
}

/** @param {Partial<Sizes> & Record<string, unknown> | null | undefined} saved @param {boolean} metric @returns {Sizes} */
export function normalize(saved, metric) {
  const d = defaults(metric);
  const s = /** @type {Record<string, unknown>} */ (saved && typeof saved === "object" ? { ...d, ...saved } : d);
  const num = (/** @type {string} */ k) => {
    const v = s[k];
    return typeof v === "number" && Number.isFinite(v) ? v : /** @type {number} */ (/** @type {Record<string, unknown>} */ (d)[k]);
  };
  /** @template {string} T @param {string} k @param {readonly T[]} options @returns {T} */
  const pick = (k, options) => (options.includes(/** @type {T} */ (s[k])) ? /** @type {T} */ (s[k]) : /** @type {T} */ (/** @type {Record<string, unknown>} */ (d)[k]));
  // An older save had no base: a toe kick of 0 meant none.
  const oldNoKick = !!saved && !("base" in saved) && s.toeKick === 0;
  const base = s.base === "none" || oldNoKick ? "none" : "toekick";
  // An older save had one pull: "face" (two holes, centred) or "undermount" (an edge hole no
  // router can drill, now no pull).
  const oldPull = saved && !("drawerPull" in saved) && typeof s.pull === "string" ? (s.pull === "face" ? "center" : "none") : null;
  const name = typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 60) : d.name;
  const fastener = pick("fastener", /** @type {const} */ (["none", "dowels", "confirmat"]));
  return {
    name,
    width: num("width"),
    height: num("height"),
    depth: num("depth"),
    thickness: num("thickness"),
    frontThickness: num("frontThickness"),
    drawerThickness: num("drawerThickness"),
    backThickness: num("backThickness"),
    layout: pick("layout", /** @type {const} */ (["shelves", "doors", "drawers", "mixed", "trash", "sections"])),
    shelves: Math.round(num("shelves")),
    drawers: Math.round(num("drawers")),
    drawerFront: num("drawerFront"),
    base,
    toeKick: oldNoKick ? d.toeKick : num("toeKick"),
    toeSetback: num("toeSetback"),
    back: !!s.back,
    backMount: pick("backMount", /** @type {const} */ (["groove", "butt"])),
    backInset: num("backInset"),
    backGrooveDepth: num("backGrooveDepth"),
    // Only when on: a cabinet saved before the option keeps its record exactly.
    ...(s.wideGroove === true ? { wideGroove: true } : {}),
    ...(typeof s.shopStep === "number" && s.shopStep > 0 && s.shopStep <= SHOP_STEP_MAX + 1e-12 ? { shopStep: s.shopStep } : {}),
    front: pick("front", /** @type {const} */ (["overlay", "inset"])),
    gap: num("gap"),
    // Dowels or Confirmat screws replace the blind dados: never both.
    dados: !!s.dados && fastener === "none",
    dadoDepth: num("dadoDepth"),
    dadoStop: num("dadoStop"),
    dadoEnd: pick("dadoEnd", /** @type {const} */ (["stopped", "through"])),
    fit: num("fit"),
    bit: num("bit"),
    fastener,
    confirmatLength: Object.keys(CONFIRMAT.lengths).includes(String(s.confirmatLength)) ? Number(s.confirmatLength) : d.confirmatLength,
    lineBoring: pick("lineBoring", /** @type {const} */ (["shelves", "full"])),
    slides: pick("slides", /** @type {const} */ (["tandem", "movento"])),
    catalog: pick("catalog", /** @type {const} */ (["us", "eu"])),
    runner: Math.round(num("runner")),
    hardware: !!s.hardware,
    hingeInset: num("hingeInset"),
    cupDistance: num("cupDistance"),
    hingeClose: pick("hingeClose", /** @type {const} */ (["soft", "self", "push"])),
    drawerPull: oldPull ?? pick("drawerPull", /** @type {const} */ (["center", "top", "notch", "none"])),
    drawerPullFromTop: num("drawerPullFromTop"),
    pullSpacing: num("pullSpacing"),
    notchWidth: num("notchWidth"),
    notchDepth: num("notchDepth"),
    doorPull: pick("doorPull", /** @type {const} */ (["vertical", "horizontal", "none"])),
    doorPullFrom: pick("doorPullFrom", /** @type {const} */ (["top", "bottom"])),
    doorPullEnd: num("doorPullEnd"),
    doorPullEdge: num("doorPullEdge"),
    doorPullSpacing: num("doorPullSpacing"),
    pullHole: num("pullHole"),
    drawerTwoAt: num("drawerTwoAt"),
    doors: pick("doors", /** @type {const} */ (["auto", "one", "two"])),
    hingeSide: pick("hingeSide", /** @type {const} */ (["left", "right"])),
    nailers: pick("nailers", /** @type {const} */ (["none", "top", "both"])),
    nailerHeight: num("nailerHeight"),
    trashBins: pick("trashBins", /** @type {const} */ (["one", "side", "deep"])),
    trashUnit: pick("trashUnit", /** @type {const} */ (["built", "rv-4vlwcsc", "rv-4wcsc"])),
    bin: pick("bin", /** @type {const} */ (["rv35", "rv50", "rv27", "custom"])),
    shelfType: pick("shelfType", /** @type {const} */ (["fixed", "adjustable", "slots"])),
    // Only a cabinet with slots keeps their spacing: every other cabinet is stored as before.
    ...(s.shelfType === "slots" ? { slotStep: typeof s.slotStep === "number" && Number.isFinite(s.slotStep) ? s.slotStep : slotStepStart(metric) } : {}),
    drawerFronts: pick("drawerFronts", /** @type {const} */ (["equal", "graduated"])),
    top: pick("top", /** @type {const} */ (["full", "stretchers"])),
    stretcher: num("stretcher"),
    grainDoors: pick("grainDoors", /** @type {const} */ (["vertical", "horizontal"])),
    grainFronts: pick("grainFronts", /** @type {const} */ (["horizontal", "vertical"])),
    grainSides: pick("grainSides", /** @type {const} */ (["vertical", "any"])),
    grainHidden: pick("grainHidden", /** @type {const} */ (["any", "length"])),
    grainMatch: !!s.grainMatch,
    binWidth: num("binWidth"),
    binLength: num("binLength"),
    binHeight: num("binHeight"),
    trayHeight: num("trayHeight"),
    band: !!s.band,
    bandCount: Math.round(num("bandCount")),
    band1Size: pick("band1Size", BAND_SIZES),
    band1Thick: num("band1Thick"),
    band1Name: bandName(s.band1Name),
    band1Width: num("band1Width"),
    band2Size: pick("band2Size", BAND_SIZES),
    band2Thick: num("band2Thick"),
    band2Name: bandName(s.band2Name),
    band2Width: num("band2Width"),
    band3Size: pick("band3Size", BAND_SIZES),
    band3Thick: num("band3Thick"),
    band3Name: bandName(s.band3Name),
    band3Width: num("band3Width"),
    bandFronts: pick("bandFronts", /** @type {const} */ (["none", "1", "2", "3"])),
    bandCarcass: pick("bandCarcass", /** @type {const} */ (["none", "1", "2", "3"])),
    bandShelves: pick("bandShelves", /** @type {const} */ (["none", "1", "2", "3"])),
    bandPremill: num("bandPremill"),
    bandWasteEnd: num("bandWasteEnd"),
    // Row features (trimsizes.js): what covers its sides, an opening beside it, a toe-kick skin, its sink.
    ...normalizeTrim(s, d),
    ...normalizeApron(s),
    ...normalizeSections(s, metric),
    // The project sheet this cabinet is cut from, named in its materials: a bad name is none.
    stock: cleanName(s.stock) ?? "",
    // The doors' and drawer fronts' own sheet, when it is not the box's: its thickness (0 is the box's) and name.
    doorThickness: typeof s.doorThickness === "number" && Number.isFinite(s.doorThickness) && s.doorThickness >= 0 && s.doorThickness <= 2 * IN ? s.doorThickness : 0,
    doorStock: cleanName(s.doorStock) ?? "",
  };
}

/** The doors' (and the blind panel's) own thickness: their own sheet's when `doorThickness` is set,
 * else the carcass's. @param {{ thickness: number, doorThickness?: number }} s */
export function doorThick(s) {
  return /** @type {number} */ (s.doorThickness) > 0 ? /** @type {number} */ (s.doorThickness) : s.thickness;
}

const BAND_SIZES = /** @type {const} */ (["0.018in", "1", "2", "3", "custom"]);
/** A band's name or colour as typed: text without control characters, trimmed, at most 40
 * characters (it goes into the shopping list's item, which takes 128). @param {unknown} v */
const bandName = (v) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, BAND.maxName).trim() : "");

/** The back's inset from the rear edge: at least a nailer's thickness when there are nailers
 * (they sit behind it). @param {Sizes} s */
export function backInsetOf(s) {
  return s.nailers !== "none" ? Math.max(s.backInset, s.thickness + s.fit) : s.backInset;
}

/** Whether a rear nailer's dado may run its front end forward by half the bit (its round end then
 * clears the nailer's square corner). Only when that end stays behind the back's groove front wall,
 * so the extra cut is hidden behind the back; otherwise the dado keeps its end and the nailer's front
 * corners are squared by hand (a Hand row). @param {Sizes} s */
export function nailerExtends(s) {
  if (!s.dados || s.nailers === "none" || !(s.back && s.backMount === "groove")) return false;
  const groove0 = s.depth - backInsetOf(s) - s.backThickness - s.fit / 2;
  return s.depth - s.thickness - s.fit / 2 - s.bit / 2 >= groove0 - 1e-9;
}

/** How much wider than the bit the back's groove is when `wideGroove` is on (1/64 in: a starting value, not a
 * maker's figure). The groove is then the bit's width plus this, so the bit cuts it as a pocket. */
export const WIDE_OVER_BIT = IN / 64;

/** Shop sizes: the step a part a person measures is rounded to, 1/32 in or 1 mm (a starting value: no standard gives a cut
 * list's step; 1/32 in moves a part at most 1/64 in, the thickness tolerance PS 1-22 allows a sanded 3/4 in panel;
 * docs/research/shop-tolerance-sources.md). Kept on the cabinet as `shopStep`, absent when off. @param {boolean} metric */
export const shopStepStart = (metric) => (metric ? MM : IN / 32);
/** The coarsest step Shop sizes takes: 2 mm. */
export const SHOP_STEP_MAX = 2 * MM;
/** `m` rounded down to `step` (as it is when the step is 0); a length already on the step stays. @param {number} m @param {number} step */
export const shopDown = (m, step) => (step > 0 ? Math.floor(m / step + 1e-6) * step : m);
/** The cabinet's Shop sizes step, 0 when off. @param {{ shopStep?: number }} s */
export const shopStepOf = (s) => (typeof s.shopStep === "number" && s.shopStep > 0 ? s.shopStep : 0);
/** A drawer box's length on runner `rl` of line `R`: Blum's (US: the runner's length; Europe: 10 mm less). With Shop sizes in
 * an inch document on Blum's US catalogue, the whole inch Blum prints beside it ("563H5330B 533 (21")", TANDEM 563H
 * specifications p. 15): at most 0.4 mm off the millimetres, within the locking device's "self-adjusting drawer length
 * tolerance" (docs/research/shop-tolerance-sources.md). @param {Sizes} s @param {boolean} metric @param {Runner} R @param {RunnerLength} rl */
export const boxLength = (s, metric, R, rl) => (shopStepOf(s) > 0 && !metric && s.catalog !== "eu" && R.boxShort === 0 ? Math.round(rl.nl / 25.4) * IN : (rl.nl - R.boxShort) * MM);
/** A front's outline with Shop sizes: across (with `across`) and up (with `up`) made smaller, half off each edge, so that what is
 * cut (the outline less `cut`, its two bands, when the fronts are banded) is a whole step; its gaps a little wider and alike. As it
 * is when the step is 0. A door's outline is rounded up only, and each leaf across once (a pair's, a blind corner's): rounded twice
 * a hinge edge would move more than half a step.
 * @template {{ x0: number, x1: number, z0?: number, z1?: number }} B @param {B} b @param {number} step @param {boolean} [up] @param {number} [cut] @param {boolean} [across] @returns {B} */
export function shopBox(b, step, up = true, cut = 0, across = true) {
  if (!(step > 0)) return b;
  const dx = across ? (b.x1 - b.x0 - cut - shopDown(b.x1 - b.x0 - cut, step)) / 2 : 0;
  const out = { ...b, x0: b.x0 + dx, x1: b.x1 - dx };
  if (up && typeof b.z0 === "number" && typeof b.z1 === "number") {
    const dz = (b.z1 - b.z0 - cut - shopDown(b.z1 - b.z0 - cut, step)) / 2;
    return { ...out, z0: b.z0 + dz, z1: b.z1 - dz };
  }
  return out;
}

/** The back groove's clearance in total (its width less the back's stock): the fit, or with
 * `wideGroove` on, what makes the groove the bit's width plus WIDE_OVER_BIT. Only the back's groove
 * takes it; the dados and the drawer bottoms keep the fit. @param {Sizes} s */
export function backClearance(s) {
  return s.wideGroove && s.back && s.backMount === "groove" ? Math.max(s.fit, s.bit + WIDE_OVER_BIT - s.backThickness) : s.fit;
}

/** The back groove's blind ends (z): the groove reaches half its width past where it is cut, so
 * the bit's round end stays clear of the back's square corners, but never closer than 3 mm of wood
 * to the side's top or bottom edge (or nearer than it was cut). @param {Sizes} s @returns {[number, number]} */
export function grooveEnds(s) {
  return grooveEndsIn(s, 0, s.base === "toekick" ? s.toeKick : 0, s.height);
}

/** The same for one box of a stack: its side runs from `edge` to `top`, its bottom's underside is at `base`.
 * @param {Sizes} s @param {number} edge @param {number} base @param {number} top @returns {[number, number]} */
export function grooveEndsIn(s, edge, base, top) {
  const zb0 = base + s.thickness - s.backGrooveDepth;
  const zb1 = top - s.thickness + s.backGrooveDepth;
  const c = backClearance(s);
  const ext = (s.backThickness + c) / 2;
  const lo = zb0 - c / 2;
  const hi = zb1 + c / 2;
  return [Math.max(edge, lo - ext, Math.min(lo, edge + WEB)), Math.min(top, hi + ext, Math.max(hi, top - WEB))];
}

/** How far the back's corners must be clipped for the groove's round blind ends to clear them by
 * half the groove's width (0 when they already do). @param {Sizes} s */
export function grooveClip(s) {
  return grooveClipIn(s, 0, s.base === "toekick" ? s.toeKick : 0, s.height);
}

/** The same for one box of a stack (as grooveEndsIn). @param {Sizes} s @param {number} edge @param {number} base @param {number} top */
export function grooveClipIn(s, edge, base, top) {
  const [z0, z1] = grooveEndsIn(s, edge, base, top);
  const zb0 = base + s.thickness - s.backGrooveDepth;
  const zb1 = top - s.thickness + s.backGrooveDepth;
  const need = (s.backThickness + backClearance(s)) / 2;
  const low = need - (zb0 + PANEL_GAP - z0);
  const high = need - (z1 - (zb1 - PANEL_GAP));
  return Math.max(0, low, high);
}

/** Round down to a sixteenth (inches) or a millimetre. @param {number} m @param {boolean} metric */
const floorTo = (m, metric) => {
  const step = metric ? MM : IN / 16;
  return Math.floor(m / step + 1e-6) * step;
};
const mm = (/** @type {number} */ m) => Math.round(m * 1e4) / 10;
const fmtMm = (/** @type {number} */ m) => `${mm(m)} mm`;
const fmtIn = (/** @type {number} */ m) => `${(m / IN).toFixed(3)} in`;
const both = (/** @type {number} */ m) => `${fmtMm(m)} (${fmtIn(m)})`;
/** A part's face, as a cut list says it: millimetres, or inches to 0.001 with millimetres.
 * @param {number} a @param {number} b @param {boolean} metric */
const pairText = (a, b, metric) => (metric ? `${mm(a)} x ${mm(b)} mm` : `${(a / IN).toFixed(3)} x ${(b / IN).toFixed(3)} in (${mm(a)} x ${mm(b)} mm)`);
/** A least (up) or most (down) value as both units say it, rounded the safe way in each, so
 * the value a message names is one it takes. @param {number} m @param {boolean} up */
const bound = (m, up) => {
  const r = up ? Math.ceil : Math.floor;
  return `${r(m / MM * 10 - 1e-6 * (up ? 1 : -1)) / 10} mm (${(r(m / IN * 1000 - 1e-6 * (up ? 1 : -1)) / 1000).toFixed(3)} in)`;
};
const atLeast = (/** @type {number} */ m) => bound(m, true);
const atMost = (/** @type {number} */ m) => bound(m, false);

/**
 * What Generate will say it is making.
 * @param {Sizes} s @param {(m: number) => string} format @param {boolean} metric
 * @param {(text: string) => string} [unit] puts the document's unit after lengths written by `format` (none: as they are)
 */
export function phrase(s, format, metric, unit = (t) => t) {
  void metric;
  const n = s.shelves;
  const shelves = n ? `${n} ${s.shelfType === "adjustable" ? "adjustable" : s.shelfType === "slots" ? "loose" : "fixed"} ${n === 1 ? "shelf" : "shelves"}${s.shelfType === "slots" ? " in slots" : ""}` : "no shelves";
  const drawers = `${s.drawers} ${s.drawers === 1 ? "drawer" : "drawers"}`;
  const bins = s.trashBins === "one" ? "one bin" : s.trashBins === "side" ? "two bins side by side" : "two bins front to back";
  const layout =
    s.layout === "sections"
      ? sectionsText(s)
      : s.layout === "shelves"
      ? `open, ${shelves}`
      : s.layout === "doors"
        ? `doors, ${shelves}`
        : s.layout === "drawers"
          ? `${drawers}${s.drawerFronts === "graduated" ? `, ${unit(format(s.drawerFront))} top drawer` : ""}`
          : s.layout === "trash"
            ? s.trashUnit === "built" ? `trash pull-out, ${bins}` : `trash pull-out, ${TRASH_KITS[s.trashUnit].label}`
            : `${drawers} over a door, ${shelves}`;
  return `${unit(`${format(s.width)} × ${format(s.height)} × ${format(s.depth)}`)}, ${layout}${s.base === "toekick" ? "" : ", no toe kick"}`;
}

/** @param {Sizes} s @param {boolean} metric @returns {string | null} */
export function issue(s, metric) {
  return plan(s, metric).error;
}

/**
 * @param {Sizes} s
 * @param {boolean} metric
 * @returns {{ error: string | null, parts: Part[], rows: string[][], runner: RunnerLength | null, holes: number, room: BinRoom | null }}
 */
export function plan(s, metric) {
  try {
    const built = build(s, metric);
    // Grain-matched fronts (match.js): each front of the stack its own part, kept together.
    return { error: null, ...built, parts: matchFronts(built.parts, s) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), parts: [], rows: [], runner: null, holes: 0, room: null };
  }
}

/**
 * The largest bin cutout a trash pull-out of these sizes takes, for its bin layout (3/4 in of
 * wood kept round each cutout), or null when it is not a trash pull-out or cannot be built.
 * @typedef {{ across: number, deep: number }} BinRoom
 * @param {Sizes} s @param {boolean} metric @returns {BinRoom | null}
 */
export function binRoom(s, metric) {
  if (s.layout !== "trash" || s.trashUnit !== "built") return null;
  return plan({ ...s, binWidth: 1 * MM, binLength: 1 * MM }, metric).room;
}

/** @param {Sizes} s @param {boolean} metric */
export function validate(s, metric) {
  const t = s.thickness;
  const td = doorThick(s);
  /** A least value in the document's units: inches (with its text) or millimetres.
   * @param {number} inches @param {string} inText @param {number} mms */
  const least = (inches, inText, mms) => (metric ? { v: mms * MM, text: `${mms} mm` } : { v: inches * IN, text: inText });
  const stock = (/** @type {number} */ x) => x > 0 && x <= 2 * IN;
  const hasDoor = hasDoors(s);
  const hasDrawer = hasBoxes(s);
  const hasShelf = hasShelves(s);
  const overlay = s.front === "overlay";
  if (!stock(t)) return "The cabinet stock must be more than 0 and at most 2 in thick.";
  if (!stock(s.frontThickness)) return "The drawer front stock must be more than 0 and at most 2 in thick.";
  if (hasDoor && !stock(td)) return "The door stock must be more than 0 and at most 2 in thick.";
  if (!stock(s.drawerThickness)) return "The drawer box stock must be more than 0 and at most 2 in thick.";
  if (!(s.backThickness > 0 && s.backThickness < t)) return "The back and drawer-bottom stock must be thinner than the cabinet stock.";
  const thinBack = least(3 / 32, "3/32 in", 2.5);
  if (!(s.backThickness >= thinBack.v - 1e-9)) return `The back and drawer-bottom stock must be at least ${thinBack.text} thick.`;
  const thinFront = least(3 / 8, "3/8 in", 10);
  if (hasDrawer && !(s.frontThickness >= thinFront.v - 1e-9)) return `The drawer front stock must be at least ${thinFront.text} thick: screws from the drawer box hold it.`;
  if (!(s.width > 2 * t)) return "The width must be more than two thicknesses.";
  if (!(s.depth > t + (s.back ? s.backThickness + (s.backMount === "groove" ? s.backInset : 0) : 0))) return "The cabinet is not deep enough for its back.";
  if (s.base === "toekick") {
    const lowKick = least(1, "1 in", 25);
    if (!(s.toeKick >= lowKick.v - 1e-9)) return `The toe kick must be at least ${lowKick.text} tall, or choose no toe kick.`;
    if (!(s.toeSetback > 0) || !(s.toeSetback + t < s.depth / 2)) return "The toe kick setback must be more than 0 and leave the side standing.";
  }
  if (!Number.isInteger(s.shelves) || s.shelves < 0 || s.shelves > 20) return "Shelves: a whole number from 0 to 20.";
  if (!Number.isInteger(s.drawers) || s.drawers < 0 || s.drawers > 8) return "Drawers: a whole number from 0 to 8.";
  const needsDrawers = s.layout === "drawers" || s.layout === "mixed";
  if (needsDrawers && s.drawers < 1) return "This layout needs at least one drawer.";
  const lowFront = least(3, "3 in", 76);
  if (s.layout === "mixed" && !(s.drawerFront >= lowFront.v - 1e-9)) return `Each drawer front over the door must be at least ${lowFront.text} tall.`;
  if (s.layout === "drawers" && s.drawerFronts === "graduated") {
    if (s.drawers < 2) return "A shorter top drawer needs at least two drawers.";
    if (!(s.drawerFront >= lowFront.v - 1e-9)) return `The top drawer front must be at least ${lowFront.text} tall.`;
  }
  if (s.top === "stretchers") {
    const sw = stretcherWidth(s, metric);
    const narrow = least(2, "2 in", 50);
    // The stretchers run from the front to the back's groove (or to the rear edge, past it), or to the back's face.
    const room = !s.back || s.backMount === "groove" ? s.depth : s.depth - s.backThickness;
    if (!(s.stretcher >= narrow.v - 1e-9 && 2 * sw < room)) return `Stretchers must be at least ${narrow.text} wide, and two of them narrower than the ${room < s.depth ? `depth in front of the back (${both(room)})` : "depth"}.`;
  }
  if (!(s.gap >= 0) || s.gap > 0.5 * IN) return "The gap between fronts must be at most 1/2 in (12.7 mm).";
  // Blum's least reveal, with no door at all (drawer fronts must not rub either), and its table for hinged doors.
  const reveal = hasDoor && s.hardware && s.cupDistance >= CUP.minK * MM - 1e-9 && s.cupDistance <= CUP.maxK * MM + 1e-9 ? minReveal(td, s.cupDistance) : REVEAL.b[0][0] * MM;
  if (!(s.gap >= reveal - 1e-9)) return `The gap between fronts must be at least ${atLeast(reveal)}${reveal > REVEAL.b[0][0] * MM ? `: Blum's minimum reveal for ${exactThickness(td, metric)} doors bored ${Math.round(s.cupDistance / MM * 10) / 10} mm from the edge` : ", Blum's least reveal, so the fronts do not rub"}.`;
  if (!(s.fit >= 0) || s.fit > 1 * MM) return "The fit must be 0 to 1 mm (0.04 in) over the stock.";
  const smallBit = metric ? "3 mm" : "1/8 in (3 mm)";
  if (!(s.bit >= 3 * MM - 1e-9) || s.bit > 0.5 * IN) return `The bit diameter must be at least ${smallBit} and at most ${metric ? "12.7 mm (1/2 in)" : "1/2 in"}.`;
  if (s.nailers !== "none") {
    if (s.back && s.backMount !== "groove") return "Rear nailers sit behind the back: set Back to In a groove, or to None.";
    // Over the toe kick: the inside height is from the bottom's top to the top's underside.
    const inside = s.height - (s.base === "toekick" ? s.toeKick : 0) - 2 * t;
    if (!(s.nailerHeight > 0) || !(s.nailerHeight < inside / 3)) return `The nailer must be more than 0 tall, and under a third of the inside height (${both(inside)}).`;
  }
  if (s.layout === "trash" && s.trashUnit === "built" && s.bin === "custom") {
    for (const [v, what] of /** @type {[number, string][]} */ ([[s.binWidth, "bin cutout width"], [s.binLength, "bin cutout length"], [s.binHeight, "bin height"], [s.trayHeight, "tray height"]])) {
      if (!(v > 0)) return `The ${what} must be more than 0.`;
    }
  }
  if (s.wideGroove && !(s.back && s.backMount === "groove" && backInsetOf(s) > 1e-9 && s.nailers === "none")) return "A wide back groove needs a back in a groove, inset from the rear edge, with no rear nailers: turn off Wide back groove, or change the back.";
  if (s.back && s.backMount === "groove") {
    const c = backClearance(s);
    if (!(s.backGrooveDepth > 0) || s.backGrooveDepth > t / 2 + 1e-9) return `The back groove must be more than 0 and at most half the stock (${both(t / 2)}) deep.`;
    if (!(s.backInset >= 0) || !(backInsetOf(s) < s.depth / 3)) return "The back's inset from the rear edge must be 0 or more, and under a third of the depth.";
    // 0 is a rabbet all round. Any other inset leaves a lip of wood behind the groove: at least WEB.
    const bi = backInsetOf(s);
    if (bi > 1e-9 && !(bi - c / 2 >= WEB - 1e-9)) return `The back's inset must be 0 (a rabbet) or at least ${atLeast(WEB + c / 2)}, to leave 3 mm of wood behind its groove.`;
    // Nailers sit right behind the back. A back a little further forward leaves a sliver between its groove and their dados.
    if (s.nailers !== "none" && s.dados) {
      const ext = nailerExtends(s) ? s.bit / 2 : 0;
      const sliver = bi - t - s.fit - ext;
      // Under 0.1 mm the groove and the dado meet (they are cut to different depths): nothing to break off.
      if (sliver >= 0.1 * MM && sliver < WEB - 1e-9) return `With nailers, a back inset of ${both(bi)} leaves a ${both(sliver)} sliver between the back's groove and the nailers' dados: make it ${both(t + s.fit + ext)} (the back against the nailers) or at least ${atLeast(t + s.fit + ext + WEB)}.`;
    }
    if (s.backThickness > 2 * (t - s.backGrooveDepth) - c + 1e-9) return "The back's stock is too thick for its groove: the wood either side of the groove would be under 3 mm: make the back thinner, or the groove shallower.";
    if (s.dados && Math.abs(s.backGrooveDepth - s.dadoDepth) < 0.05 * MM) return "Make the back groove a different depth from the dados (deeper, say), so each gets its own layer and bit in the DXF.";
  }
  if (s.dados) {
    if (!(s.dadoDepth > 0) || s.dadoDepth > t / 2 + 1e-9) return `The dado depth must be more than 0 and at most half the stock (${both(t / 2)}).`;
    if (!(s.dadoDepth > RELIEF + 0.5 * MM)) return "The dado is too shallow to hold a rail.";
    // A through dado runs out of the front: there is no stop to check.
    if (s.dadoEnd === "through") {
      // Fixed shelves set back behind an inset door would show an empty dado in front of them.
      const insetShelves = !overlay && s.shelfType === "fixed" && hasShelf && hasDoor;
      if (insetShelves) return "Through dados with inset fronts would leave the shelf's dado showing in front of each fixed shelf set back behind the door: choose Dado ends > Stopped, or overlay fronts.";
    } else {
      if (!(s.dadoStop >= WEB - 1e-9)) return `The dado stop must be at least ${metric ? "3 mm" : "1/8 in (3 mm)"}, or the wood in front of the groove breaks out.`;
      if (!(s.dadoStop + s.bit < s.depth / 2)) return "The cabinet is not deep enough for a blind dado this far back.";
    }
  }
  // A dowel's face hole keeps 3 mm of wood behind it, and its edge hole 3 mm each side of it in
  // the rail's thickness; a Confirmat's 5 mm pilot the same in the rail.
  if (s.fastener === "dowels") {
    const least = Math.max(DOWEL.face + WEB_MM, DOWEL.dia + 2 * WEB_MM);
    if (!(t >= least * MM - 1e-9)) return `Dowel holes are ${DOWEL.dia} mm across and ${DOWEL.face} mm deep in the sides' faces (Häfele's depth for its 8 mm assembly dowel): the cabinet stock must be at least ${least} mm thick, for 3 mm of wood behind and beside each. Use blind dados, or thicker stock.`;
  }
  if (s.fastener === "confirmat") {
    if (!Object.keys(CONFIRMAT.lengths).includes(String(s.confirmatLength))) return "Confirmat screws: 50 or 70 mm, the lengths Häfele lists for its self-countersinking connector.";
    // The through hole is centred on the rail's thickness, so flush with the side's end it needs t/2 - 3.5 >= 3 mm too.
    const least = Math.max(CONFIRMAT.pilot, CONFIRMAT.through) + 2 * WEB_MM;
    if (!(t >= least * MM - 1e-9)) return `A Confirmat's ${CONFIRMAT.through} mm through hole in the side and ${CONFIRMAT.pilot} mm pilot in the rail are centred in the rail's thickness: the cabinet stock must be at least ${least} mm thick, for 3 mm of wood each side. Use blind dados, or thicker stock.`;
  }
  // Shelf slots: dados the dado settings size (depth, fit, bit), whatever holds the rails.
  if (hasShelf && s.shelfType === "slots") {
    if (!(s.dadoDepth > RELIEF + 0.5 * MM) || s.dadoDepth > t / 2 + 1e-9) return `Shelf slots are dados: their depth must be more than ${metric ? "1 mm" : "1/32 in"} and at most half the stock (${both(t / 2)}). Set Dado depth.`;
    if (!(s.bit <= t + s.fit + 1e-9)) return `The bit (${both(s.bit)}) is wider than a shelf slot (${both(t + s.fit)}): use a smaller bit.`;
    const least = t + s.fit + WEB;
    if (!((s.slotStep ?? 0) >= least - 1e-9)) return `Shelf slots must be at least ${atLeast(least)} apart: a slot is ${both(t + s.fit)} wide and keeps 3 mm of wood to the next.`;
  }
  if (hasDoor && s.hingeClose === "push") {
    if (!overlay || blindOn(s)) return "TIP-ON needs a standard full-overlay door here. Change the front or choose another hinge.";
    if (!s.hardware) return "Turn on hardware drilling to check TIP-ON hinge spacing and plate clearances.";
    if (td > 26 * MM + 1e-9) return "Choose a TIP-ON door no thicker than 26 mm or check a different hinge.";
    if (t < 16 * MM - 1e-9) return "Use sides at least 16 mm thick for this TIP-ON adapter and its screws.";
    if (t - s.gap / 2 < (OVERLAY.base - OVERLAY.side) * MM + s.cupDistance - 1e-9) return "Reduce the boring distance or gap for the TIP-ON hinge’s 0 mm plate.";
  }
  // Shelf pins are drilled whenever shelves are adjustable, hardware or not.
  if (hasShelf && s.shelfType === "adjustable" && !(t - PIN.depth * MM >= WEB - 1e-9)) return `Shelf pin holes are ${PIN.depth} mm deep: adjustable shelves need cabinet stock at least ${PIN.depth + 3} mm thick, for 3 mm of wood behind each hole. Use fixed shelves, or thicker stock.`;
  if (s.hardware) {
    // Each check only where its holes are drilled: cups in a door, runner screws in the sides behind overlay drawers.
    if (hasDoor && !(td - CUP.depth * MM >= WEB - 1e-9)) return `A Blum hinge cup is ${CUP.depth} mm deep: the door stock must be at least ${CUP.depth + 3} mm.`;
    if (hasDrawer && overlay && !(t - SYS.depth * MM >= WEB - 1e-9)) return `System screw holes are ${SYS.depth} mm deep: the cabinet stock must be at least ${SYS.depth + 3} mm.`;
    if (hasDoor && !(s.cupDistance >= CUP.minK * MM - 1e-9 && s.cupDistance <= CUP.maxK * MM + 1e-9)) return `The hinge cup boring distance must be ${CUP.minK} to ${CUP.maxK} mm (Blum CLIP top).`;
    if (!(s.pullHole > 0 && s.pullHole <= 12 * MM)) return "The pull hole must be more than 0 and at most 12 mm.";
    if (!(s.pullSpacing >= 0 && s.doorPullSpacing >= 0)) return "Pull spacing cannot be negative.";
  }
  const blindWrong = blindIssue(s, metric, both);
  if (blindWrong) return blindWrong;
  const sectionsWrong = sectionsIssue(s);
  if (sectionsWrong) return sectionsWrong;
  const apronWrong = apronIssue(s, s.back && s.backMount !== "groove" ? s.depth - s.backThickness : s.depth, stretcherWidth(s, metric), stretcherWidth({ ...s, stretcher: metric ? 50 * MM : 2 * IN }, metric), both);
  if (apronWrong) return apronWrong;
  return bandIssue(s, metric);
}

/**
 * @param {Sizes} s
 * @returns {string | {
 *   t: number, kick: number, innerW: number, innerD: number, floor: number, ceiling: number,
 *   bands: import("./sections.js").Band[], zones?: { z0: number, z1: number, inside: string, count: number, door: boolean }[], dividers?: number[], seams?: number[],
 * }}
 */
function openings(s) {
  const t = s.thickness;
  const kick = s.base === "toekick" ? s.toeKick : 0;
  const innerW = s.width - 2 * t;
  // Inside depth: to the front of the back.
  const innerD = !s.back ? s.depth : s.backMount === "groove" ? s.depth - backInsetOf(s) - s.backThickness : s.depth - s.backThickness;
  const floor = kick + t;
  const ceiling = s.height - t;
  const interior = ceiling - floor;
  if (!(interior > 0)) return "It is not tall enough for a top and a bottom over the toe kick.";
  if (s.layout === "sections") {
    const L = sectionLayout(s, kick, floor, ceiling);
    return typeof L === "string" ? L : { t, kick, innerW, innerD, floor, ceiling, ...L };
  }
  /** @type {import("./sections.js").Band[]} */
  const bands = [];
  if (s.layout === "trash") {
    // One drawer, the full height, carrying the bins.
    bands.push({ z0: floor, z1: ceiling, kind: "drawer" });
  } else if (s.layout === "shelves" || s.layout === "doors") {
    if (!(interior > s.shelves * t)) return "It is not tall enough for its shelves.";
    // A farmhouse sink's apron shows over the doors.
    if (apronOn(s)) bands.push({ z0: floor, z1: apronDoorTop(s), kind: "door" }, { z0: apronDoorTop(s), z1: ceiling, kind: "apron" });
    else if (s.layout === "doors") bands.push({ z0: floor, z1: ceiling, kind: "door" });
  } else {
    // Drawers are laid out by their fronts, as a shop draws them: a drawer cabinet's fronts are
    // all one height, and drawers over a door are each `drawerFront` tall, stacked from the top,
    // with the door under them. Overlay fronts cover the top and the bottom (or the toe kick
    // line), so the top and bottom openings are a thickness shorter than the fronts' pitch.
    const overlay = s.front === "overlay";
    const top = overlay ? s.height : ceiling;
    const bottom = overlay ? kick : floor;
    const n = s.drawers;
    // Each front's pitch (its height plus a gap), from the top down. A graduated drawer cabinet
    // has a short top drawer and the rest equal.
    const own = s.drawerFront + s.gap;
    /** @type {number[]} */
    const pitches =
      s.layout === "mixed"
        ? Array(n).fill(own)
        : s.drawerFronts === "graduated"
          ? [own, ...Array(n - 1).fill((top - bottom - own) / (n - 1))]
          : Array(n).fill((top - bottom) / n);
    if (s.layout === "drawers" && s.drawerFronts === "graduated" && !(pitches[1] > own)) return "The top drawer is not the shortest: make its front shorter, or choose equal fronts.";
    /** Where drawer k's front ends, counted down from the top (k = 0 is the top of the stack). */
    const line = (/** @type {number} */ k) => top - pitches.slice(0, k).reduce((a, b) => a + b, 0);
    if (s.layout === "mixed") {
      const z1 = line(n);
      if (!(z1 - floor > Math.max(s.shelves * t, 0) + 4 * IN)) return `The ${n === 1 ? "drawer takes" : "drawers take"} too much of the height to leave a door under ${n === 1 ? "it" : "them"}: make the drawer fronts shorter, or use fewer drawers.`;
      bands.push({ z0: floor, z1, kind: "door" });
    }
    // Bottom to top: the fronts' order, and drawer 1 is the lowest.
    for (let k = n - 1; k >= 0; k--) {
      const z0 = s.layout === "drawers" && k === n - 1 ? floor : line(k + 1);
      const z1 = k === 0 ? ceiling : line(k);
      if (!(z1 - z0 > 0)) return "The drawer fronts are too short for their openings.";
      bands.push({ z0, z1, kind: "drawer" });
    }
  }
  return { t, kick, innerW, innerD, floor, ceiling, bands };
}

/**
 * The hole keeps WEB of wood to the part's edges and to every cut that reaches it: a cut (a
 * dado, a groove, a notch) that comes within WEB of the hole along its axis, from its mouth to
 * WEB past its floor, must stand WEB clear of the hole's square in the face. A cut elsewhere
 * that merely lines up with the hole is no matter: partMesh merges the face's grid quads under
 * the hole. On a blank face only (every hole here is): the mesh needs the face flat round it.
 * @param {V3} size @param {Prism[]} prisms @param {Hole} hole
 */
export function holeClear(size, prisms, hole) {
  const a = hole.axis;
  const axes = [0, 1, 2].filter((k) => k !== a);
  const r = hole.radius;
  if (!axes.every((k, i) => hole.center[i] - r - WEB >= -1e-9 && hole.center[i] + r + WEB <= size[k] + 1e-9)) return false;
  const ends = [hole.at, hole.at + hole.inward * hole.depth];
  const d0 = Math.min(...ends) - WEB;
  const d1 = Math.max(...ends) + WEB;
  return prisms.every((p) => {
    const lo = p.min.map((v, k) => Math.max(0, Math.min(size[k], v)));
    const hi = p.max.map((v, k) => Math.max(0, Math.min(size[k], v)));
    if (!lo.every((v, k) => hi[k] - v > 1e-9)) return true;
    if (!(hi[a] > d0 + 1e-9 && lo[a] < d1 - 1e-9)) return true;
    return axes.some((k, i) => hi[k] <= hole.center[i] - r - WEB + 1e-9 || lo[k] >= hole.center[i] + r + WEB - 1e-9);
  });
}

/**
 * Where the dowels (or Confirmat screws) of one carcass joint go, from the joint's front edge,
 * for a joint `d` deep front to back (metres): Häfele's case dowelling (DOWEL), one 37 mm from the
 * front edge and one 37 mm from the back edge, at least 3 up to 18 in deep and 4 up to 24 in; the
 * ones between on the 32 mm grid counted from the front one, spread as evenly as the grid allows,
 * each keeping 3 mm of wood (WEB) to the back one. Exactly Häfele's least count: the chart gives a
 * minimum, and more holes are more to drill and line up. A string says why it cannot be done.
 * @param {number} d @returns {number[] | string}
 */
export function dowelLayout(d) {
  const e = DOWEL.setback * MM;
  const pitch = DOWEL.pitch * MM;
  const apart = (DOWEL.dia + WEB_MM) * MM;
  const band = DOWEL.upTo.find(([inch]) => d <= inch * IN + 1e-9);
  if (!band) return `${both(d)} deep: Häfele's dowel chart gives counts for joints up to 24 in (609.6 mm) deep, and nothing deeper`;
  const n = band[1];
  const rear = d - e;
  // The grid points between, k = 1..most, each 3 mm of wood clear of the rear dowel.
  const most = Math.floor((rear - apart - e) / pitch + 1e-9);
  if (most < n - 2) return `${both(d)} deep: Häfele's chart asks for at least ${n} dowels up to ${band[0]} in, 37 mm from the front and back edges, with those between on the 32 mm grid, which needs the joint at least ${atLeast(2 * e + (n - 2) * pitch + apart)} deep`;
  /** @type {number[]} */
  const ks = [];
  for (let i = 1; i <= n - 2; i++) {
    const ideal = e + ((rear - e) * i) / (n - 1);
    const k = Math.round((ideal - e) / pitch);
    ks.push(Math.max(ks.length ? ks[ks.length - 1] + 1 : 1, Math.min(most - (n - 2 - i), k)));
  }
  return [e, ...ks.map((k) => e + k * pitch), rear];
}

/**
 * The stretchers' width as built (metres). With dowels or Confirmat screws, at least the least
 * joint that takes Häfele's fewest dowels (DOWEL.upTo[0]): 37 mm from each edge, those between on
 * the 32 mm grid, 3 mm of wood to the rear one. Rounded up to a millimetre (metric) or a
 * sixteenth (inches). Blind dados and butt joints keep the width as set.
 * @param {Sizes} s @param {boolean} metric @returns {number}
 */
export function stretcherWidth(s, metric) {
  if (s.dados || s.fastener === "none") return s.stretcher;
  const n = DOWEL.upTo[0][1];
  const need = (2 * DOWEL.setback + (n - 2) * DOWEL.pitch + DOWEL.dia + WEB_MM) * MM;
  const step = metric ? MM : IN / 16;
  return Math.max(s.stretcher, Math.ceil(need / step - 1e-6) * step);
}

/** A rail's name as a sentence says it: "bottom", "front stretcher", "fixed shelf 1". @param {string} name */
const jointWord = (name) => (name.startsWith("Shelf") ? name.replace(/^Shelf/, "fixed shelf") : name.toLowerCase());
/** The dowels a rail takes, in words: Häfele's assembly dowel's depths are the holes, no part number. */
const DOWEL_ITEM = `Dowel, ${DOWEL.dia} x 35 mm or shorter (the holes are ${DOWEL.face} mm in the side and ${DOWEL.edge} mm in the edge, ${DOWEL.face + DOWEL.edge} mm together)`;

/**
 * One band of the list, as the planner uses it: its number (1 to 3), thickness and width
 * (metres), name, and how a shopping list or a row names it ("1 mm x 15/16 in, White PVC").
 * @typedef {{ n: number, thickness: number, width: number, name: string, label: string }} Band
 */
/**
 * The bands listed (1 to `bandCount`, at most 3), each with its thickness: the preset picked, or
 * the one typed. @param {Sizes} s @param {boolean} metric @returns {Band[]}
 */
export function bandList(s, metric) {
  const raw = [
    { size: s.band1Size, thick: s.band1Thick, name: s.band1Name, width: s.band1Width },
    { size: s.band2Size, thick: s.band2Thick, name: s.band2Name, width: s.band2Width },
    { size: s.band3Size, thick: s.band3Thick, name: s.band3Name, width: s.band3Width },
  ];
  const count = Math.max(1, Math.min(3, Number.isInteger(s.bandCount) ? s.bandCount : 1));
  return raw.slice(0, count).map((b, i) => {
    const preset = BAND.sizes.find((x) => x[0] === b.size);
    const thickness = preset ? preset[1] * MM : b.thick;
    const thick = preset ? (preset[0] === "0.018in" ? "0.018 in" : `${preset[1]} mm`) : `${Math.round((thickness / MM) * 100) / 100} mm`;
    return { n: i + 1, thickness, width: b.width, name: b.name, label: `${thick} x ${exactThickness(b.width, metric)}${b.name ? `, ${b.name}` : ""}` };
  });
}

/** The band a kind of part takes, or null (banding off, or that kind not banded). Undefined
 * when it names a band past the list (validate refuses that).
 * @param {Sizes} s @param {"fronts" | "carcass" | "shelves"} kind @param {boolean} metric @returns {Band | null | undefined} */
export function bandFor(s, kind, metric) {
  if (!s.band) return null;
  const pick = kind === "fronts" ? s.bandFronts : kind === "carcass" ? s.bandCarcass : s.bandShelves;
  if (pick === "none") return null;
  return bandList(s, metric)[Number(pick) - 1];
}

/** "Band 1 (1 mm)": how a message names a band. @param {Band} b */
const bandWord = (b) => `Band ${b.n} (${Math.round((b.thickness / MM) * 1000) / 1000} mm)`;

/** The edge banding settings, checked: null, or what is wrong. Off, nothing is checked.
 * @param {Sizes} s @param {boolean} metric @returns {string | null} */
function bandIssue(s, metric) {
  if (!s.band) return null;
  // Nothing picked: nothing is banded, and nothing of the list is used.
  if (s.bandFronts === "none" && s.bandCarcass === "none" && s.bandShelves === "none") return null;
  if (!Number.isInteger(s.bandCount) || s.bandCount < 1 || s.bandCount > 3) return "Edge banding: list 1 to 3 bands.";
  const list = bandList(s, metric);
  for (const b of list) {
    if (!(b.thickness >= BAND.minThick - 1e-9 && b.thickness <= BAND.maxThick + 1e-9)) return `Band ${b.n} must be at least 0.1 mm and at most 6.35 mm (1/4 in) thick, Sawhorse's limits: thicker is solid-wood edging, not a band.`;
    if (!(b.width > 0 && b.width <= BAND.maxWidth + 1e-9)) return `Band ${b.n} must be more than 0 and at most 101.6 mm (4 in) wide.`;
  }
  const hasDoor = hasDoors(s);
  const hasDrawer = hasFaces(s);
  const hasShelf = hasShelves(s) && s.shelfType === "adjustable";
  /** @type {[BandPick, string, string, number, boolean][]} which band each kind takes, what it is, what its edges are, the stock, and whether the cabinet has it */
  const kinds = [
    [s.bandFronts, "Doors and drawer fronts", "the doors and drawer fronts", Math.max(hasDoor ? doorThick(s) : 0, hasDrawer ? s.frontThickness : 0), hasDoor || hasDrawer],
    [s.bandCarcass, "The carcass's front edges", "the carcass", s.thickness, true],
    [s.bandShelves, "Adjustable shelves", "the adjustable shelves", s.thickness, hasShelf],
  ];
  for (const [pick, what, of, stock, applies] of kinds) {
    if (pick === "none") continue;
    const b = list[Number(pick) - 1];
    if (!b) return `${what} take Band ${pick}, but the list has ${list.length === 1 ? "one band" : `${list.length} bands`}: pick another, or list more.`;
    if (applies && b.width < stock - 1e-9) return `Band ${b.n} is ${both(b.width)} wide: too narrow to cover the ${exactThickness(stock, metric)} edges of ${of}. Use a band at least as wide as the stock (Sawhorse's rule: a narrower band leaves the edge bare).`;
  }
  if (!(s.bandPremill >= 0 && s.bandPremill <= BAND.maxPremill + 1e-9)) return "The edgebander pre-mill must be 0 to 3 mm (the most Felder's and SCM's edgebanders take off). Iron-on banding: 0.";
  if (!(s.bandWasteEnd >= 0 && s.bandWasteEnd <= BAND.maxWasteEnd + 1e-9)) return "The banding waste per banded side must be 0 to 12 in (305 mm).";
  // A blind dado stops short of the side's front edge; under a band, the wood in front of it is
  // the band's thickness less, and the planner keeps 3 mm there.
  const carcass = bandFor(s, "carcass", metric);
  // A through dado runs out of the sides' front edge: a band there would cover its mouth.
  if (carcass && s.dados && s.dadoEnd === "through") return `Through dados run out of the sides' front edge, where ${bandWord(carcass)} would cover them: choose Dado ends > Stopped, or set Edge banding for the carcass to None.`;
  if (carcass && s.dados && s.dadoStop - carcass.thickness < WEB - 1e-9) return `The blind dados stop ${both(s.dadoStop)} from the sides' finished front edge; under ${bandWord(carcass)} that leaves ${both(s.dadoStop - carcass.thickness)} of wood in front of them, less than the 3 mm the planner keeps: set Dado stop to at least ${atLeast(carcass.thickness + WEB)}, or use a thinner band on the carcass.`;
  const fronts = bandFor(s, "fronts", metric);
  if (fronts && hasDrawer && s.drawerPull === "notch") return "A finger notch cuts into each drawer front's top edge, and an edgebander runs the band straight across it: choose another drawer pull, or set Doors and drawer fronts to No banding.";
  return null;
}

/** What a hole is, for a message. @param {Hole} h */
const holeWhat = (h) => {
  if (Math.abs(h.radius - CUP.radius * MM) < 1e-9) return "hinge cup";
  if (h.through && h.axis === 0 && Math.abs(h.radius - (CONFIRMAT.through * MM) / 2) < 1e-9) return "Confirmat hole";
  if (h.through) return "pull hole";
  if (Math.abs(h.radius - (DOWEL.dia * MM) / 2) < 1e-9 && Math.abs(h.depth - DOWEL.face * MM) < 1e-9) return "dowel hole";
  if (Math.abs(h.depth - PIN.depth * MM) < 1e-9) return "shelf pin hole";
  if (Math.abs(h.depth - PLATE_HOLE.depth * MM) < 1e-9) return "hinge plate hole";
  if (Math.abs(h.depth - SYS.depth * MM) < 1e-9) return "runner screw hole";
  return "hole";
};

/**
 * A part's blank with its banded edges cut short, every cut kept where it is in the finished
 * part. `size`, `prisms` and `holes` are the finished part's (the planner's, unchanged); the
 * blank is `size` less each banded edge's band (plus the edgebander's pre-mill, which it takes
 * off again), and the prisms and holes are moved by what came off the low edges, so each stays
 * at its absolute place. `offset` is that move: a copy's corner goes that far in.
 *
 * Refused, with what to change, where banding would change the part or a joint:
 * - a dado or groove (a cut through part of the thickness) that runs out of a banded edge: the
 *   band would cover it; bands go only on exposed edges;
 * - a notch in the middle of a banded edge (an edgebander runs the band across it), or one at an
 *   end no deeper than the band (it would be gone from the blank);
 * - a hole drilled into a banded edge;
 * - a cut or a hole that keeps 3 mm of wood (WEB) to the finished edge but would not to the raw
 *   edge under the band: the planner's rule, kept to the wood.
 * @param {string} name @param {V3} size @param {Prism[]} prisms @param {Hole[]} holes
 * @param {{ edge: EdgeName, band: Band }[]} edges @param {number} premill @param {number} [step] Shop sizes' step (0: off): the blank
 * rounded down to it on each banded axis, the finished part as much smaller at its banded edge
 * @returns {{ blank: V3, prisms: Prism[], holes: Hole[], offset: V3, move: V3, finished: V3, bands: PartBand[] }}
 */
export function bandPart(name, size, prisms, holes, edges, premill, step = 0) {
  const thin = size.indexOf(Math.min(...size));
  const cuts = prisms
    .map((p) => ({ min: p.min.map((v, k) => Math.max(0, Math.min(size[k], v))), max: p.max.map((v, k) => Math.max(0, Math.min(size[k], v))), trimOut: !!p.trimOut }))
    .filter((p) => p.min.every((v, k) => p.max[k] - v > 1e-9));
  /** @type {PartBand[]} */
  const bands = [];
  for (const { edge, band } of edges) {
    const [k, hi] = EDGE_AXES[edge];
    if (k === thin) throw new Error(`${name}: its ${edge} is a face, not an edge.`);
    const long = /** @type {0 | 1 | 2} */ ([0, 1, 2].find((j) => j !== k && j !== thin));
    const b = band.thickness;
    let a = 0;
    let z = size[long];
    for (const p of cuts) {
      const gap = hi ? size[k] - p.max[k] : p.min[k];
      // A shelf slot: the band goes on over its mouth and is routed out after (a flush-trim bit).
      if (gap <= 1e-9 && p.trimOut) continue;
      if (gap > 1e-9) {
        if (gap - b < WEB - 1e-9) throw new Error(`${name}: a dado or groove comes ${both(gap)} from its finished ${edge} edge; under ${bandWord(band)} that leaves ${both(gap - b)} of wood to the raw edge, less than the 3 mm the planner keeps. Use a thinner band.`);
        continue;
      }
      if (!(p.min[thin] <= 1e-9 && p.max[thin] >= size[thin] - 1e-9)) throw new Error(`${name}: a dado or groove runs out of its ${edge} edge, where a band would cover it and change the joint. Bands go only on exposed edges.`);
      const depth = hi ? size[k] - p.min[k] : p.max[k];
      if (p.min[long] <= 1e-9) a = Math.max(a, p.max[long]);
      else if (p.max[long] >= size[long] - 1e-9) z = Math.min(z, p.min[long]);
      else throw new Error(`${name}: a notch cuts into the middle of its banded ${edge} edge, and an edgebander runs the band straight across it. Do not band that edge, or leave the notch out.`);
      if (!(depth > b + 1e-9)) throw new Error(`${name}: a notch in its banded ${edge} edge is ${both(depth)} deep, no deeper than ${bandWord(band)}: it would be gone from the blank. Use a thinner band, or a deeper notch.`);
    }
    for (const h of holes) if (h.axis === k && Math.abs(h.at - (hi ? size[k] : 0)) < 1e-9) throw new Error(`${name}: a hole is drilled into its ${edge} edge, where a band would cover it. Bands go only on exposed edges.`);
    if (!(z - a > 1e-9)) throw new Error(`${name}: its ${edge} edge is all notches, with nothing to band.`);
    bands.push({ edge, band: band.n, thickness: b, width: band.width, name: band.name, length: z - a, span: [a, z], run: size[long] });
  }
  /** What the bands take off each axis's low and high end. @param {(b: Band) => number} off */
  const bandTrims = (off) => {
    const lo = /** @type {V3} */ ([0, 0, 0]);
    const hi = /** @type {V3} */ ([0, 0, 0]);
    for (const { edge, band } of edges) {
      const [k, h] = EDGE_AXES[edge];
      (h ? hi : lo)[k] = off(band);
    }
    return { lo, hi };
  };
  // Shop sizes: the blank (what is cut) rounded down to the step on each banded axis, the rest taken half off each edge when both
  // are banded, else off the unbanded edge: the finished part is that much smaller there, and every cut stays where it was.
  const band0 = bandTrims((band) => band.thickness - premill);
  const exLo = /** @type {V3} */ ([0, 0, 0]);
  const exHi = /** @type {V3} */ ([0, 0, 0]);
  if (step > 0) {
    for (let k = 0; k < 3; k++) {
      if (k === thin || !(band0.lo[k] > 0 || band0.hi[k] > 0 || edges.some(({ edge }) => EDGE_AXES[edge][0] === k))) continue;
      const raw = size[k] - band0.lo[k] - band0.hi[k];
      const extra = raw - shopDown(raw, step);
      const both = edges.some(({ edge }) => EDGE_AXES[edge][0] === k && !EDGE_AXES[edge][1]) && edges.some(({ edge }) => EDGE_AXES[edge][0] === k && EDGE_AXES[edge][1]);
      // Banded on one edge only (a carcass part's front): taken off the other edge, the one at the back, so the sides, the bottom
      // and the stretchers stay flush at the front and Blum's 37 mm stays 37 mm from it. A cut open at that edge (a dado, a back's
      // rabbet, a nailer's notch) gets no tighter: what is in it stands that much proud at the wall, the box its typed depth there.
      // Exact when a hole is drilled into that edge.
      if (both) [exLo[k], exHi[k]] = [extra / 2, extra / 2];
      else {
        const hiBanded = edges.some(({ edge }) => EDGE_AXES[edge][0] === k && EDGE_AXES[edge][1]);
        if (!holes.some((h) => h.axis === k && Math.abs(h.at - (hiBanded ? 0 : size[k])) < 1e-9)) (hiBanded ? exLo : exHi)[k] = extra;
      }
    }
  }
  /** What comes off each axis's low and high end: the bands' and Shop sizes'. @param {(b: Band) => number} off */
  const trims = (off) => {
    const t = bandTrims(off);
    return { lo: /** @type {V3} */ (t.lo.map((v, k) => v + exLo[k])), hi: /** @type {V3} */ (t.hi.map((v, k) => v + exHi[k])) };
  };
  /** The blank with `lo` and `hi` off, its cuts moved so they stay where they were. A cut that ran
   * out of an edge still does (when the edge moves out, a pre-mill larger than the band, it runs
   * out of the new one). @param {{ lo: V3, hi: V3 }} t */
  const shift = ({ lo, hi }) => {
    const blank = /** @type {V3} */ (size.map((v, k) => v - lo[k] - hi[k]));
    const ps = prisms.map((p) => ({
      min: /** @type {V3} */ (p.min.map((v, k) => (v <= 1e-9 ? Math.min(v - lo[k], v) : v - lo[k]))),
      max: /** @type {V3} */ (p.max.map((v, k) => (v >= size[k] - 1e-9 ? Math.max(v - lo[k], blank[k] + v - size[k]) : v - lo[k]))),
    }));
    const hs = holes.map((h) => {
      const axes = [0, 1, 2].filter((k) => k !== h.axis);
      return /** @type {Hole} */ ({ ...h, at: h.at - lo[h.axis], center: [h.center[0] - lo[axes[0]], h.center[1] - lo[axes[1]]] });
    });
    return { blank, prisms: ps, holes: hs };
  };
  // The wood under the band, once the edgebander has milled its pre-mill off: the planner's 3 mm
  // to every edge is kept there.
  const wood = trims((band) => band.thickness);
  const under = shift(wood);
  under.holes.forEach((h, i) => {
    if (holeClear(under.blank, under.prisms, h)) return;
    const was = holes[i];
    const axes = [0, 1, 2].filter((k) => k !== was.axis);
    const at = edges.find(({ edge, band }) => {
      const [k, hi] = EDGE_AXES[edge];
      const j = axes.indexOf(k);
      if (j < 0) return false;
      const fin = hi ? size[k] - was.center[j] - was.radius : was.center[j] - was.radius;
      return fin - band.thickness < WEB - 1e-9;
    });
    const what = holeWhat(was);
    if (!at) throw new Error(`${name}: under its bands the ${what} lands on a cut or an edge. Use a thinner band.`);
    const [k, hi] = EDGE_AXES[at.edge];
    const j = axes.indexOf(k);
    const fin = hi ? size[k] - was.center[j] - was.radius : was.center[j] - was.radius;
    const b = at.band.thickness;
    const most = CUP.maxK * MM - WEB;
    const fix =
      what === "hinge cup"
        ? b + WEB <= CUP.maxK * MM + 1e-9
          ? `Set Boring distance to at least ${Math.ceil(((b + WEB) / MM) * 2 - 1e-6) / 2} mm, or band the doors with a thinner band.`
          : `No boring distance Blum gives (3 to 7 mm) leaves that: band the doors with a band of at most ${Math.round((most / MM) * 100) / 100} mm.`
        : what === "pull hole"
          ? `Keep the pull holes at least ${atLeast(b + WEB + was.radius)} from the edge (to their centres), or use a thinner band.`
          : "Use a thinner band.";
    throw new Error(`${name}: the ${what} is ${both(fin)} from the finished ${at.edge} edge; under ${bandWord(at.band)} that leaves ${both(fin - b)} of wood to the raw edge, less than the 3 mm the planner keeps. ${fix}`);
  });
  const t = trims((band) => band.thickness - premill);
  const cut = shift(t);
  if (!cut.blank.every((v) => v > 1e-9)) throw new Error(`${name}: its bands leave no blank.`);
  // `move`: the blank's corner from the part's as designed; `offset`: from the finished part's (which Shop sizes made smaller).
  const finished = /** @type {V3} */ (size.map((v, k) => v - exLo[k] - exHi[k]));
  // Each band along the finished part as it now is (its edge as much shorter as the part along it).
  const along = bands.map((b) => {
    const [k] = EDGE_AXES[b.edge];
    const l = /** @type {0 | 1 | 2} */ ([0, 1, 2].find((j) => j !== k && j !== thin));
    if (!(exLo[l] > 0 || exHi[l] > 0)) return b;
    const span = /** @type {[number, number]} */ ([Math.max(0, b.span[0] - exLo[l]), Math.min(finished[l], b.span[1] - exLo[l])]);
    return { ...b, span, length: span[1] - span[0], run: finished[l] };
  });
  return { ...cut, offset: band0.lo, move: t.lo, finished, bands: along };
}

/**
 * Whether a banded edge sits against another part (or in its dado or groove), where a band
 * would change the joint: null, or what. Every copy of every banded part, at its finished size:
 * no other part may reach across the edge's plane from outside the part, over the band's
 * length and the part's thickness. Doors and drawer fronts move: they never count against a
 * carcass part's edge (an overlay door closes in front of the sides), but every part counts
 * against a front's edge.
 *
 * No edge the panel offers can be banded into a joint (each is a front edge, or a front's edge,
 * that nothing sits against), so from plan() this never fires today: it is a safety net for part
 * kinds added later, and has its own tests.
 * @param {Part[]} parts @returns {string | null}
 */
export function bandClash(parts) {
  const boxes = parts.flatMap((p) =>
    p.copies.map((c) => {
      const off = p.offset ?? [0, 0, 0];
      const size = p.finished ?? p.blank;
      const min = /** @type {V3} */ (c.at.map((v, k) => v - off[k]));
      return { part: p, name: c.name ?? p.name, min, max: /** @type {V3} */ (min.map((v, k) => v + size[k])), moving: MOVING.has(p.name) };
    }),
  );
  const E = 1e-6;
  for (const box of boxes) {
    const bands = box.part.bands;
    if (!bands?.length) continue;
    const size = /** @type {V3} */ (box.part.finished);
    const thin = size.indexOf(Math.min(...size));
    for (const e of bands) {
      const [k, hi] = EDGE_AXES[e.edge];
      const long = /** @type {number} */ ([0, 1, 2].find((j) => j !== k && j !== thin));
      const plane = hi ? box.max[k] : box.min[k];
      const l0 = box.min[long] + e.span[0];
      const l1 = box.min[long] + e.span[1];
      for (const o of boxes) {
        if (o === box || (o.moving && !box.moving)) continue;
        const across = hi ? o.max[k] > plane + E && o.min[k] <= plane + E : o.min[k] < plane - E && o.max[k] >= plane - E;
        if (!across) continue;
        const along = Math.min(l1, o.max[long]) - Math.max(l0, o.min[long]);
        const through = Math.min(box.max[thin], o.max[thin]) - Math.max(box.min[thin], o.min[thin]);
        if (along > E && through > E) return `${box.name}: its banded ${e.edge} edge sits against the ${o.name}, where a band would change the joint. Bands go only on exposed edges: do not band it.`;
      }
    }
  }
  return null;
}

/**
 * Which way a part's grain runs, as the cut list says it (along its length or its width, or
 * none, free to turn on the sheet), from the way it should run in the cabinet:
 * - doors and drawer faces as asked (vertical or across); a trash pull-out's front as a door;
 * - sides vertical, or free when they never show;
 * - shelves across the cabinet, along their span, where plywood is stiffest;
 * - everything else (the box's insides, the back, the toe kick, drawer boxes) free to turn,
 *   so the nester packs them tighter, or along their length if asked.
 * @param {Sizes} s @param {string} name @param {V3} blank @returns {Grain}
 */
export function grainFor(s, name, blank) {
  /** @type {"vertical" | "horizontal" | "any" | "length"} */
  const want = /door$/i.test(name) || name === "Blind panel"
    ? s.grainDoors
    : name === "Drawer front"
      ? // A trash pull-out's front is door-sized and reads as a door: it follows the doors.
        s.layout === "trash" ? s.grainDoors : s.grainFronts
      : name === "Blind stile"
        ? "vertical"
      : name === "Left side" || name === "Right side"
        ? s.grainSides
        : name === "Shelf"
          ? "horizontal"
          : s.grainHidden;
  if (want === "any") return "none";
  if (want === "length") return "length";
  // The face's two directions (the thinnest is the thickness); the longer is the cut list's length.
  const t = blank.indexOf(Math.min(...blank));
  const [a, b] = [0, 1, 2].filter((k) => k !== t);
  const long = blank[a] >= blank[b] ? a : b;
  const axis = want === "vertical" ? 2 : 0;
  return axis === long || ![a, b].includes(axis) ? "length" : "width";
}

/**
 * The parts as one import with every copy at the top level, placed at `at`, so a batch can
 * set each part's grain through the instance it makes (its `groups`, in part order) and then
 * wrap them into the cabinet's component (makeComponent). One undo step either way.
 * @param {Part[]} parts @param {V3 | { linear: number[][], translation: V3 } | undefined} at
 * @param {{ name: string, color: [number, number, number, number] }[]} [materials]
 */
export function flatImportOp(parts, at, materials = []) {
  const place = at && typeof at === "object" && "linear" in at ? at : { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: /** @type {V3} */ (at ?? [0, 0, 0]) };
  const L = place.linear;
  /** @param {V3} p @returns {V3} */
  const apply = (p) => /** @type {V3} */ ([0, 1, 2].map((r) => L[r][0] * p[0] + L[r][1] * p[1] + L[r][2] * p[2] + place.translation[r]));
  /** @type {Record<string, unknown>[]} */
  const nodes = [];
  parts.forEach((p, i) => {
    for (const c of p.copies) nodes.push({ kind: "instance", definition: i, ...(c.name ? { name: c.name } : {}), xform: { linear: L, translation: apply(c.at) } });
  });
  /** @type {Record<string, unknown>} */
  const op = { op: "import", definitions: parts.map((p) => ({ name: p.name, items: [{ ...p.mesh, material: p.material }] })), nodes };
  if (materials.length) op.materials = materials.map((m) => ({ name: m.name, color: m.color }));
  return op;
}

/**
 * Where each door leaf and drawer front stands in the cabinet's own axes (x across from its left
 * side, y 0 at the carcass front with the fronts at negative y, z up), as build() cuts them: the
 * same front box and the same leaves (a pair, one hinged on Hinge side, or a blind corner's
 * single door), so a clearance check reads where the parts are. Null when the cabinet cannot be
 * built. clearance.js reads it; cabinet.test.ts pins it to build().
 * @param {Sizes} s @param {boolean} metric
 * @returns {{ leaves: { hinge: HingeSide, x0: number, x1: number, z0: number, z1: number, y: number, pair: boolean, blind: boolean, no: number }[], drawers: { x0: number, x1: number, z0: number, z1: number, y: number }[], doorBands: number } | null}
 */
export function frontZones(s, metric) {
  const fit = openings(s);
  if (typeof fit === "string") return null;
  const { t, kick, bands } = fit;
  const g = s.gap;
  const overlay = s.front === "overlay";
  const td = doorThick(s);
  const last = bands.length - 1;
  // As build()'s frontBox: an overlay front covers the side but half a gap, in front of the carcass.
  const frontBox = (/** @type {number} */ i, /** @type {number} */ thick) => {
    const band = bands[i];
    if (overlay) {
      const z0 = (i === 0 ? kick : (band.f0 ?? band.z0)) + g / 2;
      const z1 = (i === last ? s.height : (band.f1 ?? band.z1)) - g / 2;
      return { x0: g / 2, x1: s.width - g / 2, z0, z1, y: s.hingeClose === "push" && band.kind === "door" ? -thick - doorStandOff(s) : -thick };
    }
    return { x0: t + g / 2, x1: s.width - t - g / 2, z0: band.z0 + g / 2, z1: band.z1 - g / 2, y: 0 };
  };
  const blind = blindOn(s) ? blindLayout(s, metric) : null;
  const step = shopStepOf(s);
  // A banded front's blank is its outline less a band at each edge: Shop sizes puts the blank on the step.
  const fBand = bandFor(s, "fronts", metric);
  const cut = fBand ? 2 * (fBand.thickness - s.bandPremill) : 0;
  /** @type {{ hinge: HingeSide, x0: number, x1: number, z0: number, z1: number, y: number, pair: boolean, blind: boolean, no: number }[]} */
  const leaves = [];
  const doors = bands.filter((x) => x.kind === "door");
  for (const band of doors) {
    const no = doors.indexOf(band) + 1;
    const fb0 = shopBox(frontBox(bands.indexOf(band), td), step, true, cut, false);
    // An overlay door covers the side only as far as its hinges reach (as build()).
    const reach = (OVERLAY.base + OVERLAY.side) * MM + s.cupDistance;
    const capped = overlay && s.hardware && t - g / 2 > reach + 1e-9;
    const fb = capped ? { ...fb0, x0: t - reach, x1: s.width - t + reach } : fb0;
    const across = fb.x1 - fb.x0;
    const pair = !blind && (s.doors === "two" || (s.doors === "auto" && across > MAX_DOOR));
    /** @type {{ hinge: HingeSide, x0: number, x1: number }[]} */
    const ls = blind
      ? blind.side === "right"
        ? [{ hinge: "left", x0: fb.x0, x1: blind.door }]
        : [{ hinge: "right", x0: blind.door, x1: fb.x1 }]
      : pair
        ? [{ hinge: "left", x0: fb.x0, x1: fb.x0 + (across - g) / 2 }, { hinge: "right", x0: fb.x1 - (across - g) / 2, x1: fb.x1 }]
        : [{ hinge: s.hingeSide, x0: fb.x0, x1: fb.x1 }];
    for (const l of ls) leaves.push({ ...shopBox(l, step, false, cut), z0: fb.z0, z1: fb.z1, y: fb.y, pair, blind: blind !== null, no });
  }
  const drawers = bands
    .map((band, i) => ({ band, i }))
    .filter((x) => x.band.kind === "drawer")
    .map(({ i }) => {
      const fb = shopBox(frontBox(i, s.frontThickness), step, true, cut);
      return { x0: fb.x0, x1: fb.x1, z0: fb.z0, z1: fb.z1, y: fb.y };
    });
  return { leaves, drawers, doorBands: doors.length };
}

/**
 * @param {Sizes} s
 * @param {boolean} metric
 * @returns {{ parts: Part[], rows: string[][], runner: RunnerLength | null, holes: number, room: BinRoom | null }}
 */
function build(s, metric) {
  const wrong = validate(s, metric);
  if (wrong) throw new Error(wrong);
  const fit = openings(s);
  if (typeof fit === "string") throw new Error(fit);
  const { t, kick, innerW, innerD, floor, ceiling, bands, zones = [], dividers = [], seams = [] } = fit;
  /** Stacked boxes (sections.js): each section a box of its own, and `seams` the planes they meet at. */
  const stackOn = seams.length > 0;
  /** Each box, bottom to top: the underside of its bottom (`z0`), the top of its top (`z1`), where its sides start (`edge`: the
   * floor under a toe kick) and its number in a stack (0: the cabinet is one box). */
  const boxSpans = [kick, ...seams].map((z0, i) => ({ z0, z1: seams[i] ?? s.height, edge: i ? z0 : 0, n: stackOn ? i + 1 : 0 }));
  /** A part's name in its box: "Box 2 left side" in a stack, "Left side" in one box. @param {number} n @param {string} name */
  const inBox = (n, name) => (n ? `Box ${n} ${name[0].toLowerCase()}${name.slice(1)}` : name);
  /** A height on a side as a row says it: in a stack, on the box's own piece and from that piece's bottom edge.
   * @param {string} name @param {number} z */
  const onSide = (name, z) => {
    const b = stackOn ? boxSpans.find((x) => z > x.edge && z < x.z1) : undefined;
    return b ? { who: inBox(b.n, name), up: z - b.edge } : { who: name, up: z };
  };
  // The doors' own thickness (td): their sheet's when the cabinet names one, else the carcass's (t).
  const td = doorThick(s);
  const g = s.gap;
  // The carcass-class sheets by name (a cabinet on a project sheet names it: stockMaterial).
  const carcassName = stockMaterial("carcass", s.stock).name;
  const doorsName = stockMaterial("doors", s.stock, s.doorStock).name;
  const frontsName = stockMaterial("drawerFronts", s.stock, s.doorStock).name;
  const stop = s.dadoStop;
  // A through dado runs out of the cabinet's front: no stop, and the rails have no front notch.
  const throughDados = s.dados && s.dadoEnd === "through";
  const overlay = s.front === "overlay";
  const bT = s.backThickness;
  const grooved = s.back && s.backMount === "groove";
  const bgd = s.backGrooveDepth;
  /** Front face of the back, and its height range (in the grooves). */
  const yb0 = innerD;
  const zb0 = kick + t - bgd;
  const zb1 = s.height - t + bgd;
  /** @type {Part[]} */
  const parts = [];
  /** @type {string[][]} */
  const rows = [];
  /** Each part copy's outline cuts (outlineCuts), for the shop sheet's list of non-rectangles. @type {{ who: string, why: string, fix: string, notch: boolean }[]} */
  const outlines = [];

  /**
   * One definition per distinct part: same name, blank and cuts. Parts that differ (the top
   * drawer front is taller) are separate definitions with the same name.
   *
   * Sizes, cuts and the copy's place are the finished part's. With banded `edges`, the part
   * becomes its blank (bandPart): each banded edge cut short by its band, every cut where it was,
   * the copy moved in to the blank's corner; and it carries its banding (the edges, and the band
   * by the metre, with waste, for the shopping list).
   * @param {string} name @param {string} material @param {V3} size @param {Prism[]} prisms @param {Hole[]} holes
   * @param {{ at: V3, name?: string }} copy @param {BomItem[]} [bom] what is bought for each copy (hardware)
   * @param {{ edge: EdgeName, band: Band }[]} [edges] its banded edges
   */
  const add = (name, material, size, prisms, holes, copy, bom = [], edges = []) => {
    for (const c of outlineCuts(size, prisms)) outlines.push({ who: copy.name ?? name, ...c });
    let blank = size;
    let cuts = prisms;
    let drills = holes;
    let place = copy;
    /** @type {{ finished?: V3, offset?: V3, bands?: PartBand[] }} */
    let banded = {};
    if (edges.length) {
      const b = bandPart(name, size, prisms, holes, edges, s.bandPremill, shopStepOf(s));
      blank = b.blank;
      cuts = b.prisms;
      drills = b.holes;
      place = { ...copy, at: /** @type {V3} */ (copy.at.map((v, k) => v + b.move[k])) };
      banded = { finished: b.finished, offset: b.offset, bands: b.bands };
      bom = [...bom, ...bandBom(b.bands)];
    }
    // Rounded to a micrometre: two fronts a float apart are the same part.
    const key = JSON.stringify(edges.length ? [name, blank, cuts, drills, bom, banded] : [name, blank, cuts, drills, bom], (_k, v) => (typeof v === "number" ? Math.round(v * 1e6) : v));
    let part = /** @type {Part & { key?: string } | undefined} */ (parts.find((p) => /** @type {Part & { key?: string }} */ (p).key === key));
    if (!part) {
      let mesh;
      try {
        mesh = partMesh(name, blank, cuts, drills);
      } catch (e) {
        throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
      part = { name, material, blank, copies: [], mesh, grain: grainFor(s, name, blank), ...(bom.length ? { bom } : {}), ...banded };
      Object.defineProperty(part, "key", { value: key, enumerable: false });
      parts.push(part);
    }
    part.copies.push(place);
    drilled += holes.length;
  };
  // --- edge banding: which band each kind of part takes (bandFor), and what it buys -----------
  const bandFronts = bandFor(s, "fronts", metric) ?? null;
  /** A banded front's two bands, which Shop sizes keeps out of the step (shopBox). */
  const frontCut = bandFronts ? 2 * (bandFronts.thickness - s.bandPremill) : 0;
  const bandCarcass = bandFor(s, "carcass", metric) ?? null;
  const bandShelves = bandFor(s, "shelves", metric) ?? null;
  /** A front's four edges, or a part's front edge, in a band (none when it is not banded).
   * @param {Band | null} band @param {EdgeName[]} which */
  const edgesIn = (band, which) => (band ? which.map((edge) => ({ edge, band })) : []);
  const bandSet = bandList(s, metric);
  /**
   * Each band a part takes, by the metre for each copy: every banded edge's whole run (an
   * edgebander runs the band across a notch at an end, a side's toe kick or a rail's tongue, and
   * it is trimmed off by hand there) plus the waste per banded side (Microvellum's 1 in to start),
   * rounded up to the millimetre. Microvellum's 5% is the shopping list's banding overage, applied
   * once to the total. @param {PartBand[]} on @returns {BomItem[]}
   */
  const bandBom = (on) =>
    [...new Set(on.map((e) => e.band))].map((n) => {
      const edges = on.filter((e) => e.band === n);
      const metres = edges.reduce((m, e) => m + e.run + s.bandWasteEnd, 0);
      return /** @type {BomItem} */ ({ item: `Edge banding, ${bandSet[n - 1].label}`, qty: Math.ceil(metres * 1000 - 1e-6) / 1000, unit: "m" });
    });
  let drilled = 0;
  /** @param {string} part @param {string} where @param {string} hole @param {string} depth @param {string} how */
  const note = (part, where, hole, depth, how) => rows.push([part, where, hole, depth, how]);
  /** @param {string} part @param {V3} size @param {Prism[]} prisms @param {Hole} h @param {string} what @param {string} [fix] */
  const placeHole = (part, size, prisms, h, what, fix = "Change the sizes, or turn hardware holes off.") => {
    if (!holeClear(size, prisms, h)) throw new Error(`${part}: the ${what} lands on a dado, a joint or an edge. ${fix}`);
    return h;
  };

  // --- the carcass -------------------------------------------------------------------------
  /** Rails the sides are grooved for; `front` is where a rail starts when it is not at the
   * cabinet's front (a shelf behind an inset door), and its dado stops that much later.
   * `rear` is where a rail ends when it does not run to the back.
   * @type {{ z: number, name: string, front?: number, rear?: number }[]} */
  /** `full`: a stacked box's top or bottom, which runs front to back as the cabinet's own do.
   * @type {{ z: number, name: string, front?: number, rear?: number, full?: boolean }[]} */
  const rails = stackOn
    ? [{ z: kick, name: inBox(1, "Bottom"), full: true }, { z: s.height - t, name: inBox(boxSpans.length, "Top"), full: true }]
    : [{ z: kick, name: "Bottom" }, { z: s.height - t, name: "Top" }];
  /** A farmhouse sink: its front stretcher is under the bowl, and the rear one stops behind it. */
  const apron = apronOn(s) ? apronLayout(s, grooved ? s.depth : innerD, stretcherWidth(s, metric)) : null;
  if (apron) {
    rails[1].front = Math.max(0, apron.rear[0] - stop - s.bit);
    rails.push({ z: apron.under, name: "Front stretcher", rear: stretcherWidth(s, metric) + s.bit });
  }
  /** Each space with shelves: a cabinet in sections can have several. */
  const spaces = s.layout === "sections" ? zones.filter((z) => z.inside === "shelves" && z.count > 0).map((z) => ({ z0: z.z0, z1: z.z1, zs: spread(z.z0, z.z1, z.count, t) })) : shelfSpaces(s, floor, ceiling, bands);
  const shelfZs = spaces.flatMap((x) => x.zs);
  const fixedShelves = s.shelfType === "fixed";
  // An inset door stands inside the opening, in the first thickness of its depth: the shelves
  // behind it start behind the door. (An overlay door is in front of the cabinet.)
  // A blind corner base's shelves are set back the same: they clear the blind stile (t thick, at the front).
  const blind = blindOn(s) ? blindLayout(s, metric) : null;
  const shelfFront = blind && shelfZs.length ? t + DOOR_ROOM : !overlay && shelfZs.length && bands.some((x) => x.kind === "door") ? td + DOOR_ROOM : 0;
  // Fixed shelves sit in dados; adjustable ones sit on pins.
  if (fixedShelves) shelfZs.forEach((z, i) => rails.push({ z, name: `Shelf ${i + 1}`, front: shelfFront }));
  if (stackOn) dividers.forEach((z, i) => rails.push({ z, name: inBox(i + 1, "Top"), full: true }, { z: z + t, name: inBox(i + 2, "Bottom"), full: true }));
  else dividers.forEach((z, i) => rails.push({ z, name: `Divider ${i + 1}`, front: shelfFront }));
  // Shop sizes: each part a person measures rounded down to the step, by letting a gap the planner already leaves grow (never
  // shrink), half on each side: under a rail's tongues, round a loose shelf, at a panel's groove floors. Off (0): as always.
  const step = shopStepOf(s);
  /** How much a length loses to the step, half each side. @param {number} m */
  const spare = (m) => (m - shopDown(m, step)) / 2;
  // Rails, fixed shelves and nailers stop short of their dados' floors by RELIEF, and by more with Shop sizes. Butt-jointed
  // rails set the box's width: they are never shortened.
  const tongue = s.dados ? s.dadoDepth - RELIEF - spare(innerW + 2 * (s.dadoDepth - RELIEF)) : 0;
  // The front notch is the stop plus the bit, and 1/32 in more: a bit a little larger than the one
  // named still clears the dado's round end (it is tangent to it otherwise).
  const notchLen = stop + s.bit + PANEL_GAP;
  /** Rear nailers (hanging rails): under the top, and over the bottom, at the rear edge. */
  const nailers = /** @type {{ name: string, part: string, z0: number, z1: number }[]} */ ([]);
  // A stacked box has its own: each box is fastened to the wall by itself.
  for (const b of boxSpans) {
    if (s.nailers !== "none") nailers.push({ name: inBox(b.n, "Top nailer"), part: "Top nailer", z0: b.z1 - t - s.nailerHeight, z1: b.z1 - t });
    if (s.nailers === "both") nailers.push({ name: inBox(b.n, "Bottom nailer"), part: "Bottom nailer", z0: b.z0 + t, z1: b.z0 + t + s.nailerHeight });
    const room = b.z1 - b.z0 - 2 * t;
    if (stackOn && !(room > (s.nailers === "both" ? 2 : s.nailers === "none" ? 0 : 1) * s.nailerHeight)) throw new Error(`Box ${b.n} is ${both(room)} tall inside, too short for its ${s.nailers === "both" ? "nailers" : "nailer"}: make its section taller, or the nailers shorter.`);
  }
  /** The back's groove across the depth (y), the back plus the fit. */
  const backY = /** @type {[number, number]} */ ([yb0 - backClearance(s) / 2, yb0 + bT + backClearance(s) / 2]);
  /** A shelf stops at the back; with no back but nailers, at the nailers' face. */
  const shelfReach = grooved ? yb0 - PANEL_GAP : !s.back && nailers.length ? s.depth - t - PANEL_GAP : innerD;
  // With Shop sizes a shelf's rear edge comes forward to put its depth on the step.
  const shelfDepth = shelfFront + shopDown(shelfReach - shelfFront, step);
  if (shelfFront && !(shelfDepth - shelfFront > 2 * t)) throw new Error(blind ? "The shelves have no depth left behind the blind stile. Make the cabinet deeper." : "The shelves have no depth left behind the inset door. Make the cabinet deeper, or use overlay fronts.");
  // Shelf slots: dados open at the front, stopped short of the back, a row of them up each side.
  const slotted = s.shelfType === "slots" && shelfZs.length > 0;
  const slotStep = s.slotStep ?? slotStepStart(metric);
  /** Each slot's bottom face, laid out once the hinges are placed: no slot goes under a plate. @type {number[]} */
  let slotZs = [];
  /** Where a slot stops at the back: 3 mm in front of the back's groove (or the back), and at least the dado stop in from the rear edge. */
  const slotEnd = Math.min(s.depth - s.dadoStop, (grooved ? backY[0] : yb0) - WEB);
  const slotTongue = s.dadoDepth - RELIEF - spare(innerW + 2 * (s.dadoDepth - RELIEF));
  /** A loose shelf in slots stops short of their round ends (the bit's radius) and a sliver more. */
  const slotShelfBack = shelfFront + shopDown(Math.min(shelfDepth, slotEnd - s.bit / 2 - PANEL_GAP) - shelfFront, step);
  if (slotted && !(slotShelfBack - shelfFront > 2 * t)) throw new Error("The cabinet is too shallow for shelves in slots stopped short of the back. Make it deeper.");

  const sideSize = /** @type {V3} */ ([t, s.depth, s.height]);
  /** Prisms of a side whose inner face is at x = `inner` (0 or t). @param {number} inner */
  const sidePrisms = (inner) => {
    /** @param {number} d */
    const xs = (d) => (inner === 0 ? [0, d] : [t - d, t]);
    /** @type {Prism[]} */
    const out = [];
    if (s.dados) {
      const [x0, x1] = xs(s.dadoDepth);
      for (const r of rails) out.push({ min: [x0, (throughDados ? 0 : stop) + (r.front ?? 0), r.z - s.fit / 2], max: [x1, r.rear ?? s.depth, r.z + t + s.fit / 2] });
    }
    if (grooved) {
      const [x0, x1] = xs(bgd);
      // The groove's blind ends are rounded by the bit, up to half the groove's width past where
      // they are cut: the back's square corners stop short of them by that much. They stay inside
      // the dados of the top and bottom rails, so nothing breaks out of the side's edges.
      // A stacked box's back is its own, in its own grooves: one stretch of groove a box.
      for (const b of boxSpans) {
        const [gz0, gz1] = grooveEndsIn(s, b.edge, b.z0, b.z1);
        out.push({ min: [x0, backY[0], gz0], max: [x1, backY[1], gz1] });
      }
    }
    if (s.dados) {
      const [x0, x1] = xs(s.dadoDepth);
      // Where the nailer's dado ends: half a bit forward of the nailer's face when that stays behind the
      // back's groove (nailerExtends), else at the face.
      const front = s.depth - t - s.fit / 2 - (nailerExtends(s) ? s.bit / 2 : 0);
      for (const nl of nailers) out.push({ min: [x0, front, nl.z0 - s.fit / 2], max: [x1, s.depth, nl.z1 + s.fit / 2] });
    }
    if (s.base === "toekick") out.push({ min: [0, 0, 0], max: [t, s.toeSetback, kick], why: "toe-kick notch", fix: "choose Toe kick > None (on a separate base) for straight sides" });
    for (const z of slotZs) out.push(slotPrism(inner, z));
    return out;
  };
  /** One shelf slot in a side whose inner face is at `inner`: from the front edge to its stop. @param {number} inner @param {number} z its bottom face @returns {Prism} */
  const slotPrism = (inner, z) => {
    const [x0, x1] = inner === 0 ? [0, s.dadoDepth] : [t - s.dadoDepth, t];
    return { min: [x0, 0, z - s.fit / 2], max: [x1, slotEnd, z + t + s.fit / 2], trimOut: true };
  };
  /** @type {{ left: Hole[], right: Hole[] }} */
  const sideHoles = { left: [], right: [] };
  /** Each hinge plate's centre height, by side: no shelf pin goes under a plate. */
  const plates = { left: /** @type {number[]} */ ([]), right: /** @type {number[]} */ ([]) };
  /** What each side hole is for, to name the one a new hole would run into. */
  const sideWhat = { left: /** @type {string[]} */ ([]), right: /** @type {string[]} */ ([]) };
  /** @param {"left" | "right"} which @param {number} y @param {number} z @param {string} what @param {string} [fix] @param {{ dia: number, depth: number, through?: boolean }} [kind] */
  const sideHole = (which, y, z, what, fix, kind = SYS) => {
    const inner = which === "left" ? t : 0;
    const part = `${which === "left" ? "Left" : "Right"} side`;
    const h = /** @type {Hole} */ ({ axis: 0, at: inner, inward: which === "left" ? -1 : 1, center: [y, z], radius: (kind.dia * MM) / 2, depth: kind.through ? t : kind.depth * MM, ...(kind.through ? { through: true } : {}) });
    // A hinge plate and a runner both want the 37 mm line: two holes must keep wood between them.
    const hit = sideHoles[which].findIndex((o) => Math.hypot(o.center[0] - y, o.center[1] - z) < o.radius + h.radius + WEB - 1e-9);
    if (hit >= 0) throw new Error(`${part}: the ${what} runs into the ${sideWhat[which][hit]}. Change the hinge inset or the drawer sizes, or turn hardware holes off.`);
    sideHoles[which].push(placeHole(part, sideSize, sidePrisms(inner), h, what, fix));
    sideWhat[which].push(what);
  };

  // --- dowels or Confirmat screws: each rail's joint with the sides ---------------------------
  /** Where the top and the bottom end at the rear: the rear edge when they carry the back's groove. */
  const railEnd = grooved ? s.depth : innerD;
  /**
   * Each rail the sides are joined to by dowels or Confirmat screws, with no blind dados: its
   * name (the copy's), its height, its front and rear (`ya`, `yb`) and where the holes go along it
   * from its front edge (dowelLayout). The face holes go in both sides now, before any hardware
   * or pin hole, so those keep their wood to them; the rails' edge holes are listed for a jig.
   * @type {{ z: number, name: string, ya: number, yb: number, at: number[] }[]}
   */
  const joints = [];
  const fastener = s.dados ? "none" : s.fastener;
  if (fastener !== "none") {
    /** @type {{ z: number, name: string, ya: number, yb: number }[]} */
    const spans = [];
    const sw = stretcherWidth(s, metric);
    for (const r of rails) {
      if (apron && r.name === "Top") spans.push({ z: r.z, name: "Rear stretcher", ya: apron.rear[0], yb: apron.rear[1] });
      else if (apron && r.name === "Front stretcher") spans.push({ z: r.z, name: r.name, ya: 0, yb: sw });
      else if (r.name === "Top" && s.top === "stretchers") spans.push({ z: r.z, name: "Front stretcher", ya: 0, yb: sw }, { z: r.z, name: "Rear stretcher", ya: railEnd - sw, yb: railEnd });
      else if (r.name === "Top" || r.name === "Bottom" || r.full) spans.push({ z: r.z, name: r.name, ya: 0, yb: railEnd });
      else spans.push({ z: r.z, name: r.name, ya: shelfFront, yb: shelfDepth });
    }
    const kind = fastener === "dowels" ? { dia: DOWEL.dia, depth: DOWEL.face } : { dia: CONFIRMAT.through, depth: 0, through: true };
    const what = fastener === "dowels" ? "dowel hole" : "Confirmat hole";
    for (const j of spans) {
      const at = dowelLayout(j.yb - j.ya);
      const word = jointWord(j.name);
      if (typeof at === "string") throw new Error(`The ${word} is ${at}. ${/stretcher/.test(j.name) ? "Make the stretchers wider, use a full top, or use blind dados." : "Make the cabinet shallower, or use blind dados."}`);
      // The rear hole (the last of `at`) can land in a grooved back's groove: say so, and say what to change.
      const grooved = !!s.back && s.backMount === "groove";
      at.forEach((y, i) => {
        const fix = grooved && i === at.length - 1
          ? `Change the back's inset (now ${both(backInsetOf(s))}): the rear hole is ${DOWEL.setback} mm in from the rail's back edge and may land in the back's groove. Or change the sizes, or use blind dados.`
          : "Change the sizes, or use blind dados.";
        for (const which of /** @type {const} */ (["left", "right"])) sideHole(which, j.ya + y, j.z + t / 2, `${what} for the ${word}`, fix, kind);
      });
      joints.push({ ...j, at });
    }
  }

  /** What a rail's two joints take, for the shopping list: each end's dowels or Confirmat screws,
   * on the rail (the part they go into). @param {string} copyName @returns {BomItem[]} */
  const jointBom = (copyName) => {
    const j = joints.find((x) => x.name === copyName);
    if (!j) return [];
    const qty = 2 * j.at.length;
    if (fastener === "dowels") return [{ item: DOWEL_ITEM, qty, unit: "each" }];
    const len = String(s.confirmatLength);
    return [{ item: `Häfele self-countersinking Confirmat connector, 7 x ${len} mm, pointed tip, Pozi drive size 3, zinc-plated`, sku: CONFIRMAT.lengths[len].sku, qty, unit: "each" }];
  };

  // --- the shopping list: hardware that rides on the part it goes on (HARDWARE) -------------
  /**
   * A door's hinges, their mounting plates (one each) and the screws that hold a screw-on hinge's
   * cup to the door. @param {number} count @returns {BomItem[]}
   */
  const hingeBom = (count) => {
    const screw = HARDWARE.hingeScrew[s.catalog];
    const qty = HARDWARE.hingeScrew.perHinge * count;
    if (s.hingeClose === "push") {
      /** @type {BomItem[]} */
      const set = [
        { item: "Blum CLIP top 110° free swing, full overlay, screw-on", sku: "70T3550.TL", qty: count, unit: "each" },
        plateBom(count),
        { item: "Blum TIP-ON short magnetic opener with screw-on catch and catch screw", sku: "956.1004", qty: 1, unit: "each" },
        { item: "Blum TIP-ON short in-line adapter", sku: "956.1201", qty: 1, unit: "each" },
        { ...HARDWARE.hingeScrew.us, qty: s.catalog === "us" ? qty + 2 : 2, unit: "each" },
      ];
      if (s.catalog !== "us") set.push({ ...screw, qty, unit: "each" });
      return set;
    }
    const hinge = HARDWARE.hinge[s.hingeClose][overlay ? "overlay" : "inset"];
    return [
      { item: hinge.item, sku: hinge.sku, qty: count, unit: "each" },
      plateBom(count),
      { item: screw.item, sku: screw.sku, qty, unit: "each" },
    ];
  };
  /**
   * One mounting plate per hinge. Its part number only where this plugin drills its two 5 x 11.5
   * mm holes (an overlay door, hardware holes on) and the Overlay row settles on a 0 mm plate;
   * otherwise in words, as the runner screws are when their holes are not drilled here.
   * @param {number} count @returns {BomItem}
   */
  const plateBom = (count) => {
    if (!overlay) return { item: "Blum CLIP mounting plate for an inset door, as Blum's inset table gives", qty: count, unit: "each" };
    const plate = overlayPlate();
    const height = plate === null ? "height to match the overlay" : `${plate} mm`;
    if (!s.hardware) return { item: `Blum CLIP mounting plate, frameless, ${height}, fixing to suit the holes you drill`, qty: count, unit: "each" };
    if (plate === 0) return { item: HARDWARE.plate.item, sku: HARDWARE.plate[s.catalog], qty: count, unit: "each" };
    return { item: `Blum CLIP mounting plate, frameless, ${height}, system screws`, qty: count, unit: "each" };
  };
  /**
   * The plate height an overlay door's hinges go on (mm), as the Overlay row works it out
   * (overlayText): 0 when the overlay is matched on a 0 mm plate, the hinge's reach is the limit
   * (worked out on a 0 mm plate), a boring distance on a 0 mm plate matches it, or the side screw
   * takes up the rest; the thinnest plate that matches with a boring distance otherwise; null when
   * none does.
   */
  const overlayPlate = () => {
    const want = t - g / 2;
    const reach = (OVERLAY.base + OVERLAY.side) * MM + s.cupDistance;
    if (s.hardware && want > reach + 1e-9) return 0;
    const got = OVERLAY.base * MM + s.cupDistance;
    if (Math.abs(want - got) <= 0.5 * MM || Math.abs(want - got) <= OVERLAY.side * MM + 1e-9) return 0;
    const way = OVERLAY.plates.find((h) => want / MM - OVERLAY.base + h >= CUP.minK - 1e-9 && want / MM - OVERLAY.base + h <= CUP.maxK + 1e-9);
    return way ?? null;
  };
  /**
   * A pull and its two screws, on the front it goes through. Named by hole spacing and the
   * front's thickness (the screw's length depends on it); no part numbers. `count` pulls (two on a
   * wide drawer) take that many of each.
   * @param {boolean} has @param {number} spacing @param {number} thick @param {number} [count] @returns {BomItem[]}
   */
  const pullBom = (has, spacing, thick, count = 1) =>
    has
      ? [
          { item: `Pull, ${both(spacing)} hole centres`, qty: count, unit: "each" },
          { item: `Pull screw, through a ${both(thick)} front`, qty: 2 * count, unit: "each" },
        ]
      : [];

  /** The runner a box takes with `avail` mm of depth inside: the one picked, or the longest that fits. @param {number} avail @returns {RunnerLength} */
  const runnerFor = (avail) => {
    const R = runnerLine(s);
    if (s.runner) {
      const runner = R.lengths.find((x) => x.nl === s.runner);
      if (!runner) throw new Error(`${R.name} has no ${s.runner} mm runner.`);
      if (runner.minDepth > avail + 1e-6) throw new Error(`A ${runner.nl} mm ${R.name} runner needs ${runner.minDepth} mm inside the cabinet; it has ${Math.floor(avail)} mm. Make the cabinet deeper, or pick another runner Length.`);
      return runner;
    } else {
      const fits = R.lengths.filter((x) => x.minDepth <= avail + 1e-6);
      const runner = fits[fits.length - 1];
      if (!runner) throw new Error(`The cabinet is too shallow for ${R.name}: the shortest runner needs ${R.lengths[0].minDepth} mm inside.`);
      return runner;
    }
  };
  /** What a drawer's (or a tray's) runners take, for the shopping list. @param {RunnerLength} rl @returns {BomItem[]} */
  const runnerBom = (rl) => {
    const R = runnerLine(s);
    // Each drawer's runners, locking devices and their screws ride on its front (one front per
    // drawer); the drilling template and tool set are bought once for the shop.
    const lockPart = R.lock.match(/^T\d+\.\d+(?:\.\d+)?/)?.[0] ?? "";
    const drilled = s.hardware && overlay;
    const us = s.catalog === "us";
    const holes = 2 * rl.screws.length;
    /** @type {BomItem[]} */
    const list = [
      { item: `${R.name} runners, ${rl.nl} mm${us ? ` (${(rl.nl / 25.4).toFixed(0)} in)` : ""}, left and right`, sku: rl.part, qty: 1, unit: "pair" },
      // Blum Inc. numbers the right and left devices; Blum Europe orders one number left and right.
      ...(us
        ? /** @type {BomItem[]} */ ([
            { item: `${R.name} locking device, right`, sku: `${lockPart} R`, qty: 1, unit: "each" },
            { item: `${R.name} locking device, left`, sku: `${lockPart} L`, qty: 1, unit: "each" },
            { item: HARDWARE.lockScrewUs.item, sku: HARDWARE.lockScrewUs.sku, qty: 4, unit: "each" },
          ])
        : /** @type {BomItem[]} */ ([
            { item: `${R.name} locking devices, left and right (order one of each)`, sku: lockPart, qty: 1, unit: "pair" },
            { item: "Locking-device screws for a left and a right device, as Blum's instructions give", qty: 1, unit: "pair" },
          ])),
      drilled
        ? us
          ? { item: HARDWARE.runnerScrewUs.item, sku: HARDWARE.runnerScrewUs.sku, qty: holes, unit: "each" }
          : { item: "Runner screw for a drilled 5 mm System 32 hole, as Blum's instructions give", qty: holes, unit: "each" }
        : { item: "Runner screws for a pair of runners, as Blum's instructions give", qty: 1, unit: "pair" },
      ...HARDWARE.templates[s.catalog].map((x) => /** @type {BomItem} */ ({ item: x.item, sku: x.sku, qty: 1, unit: "each", once: true })),
    ];
    return list;
  };
  /** Pull-out trays, and the strips their runners are on behind a door. */
  const R0 = runnerLine(s);
  const { trays, strips } = trayPlan({
    zones, high: s.trayHigh, t, innerW, side: s.drawerThickness, ...BLUM, ...R0, say: both,
    runner: (back) => runnerFor((innerD - (!s.back && nailers.length ? t : 0) - back) / MM),
  });

  // --- fronts --------------------------------------------------------------------------------
  const last = bands.length - 1;
  /**
   * The front of band i: x0, x1 across the cabinet, z0, z1 up it, y of its front face.
   * Overlay fronts tile the cabinet's face, a gap between them and half a gap at its edges.
   * @param {number} i @param {number} thick
   */
  const frontBox = (i, thick) => {
    const band = bands[i];
    if (overlay) {
      const z0 = (i === 0 ? kick : (band.f0 ?? band.z0)) + g / 2;
      const z1 = (i === last ? s.height : (band.f1 ?? band.z1)) - g / 2;
      return { x0: g / 2, x1: s.width - g / 2, z0, z1, y: s.hingeClose === "push" && band.kind === "door" ? -thick - doorStandOff(s) : -thick };
    }
    return { x0: t + g / 2, x1: s.width - t - g / 2, z0: band.z0 + g / 2, z1: band.z1 - g / 2, y: 0 };
  };
  const pullR = s.pullHole / 2;
  /** A through hole in a front's face (y = 0 is the show face). @param {number} x @param {number} z @param {number} thick */
  const pullHoleAt = (x, z, thick) => /** @type {Hole} */ ({ axis: 1, at: 0, inward: 1, center: [x, z], radius: pullR, depth: thick, through: true });
  /** How many pulls a drawer front `fw` wide takes: two from `drawerTwoAt` wide, else one. @param {number} fw */
  const drawerPullCount = (fw) => (s.drawerTwoAt > 0 && fw >= s.drawerTwoAt - 1e-9 ? 2 : 1);
  /**
   * The drawer front's pulls across `fw`: one centred pair of holes, or, from `twoAt` wide
   * (0: never), one pair centred over each half. Each pair's holes are `spacing` apart. Null when a
   * pair would come within 5 mm of the front's end. @param {number} fw @param {number} spacing @returns {{ n: number, xs: number[] } | null}
   */
  const pullCentres = (fw, spacing) => {
    const n = drawerPullCount(fw);
    if (!(spacing / 2 + pullR < (n === 2 ? fw / 4 : fw / 2) - 5 * MM)) return null;
    const centres = n === 2 ? [fw / 4, (3 * fw) / 4] : [fw / 2];
    return { n, xs: centres.flatMap((c) => [c - spacing / 2, c + spacing / 2]) };
  };

  /** A rail's name as the text says it. @param {string} name */
  const railWord = (name) => (name === "Bottom" ? "bottom" : name === "Top" ? (s.top === "stretchers" ? "front stretcher" : "top") : name.replace(/^Shelf/, "fixed shelf").replace(/^Divider/, "divider").replace(/^Box (\d+) (.*)$/, "$2 of box $1"));
  /**
   * What of the carcass stands behind a pull hole in an overlay front (a side, the bottom, the
   * top or a stretcher, a fixed shelf), where its screw head would land: null, or what it is and
   * where the pull must go instead. The front is `fw` x `fh` at (fx0, fz0); the hole at (x, z) on it.
   * @param {string} front @param {number} fx0 @param {number} fz0 @param {number} fw @param {number} fh @param {number} x @param {number} z
   */
  const pullBehind = (front, fx0, fz0, fw, fh, x, z) => {
    if (!overlay) return null;
    const wx = fx0 + x;
    const wz = fz0 + z;
    for (const [a, b, what] of /** @type {[number, number, string][]} */ ([[0, t, "left side"], [s.width - t, s.width, "right side"]])) {
      if (!(wx + PULL_HEAD > a + 1e-9 && wx - PULL_HEAD < b - 1e-9)) continue;
      const left = a < s.width / 2;
      return `its screw head would land on the ${what}'s front edge behind the ${front}: keep the pull holes at least ${atLeast(left ? b - fx0 + PULL_HEAD : fx0 + fw - a + PULL_HEAD)} from the ${front}'s ${left ? "left" : "right"} edge`;
    }
    for (const rl of rails) {
      const a = rl.z;
      const b = rl.z + t;
      if (!(wz + PULL_HEAD > a + 1e-9 && wz - PULL_HEAD < b - 1e-9)) continue;
      const what = `the ${railWord(rl.name)}'s front edge behind the ${front}`;
      if (a <= fz0 + 1e-9) return `its screw head would land on ${what}: keep the pull holes at least ${atLeast(b - fz0 + PULL_HEAD)} from the ${front}'s bottom edge`;
      if (b >= fz0 + fh - 1e-9) return `its screw head would land on ${what}: keep the pull holes at least ${atLeast(fz0 + fh - a + PULL_HEAD)} from the ${front}'s top edge`;
      return `its screw head would land on ${what}: keep the pull holes off the band ${both(a - fz0 - PULL_HEAD)} to ${both(b - fz0 + PULL_HEAD)} up the ${front}`;
    }
    return null;
  };
  /** The hinge plates' centre heights on either side, inset or overlay: no loose shelf rests on one. */
  /** @type {number[]} */
  const hingeAt = [];

  const doorBands = bands.filter((x) => x.kind === "door");
  for (const doorBand of doorBands) {
    const doorNo = doorBands.indexOf(doorBand) + 1;
    // Over each other: the top door is pulled at its bottom, the ones under it at their tops.
    const pullFrom = doorBands.length > 1 ? (doorNo === doorBands.length ? "bottom" : "top") : s.doorPullFrom;
    const fb0 = shopBox(frontBox(bands.indexOf(doorBand), td), step, true, frontCut, false);
    // An overlay door covers the side but half a gap, as far as its hinges reach: Blum's 11 + the
    // boring distance on a 0 mm plate, and the side screw's 2 mm. Past that (thick sides) the door
    // covers what the hinge reaches, and both its outer edges stay in line with the hinge edge.
    const reach = (OVERLAY.base + OVERLAY.side) * MM + s.cupDistance;
    const capped = overlay && s.hardware && t - g / 2 > reach + 1e-9;
    const fb = capped ? { ...fb0, x0: t - reach, x1: s.width - t + reach } : fb0;
    const across = fb.x1 - fb.x0;
    // A blind corner base has one door, hinged away from the corner, whatever Doors and Hinge side say; its blind edge is fixed.
    const pair = !blind && (s.doors === "two" || (s.doors === "auto" && across > MAX_DOOR));
    const leaves = blind
      ? [blind.side === "right" ? { hinge: "left", x0: fb.x0, x1: blind.door } : { hinge: "right", x0: blind.door, x1: fb.x1 }]
      : pair ? [{ hinge: "left", x0: fb.x0, x1: fb.x0 + (across - g) / 2 }, { hinge: "right", x0: fb.x1 - (across - g) / 2, x1: fb.x1 }] : [{ hinge: s.hingeSide, x0: fb.x0, x1: fb.x1 }];
    // Shop sizes: each leaf across on the step (a pair's leaves, a blind corner's door), half off each edge.
    for (const [k, l] of leaves.entries()) leaves[k] = shopBox(l, step, false, frontCut);
    const fh = fb.z1 - fb.z0;
    // Hinges by height, as before (at or above Blum's US chart: 2 to about 940 mm, 3 to 1650,
    // 4 to 2210), and never fewer than Blum's weight bands ask for (2 under 15 lb, 3 to 30, 4 to
    // 45, 5 to 60). Blum's European chart adds one on a door wider than 600 mm ("Load and height
    // data relates to front widths of 600 mm"); Blum Inc.'s does not, and asks instead for the
    // top and bottom hinges to be farther apart than the door is wide. Weight is the plywood's,
    // at 600 kg/m3, plus a pull.
    // With Blum Europe's catalogue the European chart's height bands apply too, and the larger
    // count wins: 2 hinges to about 750 mm, 3 to 1500, 4 to 2100 (catalogue 2024/2025 p. 75,
    // 2027/2028 p. 69). Blum draws those bands as a chart without printed numbers, so they are
    // read from it; taking the larger count means a misread can only add a hinge, never leave
    // one out.
    const usHeight = fh <= 900 * MM ? 2 : fh <= 1600 * MM ? 3 : fh <= 2000 * MM ? 4 : 5;
    const euHeight = fh <= 750 * MM ? 2 : fh <= 1500 * MM ? 3 : fh <= 2100 * MM ? 4 : 5;
    const byHeight = s.catalog === "eu" ? Math.max(usHeight, euHeight) : usHeight;
    const r = (CUP.dia * MM) / 2;
    const cupCenter = CUP.radius * MM + s.cupDistance;
    for (const leaf of leaves) {
      const fw = leaf.x1 - leaf.x0;
      if (blind && !(fw > 2 * t)) throw new Error(`The blind width leaves the door ${both(fw)} wide, no room: make the blind width smaller, or the cabinet wider.`);
      if (!(fw > 2 * t) || !(fh > 2 * t)) throw new Error("The door has no room once the gaps are taken off.");
      if (blind && fw > MAX_LEAF + 1e-9) throw new Error(`A door ${both(fw)} wide sags on its hinges: at most ${metric ? "914 mm" : "36 in"}. Make the blind width larger, or the cabinet narrower.`);
      if (fw > MAX_LEAF + 1e-9) throw new Error(`A door ${both(fw)} wide sags on its hinges: at most ${metric ? "914 mm" : "36 in"}. ${pair ? "Make the cabinet narrower, or two cabinets." : "Choose Double doors, or make the cabinet narrower."}`);
      const kg = fw * fh * td * 600 + 0.3;
      const byWeight = kg <= 6.8 ? 2 : kg <= 13.6 ? 3 : kg <= 20.4 ? 4 : kg <= 27.2 ? 5 : 0;
      if (!byWeight) throw new Error(`The door weighs about ${Math.round(kg)} kg, more than Blum's chart takes on CLIP top hinges (27 kg on five): make it two doors.`);
      const push = s.hingeClose === "push";
      if (push) {
        if (kg > 12) throw new Error("This TIP-ON setup covers doors up to 12 kg. Use a lighter or smaller door.");
        if (pair) throw new Error("Choose a single door for the side-mounted TIP-ON adapter or choose another hinge.");
        if (fh > 1300 * MM + 1e-9) throw new Error("The short TIP-ON takes doors up to 1300 mm tall. Divide the height or change hinges.");
        if (fw > 650 * MM + 1e-9) throw new Error("Keep each TIP-ON door within 650 mm. Split this into narrower cabinets.");
        if (innerD < 53 * MM - 1e-9) throw new Error("Leave 53 mm inside for the short TIP-ON adapter.");
      }
      const wide = (push || s.catalog === "eu") && fw > 600 * MM;
      // For TIP-ON use Blum's 6 / 12 kg guide and the extra hinge over 600 mm
      // in both catalogues. Do not extrapolate past the documented width.
      const count = Math.max(byHeight, push && kg > 6 ? 3 : byWeight) + (wide ? 1 : 0);
      const size = /** @type {V3} */ ([fw, td, fh]);
      const name = pair ? (leaf.hinge === "left" ? "Left door" : "Right door") : "Door";
      /** Its own name, when there are doors over doors. */
      const who = doorBands.length > 1 ? `${name} ${doorNo}` : name;
      /** @type {Hole[]} */
      const holes = [];
      /** @type {[number, number][]} */
      const cups = [];
      if (s.hardware) {
        // The typed inset, or refused: two cups need their own width and 6 mm between them.
        const most = (fh - CUP.dia * MM - 6 * MM) / 2;
        if (!(most > r + 2 * MM)) throw new Error(`${who}: at ${both(fh)} tall the door is too short for two hinge cups. Make it taller, or turn hardware holes off.`);
        if (s.hingeInset > most + 1e-9) throw new Error(`${who}: a hinge inset of ${both(s.hingeInset)} leaves no room for two hinge cups on a door ${both(fh)} tall: make it at most ${atMost(most)}.`);
        if (!(s.hingeInset > r + 2 * MM)) throw new Error(`${who}: the hinge inset must be at least ${atLeast(r + 2 * MM + 0.05 * MM)}, or the cup runs off the door's end.`);
        const inset = s.hingeInset;
        const zs = Array.from({ length: count }, (_, k) => inset + ((fh - 2 * inset) * k) / (count - 1));
        const cx = leaf.hinge === "left" ? cupCenter : fw - cupCenter;
        const which = leaf.hinge === "left" ? "left" : "right";
        const inner = which === "left" ? t : 0;
        const prisms = sidePrisms(inner);
        /**
         * What keeps a cup at cz (door coordinates) from going there, or null. Its plate (inset or
         * overlay: it is on the side either way) never sits across a rail: the bottom, the top or a
         * stretcher, a fixed shelf. An overlay plate's two holes, drilled here, keep their wood to
         * every cut in the side. (Nailers are at the rear, clear of a plate.)
         * @param {number} cz
         */
        const blocker = (cz) => {
          const zc = fb.z0 + cz;
          const rl = rails.find((x) => !(zc + PLATE_HALF <= x.z - s.fit || zc - PLATE_HALF >= x.z + t + s.fit));
          if (rl) return `the ${railWord(rl.name)}`;
          if (strips.some((x) => zc + PLATE_HALF > x.z0 && zc - PLATE_HALF < x.z1)) return "a tray's runner strip";
          const hole = (/** @type {number} */ d) => ({ axis: /** @type {0} */ (0), at: inner, inward: /** @type {1 | -1} */ (which === "left" ? -1 : 1), center: /** @type {[number, number]} */ ([CUP.plateSetback * MM, zc + (d * CUP.plateSpacing * MM) / 2]), radius: (PLATE_HOLE.dia * MM) / 2, depth: PLATE_HOLE.depth * MM });
          if (overlay && ![-1, 1].every((d) => holeClear(sideSize, prisms, hole(d)))) return "a cut in the side";
          return null;
        };
        const inDoor = (/** @type {number} */ z) => z - r >= WEB && z + r <= fh - WEB;
        const apart = (/** @type {number} */ z) => cups.every(([, p]) => Math.abs(p - z) >= CUP.dia * MM + 6 * MM);
        for (const want of zs) {
          // A plate that lands on a rail slides along the door, the least it must, and stays
          // clear of the door's edges and the other cups.
          let cz = NaN;
          for (let step = 0; step <= 150 && Number.isNaN(cz); step++) {
            for (const sign of step ? [1, -1] : [1]) {
              const z = want + sign * step * MM;
              if (inDoor(z) && apart(z) && !blocker(z)) {
                cz = z;
                break;
              }
            }
          }
          if (Number.isNaN(cz)) throw new Error(`${who}: no place for a hinge whose mounting plate clears ${blocker(want) ?? "the other hinges"}. Change the hinge inset or the shelf count, or turn hardware holes off.`);
          cups.push([cx, cz]);
          const why = blocker(want) ?? (!inDoor(want) ? "the door's end" : "the next hinge");
          const moved = Math.abs(cz - want) > 1e-6 ? ` (moved ${Math.round((cz - want) / MM)} mm to clear ${why})` : "";
          // The cup is in the back face (y = td, the door's own thickness), the face against the cabinet.
          holes.push(placeHole(name, size, [], { axis: 1, at: td, inward: -1, center: [cx, cz], radius: r, depth: CUP.depth * MM }, "hinge cup"));
          note(who, `Hinge cup, ${both(cz)} up, centre ${both(cupCenter)} from the hinge edge, back face${moved}`, `${CUP.dia} mm`, `${CUP.depth} mm`, "CNC");
          hingeAt.push(fb.z0 + cz);
          if (overlay) {
            for (const dz of [-CUP.plateSpacing / 2, CUP.plateSpacing / 2]) sideHole(which, CUP.plateSetback * MM, fb.z0 + cz + dz * MM, "hinge plate hole", undefined, PLATE_HOLE);
            plates[which].push(fb.z0 + cz);
            const plate = onSide(which === "left" ? "Left side" : "Right side", fb.z0 + cz);
            note(plate.who, `Hinge plate, 2 holes ${CUP.plateSpacing} mm apart, ${CUP.plateSetback} mm from front, centred ${both(plate.up)} up`, `${PLATE_HOLE.dia} mm`, `${PLATE_HOLE.depth} mm`, "CNC");
          }
        }
        if (leaf === leaves[0]) {
          const why = [`${both(fh)} tall`, `about ${Math.round(kg * 10) / 10} kg`, ...(wide ? ["over 600 mm wide: one more"] : [])].join(", ");
          note(who, `${count} hinges (${why}; Blum's chart by height and weight)`, "-", "-", "Hardware");
          const spread = cups[cups.length - 1][1] - cups[0][1];
          if (push && spread <= fw + 1e-9) throw new Error("TIP-ON needs the outer hinges farther apart than the door width. Reduce the hinge inset or narrow the door.");
          if (spread < fw) note(who, `The top and bottom hinges are ${both(spread)} apart, less than the door is wide (${both(fw)}): Blum asks for more. Pull the hinges toward the ends, or make two doors.`, "-", "-", "Check");
        }
        if (!overlay) note(who, "Hinge mounting plates (inset)", "-", "-", "Not drilled: inset plate position depends on the hinge, see Blum's inset tables");
        else if (leaf === leaves[0]) note("Doors", overlayText(), "-", "-", "Hardware");

        // The pull, on the opening edge (away from the hinges).
        if (push) {
          const side = leaf.hinge === "left" ? "right" : "left";
          note(who, `TIP-ON 956.1201 on the ${side} side at the press point, clear of shelves. Set screws 20 and 37 mm from the finished front edge.`, "606N", "Use adapter", "By hand");
          note(who, "Transfer the screw-on catch position from the opener. Set 2 mm behind the door and test release before fixing.", "956.1004", "Use catch", "By hand");
        } else if (s.doorPull !== "none") {
          const ox = (/** @type {number} */ d) => (leaf.hinge === "left" ? fw - d : d);
          const end = pullFrom === "top" ? fh - s.doorPullEnd : s.doorPullEnd;
          const toward = pullFrom === "top" ? -1 : 1;
          /** @type {[number, number][]} */
          const at =
            s.doorPull === "vertical"
              ? [
                  [ox(s.doorPullEdge), end],
                  [ox(s.doorPullEdge), end + toward * s.doorPullSpacing],
                ]
              : [
                  [ox(s.doorPullEdge), end],
                  [ox(s.doorPullEdge + s.doorPullSpacing), end],
                ];
          for (const [x, z] of at) {
            if (cups.some(([cx2, cz2]) => Math.hypot(x - cx2, z - cz2) < r + pullR + WEB)) throw new Error(`${who}: the pull lands on a hinge cup. Move the pull, or change the hinge inset.`);
            holes.push(placeHole(name, size, [], pullHoleAt(x, z, td), "pull hole", "Move the pull (its distance from the edge and the end), or change its spacing."));
            const hit = pullBehind("door", leaf.x0, fb.z0, fw, fh, x, z);
            if (hit) throw new Error(`${who}: a pull hole is ${both(s.doorPull === "vertical" || x === ox(s.doorPullEdge) ? s.doorPullEdge : s.doorPullEdge + s.doorPullSpacing)} from the opening edge and ${both(pullFrom === "top" ? fh - z : z)} from the ${pullFrom}, and ${hit}.`);
          }
          note(who, `Pull, 2 holes ${both(s.doorPullSpacing)} apart, ${s.doorPull}, the nearer ${both(s.doorPullEnd)} from the ${pullFrom} and ${both(s.doorPullEdge)} from the opening edge`, fmtMm(s.pullHole), "through", "CNC");
        }
      }
      add(name, doorsName, size, [], holes, { at: [leaf.x0, fb.y, fb.z0], name: who }, [...hingeBom(count), ...pullBom(!push && s.doorPull !== "none", s.doorPullSpacing, td)], edgesIn(bandFronts, FRONT_EDGES));
    }

    // A blind corner base: the fixed panel in door plywood beside the door (the door's z-range,
    // its front face, a gap off its edge), and the stile of carcass plywood behind it, flush with
    // the carcass front, between the bottom and the top (or the front stretcher). Butted.
    if (blind) {
      const [px0, px1] = blind.panel;
      const panelSize = /** @type {V3} */ ([px1 - px0, td, fh]);
      add("Blind panel", doorsName, panelSize, [], [], { at: [px0, fb.y, fb.z0], name: "Blind panel" }, [], edgesIn(bandFronts, FRONT_EDGES));
      const stileH = s.height - t - (kick + t);
      // Shop sizes: its height rounded down; it stands on the bottom, screwed through the top into its end.
      // Exact with Shop sizes too: the front stretcher is screwed into its top end, a joint kept tight.
      add("Blind stile", carcassName, [blindStile(metric), t, stileH], [], [], { at: [blind.stile[0], 0, kick + t], name: "Blind stile" });
      for (const r of blindRows(s, metric, { say: both, exact: (m) => exactThickness(m, metric), panelHeight: fh, stileHeight: stileH })) note(r[0], r[1], r[2], r[3], r[4]);
    }

    /**
     * The overlay row: what the door covers of the side, and how the hinge gets there with the
     * boring distance and a frameless plate (0, 3, 6 or 9 mm; overlay = 11 + boring distance -
     * plate), within the side screw's 2 mm. Advice is only what can be done.
     */
    function overlayText() {
      const want = t - g / 2;
      const cover = capped ? reach : want;
      const k = s.cupDistance / MM;
      const got = (OVERLAY.base + k) * MM;
      const head = `Overlay: ${capped ? `the side is ${both(t)}; this door covers ${both(cover)} of it, the most a CLIP top 110 reaches bored ${Math.round(k * 10) / 10} mm from the edge (11 + ${Math.round(k * 10) / 10} on a 0 mm plate, and 2 mm on the side screw), so ${both(want - cover)} more of the side's edge shows than half the gap${s.layout === "mixed" ? "; the drawer fronts, which have no hinge, cover the side but half the gap" : ""}` : `this door covers ${both(want)} of the side; a 0 mm plate with this boring distance gives ${fmtMm(got)} (Blum: 11 + boring distance)`}.`;
      if (capped) {
        const bore = Math.min(CUP.maxK, Math.ceil(((want - (OVERLAY.base + OVERLAY.side) * MM) / MM) * 2) / 2);
        return `${head}${bore > k ? ` Bore at ${bore} mm to cover ${both(Math.min(want, (OVERLAY.base + OVERLAY.side + bore) * MM))}.` : ""} Set the side screw to its full 2 mm.`;
      }
      if (Math.abs(want - got) <= 0.5 * MM) return `${head} Matched.`;
      // The ways to match: a boring distance (3 to 7) on a frameless plate, the thinnest first.
      const ways = OVERLAY.plates.map((h) => ({ h, b: want / MM - OVERLAY.base + h })).filter((w) => w.b >= CUP.minK - 1e-9 && w.b <= CUP.maxK + 1e-9);
      const best = ways[0];
      const bore = best ? `Bore at ${Math.round(best.b * 10) / 10} mm${best.h ? ` on a ${best.h} mm plate` : ""} to match` : "";
      const off = Math.abs(want - got);
      const screw = off <= OVERLAY.side * MM + 1e-9 ? `take up ${fmtMm(off)} with the hinge's side screw` : "";
      if (bore && screw) return `${head} ${bore}, or ${screw}.`;
      if (bore) return `${head} ${bore}.`;
      if (screw) return `${head} ${screw[0].toUpperCase()}${screw.slice(1)}.`;
      return `${head} No boring distance and plate reach it: change the gap or the stock.`;
    }
  }

  // --- drawers -------------------------------------------------------------------------------
  const drawerBands = bands.filter((x) => x.kind === "drawer");
  /** @type {RunnerLength | null} */
  let runner = null;
  /** @type {BinRoom | null} */
  let room = null;
  const kit = s.layout === "trash" && s.trashUnit !== "built" ? TRASH_KITS[s.trashUnit] : null;
  if (kit) {
    // A bought pull-out: it screws to the floor and carries the front on its own brackets. The
    // box only has to be big enough inside; the front is a door-sized panel with its pull.
    const band = drawerBands[0];
    const tf = s.frontThickness;
    const depthIn = innerD - (overlay ? 0 : tf) - (!s.back && nailers.length ? t : 0);
    const highIn = band.z1 - band.z0;
    const need = (/** @type {number} */ inches) => inches * IN;
    if (innerW < need(kit.open.width) - 1e-9) throw new Error(`The ${kit.label} needs ${both(need(kit.open.width))} inside a frameless box; this one is ${both(innerW)} inside. Make the cabinet at least ${both(need(kit.open.width) + 2 * t)} wide.`);
    if (depthIn < need(kit.open.depth) - 1e-9) throw new Error(`The ${kit.label} needs ${both(need(kit.open.depth))} of depth inside; this one has ${both(depthIn)}. Make the cabinet deeper.`);
    if (highIn < need(kit.open.height) - 1e-9) throw new Error(`The ${kit.label} needs ${both(need(kit.open.height))} of height inside; this one has ${both(highIn)}. Make the cabinet taller or the toe kick lower.`);
    note("Trash pull-out", `${kit.label}: screws to the bottom, the front on its door-mount brackets. Needs ${kit.open.width} x ${kit.open.depth} x ${kit.open.height} in inside (W x D x H); this box is ${both(innerW)} x ${both(depthIn)} x ${both(highIn)}. Nothing drilled for it`, "-", "-", "Hardware");
    if (kit.widest !== null && innerW > need(kit.widest) + 1e-9) note("Trash pull-out", `${both(innerW)} inside: the ${kit.label} is listed for openings up to ${kit.widest} in, and is ${kit.unit[0]} in wide. Center it, or make the cabinet narrower`, "-", "-", "Check");
    const fb = shopBox(frontBox(bands.indexOf(band), tf), step, true, frontCut);
    const fw = fb.x1 - fb.x0;
    const fh = fb.z1 - fb.z0;
    const fSize = /** @type {V3} */ ([fw, tf, fh]);
    /** @type {Prism[]} */
    const fPrisms = [];
    /** @type {Hole[]} */
    const fHoles = [];
    if (s.drawerPull === "notch") {
      const W = s.notchWidth;
      const D = s.notchDepth;
      if (!(W > 0 && W < fw - 4 * s.bit)) throw new Error(`The pull-out's front is too narrow for a ${both(W)} finger notch.`);
      if (!(D > 0 && D < fh / 2)) throw new Error("The pull-out's finger notch must be more than 0 and under half the front's height deep.");
      fPrisms.push({ min: [fw / 2 - W / 2, 0, fh - D], max: [fw / 2 + W / 2, tf, fh], why: "finger notch in the top edge", fix: "choose Drawer pull > Centred, Near the top or None" });
      note("Drawer front", `Finger notch ${both(W)} wide, ${both(D)} deep, centred in the top edge`, "-", "through", "CNC (profile)");
    } else if (s.hardware && s.drawerPull !== "none") {
      const z = s.drawerPull === "center" ? fh / 2 : fh - s.drawerPullFromTop;
      const c = pullCentres(fw, s.pullSpacing);
      if (!c) throw new Error(`The pull-out's front is too narrow for pull holes ${both(s.pullSpacing)} apart.`);
      for (const cx of c.xs) fHoles.push(placeHole("Drawer front", fSize, [], pullHoleAt(cx, z, tf), "pull hole", "Move the pull down from the top, or change its spacing."));
      note("Drawer front", `${c.n === 2 ? "Two pulls, 2 holes" : "Pull, 2 holes"} ${both(s.pullSpacing)} apart${c.n === 2 ? " each" : ""}, ${s.drawerPull === "center" ? (c.n === 2 ? "centred over each half" : "centred") : `${both(s.drawerPullFromTop)} down from the top`}`, fmtMm(s.pullHole), "through", "CNC");
    }
    /** @type {BomItem[]} */
    const kitBom = [{ item: kit.item, sku: kit.sku, qty: 1, unit: "each" }];
    add("Drawer front", frontsName, fSize, fPrisms, fHoles, { at: [fb.x0, fb.y, fb.z0], name: "Drawer 1 front" }, [...kitBom, ...pullBom(s.drawerPull === "center" || s.drawerPull === "top", s.pullSpacing, tf, drawerPullCount(fw))], edgesIn(bandFronts, FRONT_EDGES));
  } else if (drawerBands.length) {
    const R = runnerLine(s);
    const ds = s.drawerThickness;
    const tf = s.frontThickness;
    if (!(ds >= R.minSide * MM - 1e-9 && ds <= R.maxSide * MM + 1e-9)) throw new Error(`${R.name} takes drawer sides ${R.sides} thick.`);
    const inside = innerW - BLUM.insideDeduct * MM;
    if (!(inside >= BLUM.minInside * MM)) throw new Error(`The drawers are too narrow: Blum locking devices need an inside drawer width of at least ${BLUM.minInside} mm (6-11/16 in).`);
    const outside = inside + 2 * ds;
    // With no back, the drawers stop in front of the nailers.
    const avail = (innerD - (overlay ? 0 : tf) - (!s.back && nailers.length ? t : 0)) / MM;
    runner = runnerFor(avail);
    const rl = runner;
    // The box's length: the runner's (US), or 10 mm less (Europe); with Shop sizes in inches, Blum's whole inch.
    const nl = boxLength(s, metric, R, rl);
    const shift = R.thinShift && ds <= 13.5 * MM ? R.thinShift : 0;
    // The bottom's groove depth: half the side or 1/4 in, the less. A starting value: no maker's or
    // standard's figure was found (audit 2026-12-05).
    const gd = Math.min(ds / 2, 0.25 * IN);
    const recess = BLUM.bottomRecess * MM;
    /** The bottom's groove, up from the bottom of the box. */
    const gz = /** @type {[number, number]} */ ([recess, recess + bT + s.fit]);
    note("Drawer", `${R.name} ${rl.part}, ${rl.nl} mm${s.catalog === "us" ? ` (${(rl.nl / 25.4).toFixed(0)} in)` : ""} runners; the box is ${mm(nl)} mm long`, "-", "-", "Hardware");
    note("Drawer", R.lock, "-", "-", "Hand");
    // A trash pull-out's bins ride on its front, in words: BINS has the sizes from each maker's
    // drawing, not an order number.
    const binSpec = s.bin === "custom" ? null : BINS[s.bin];
    /** @type {BomItem[]} */
    const binBom =
      s.layout !== "trash"
        ? []
        : [
            {
              item: binSpec ? `Waste bin, ${binSpec.label}: rim ${binSpec.rim[0]} x ${binSpec.rim[1]} in, ${binSpec.height} in tall` : `Waste bin hung by its rim in a ${both(s.binWidth)} x ${both(s.binLength)} cutout (as measured)`,
              qty: s.trashBins === "one" ? 1 : 2,
              unit: "each",
            },
          ];
    const drawerBom = runnerBom(rl);
    note("Drawer box", `Bottom slides in from the back in grooves ${both(bT + s.fit)} wide, ${both(recess)} up; the back sits on it, so the runner passes under the back (no notch)`, "-", both(gd), "CNC (pocket)");
    if (s.wideGroove) note("Drawer box", "Its bottom keeps the fit's groove: the wide one is not offered beside the runner screws and the locking device, whose clearances the sources do not give", "-", "-", "CNC (pocket)");

    drawerBands.forEach((band, i) => {
      const n = i + 1;
      const openingH = band.z1 - band.z0;
      const boxH = floorTo(openingH - R.heightDeduct * MM, metric);
      // The 60 mm least box height is a starting value: no maker's or standard's figure was found (audit 2026-12-05).
      if (!(boxH >= 60 * MM)) throw new Error(`Drawer ${n} is too short: ${R.name} needs the box at least 60 mm tall, ${R.heightDeduct} mm under its opening.`);
      const x0 = t + (innerW - outside) / 2;
      const y0 = overlay ? 0 : tf;
      const z0 = band.z0 + R.bottomClearance * MM;

      // Runner screws in both sides, from Blum's frameless table.
      if (s.hardware && overlay) {
        const zs = band.z0 + R.screwHeight * MM;
        for (const y of rl.screws) {
          for (const which of /** @type {const} */ (["left", "right"])) sideHole(which, (y - shift) * MM, zs, `drawer ${n} runner screw`);
        }
        note("Left and right sides", `Drawer ${n} runner screws at ${rl.screws.map((y) => y - shift).join(", ")} mm from front, ${R.screwHeight} mm above the opening${R.extra ? `. ${R.extra}` : ""}`, `${SYS.dia} mm`, `${SYS.depth} mm`, "CNC");
      } else if (s.hardware) {
        note("Left and right sides", `Drawer ${n} runner screws (inset)`, "-", "-", "Not drilled: inset setback adds the front thickness, see Blum's inset page");
      }

      // The applied front, and where its finger notch is (if it has one).
      const fb = shopBox(frontBox(bands.indexOf(band), tf), step, true, frontCut);
      const fw = fb.x1 - fb.x0;
      const fh = fb.z1 - fb.z0;
      const fSize = /** @type {V3} */ ([fw, tf, fh]);
      /** @type {Prism[]} */
      const fPrisms = [];
      /** @type {Hole[]} */
      const fHoles = [];
      /** @type {Prism[]} */
      const subNotch = [];
      if (s.drawerPull === "notch") {
        const W = s.notchWidth;
        const D = s.notchDepth;
        if (!(W > 0 && W < fw - 4 * s.bit)) throw new Error(`Drawer ${n}'s front is too narrow for a ${both(W)} finger notch.`);
        if (!(D > 0 && D < fh / 2)) throw new Error(`Drawer ${n}'s finger notch must be more than 0 and under half the front's height deep.`);
        fPrisms.push({ min: [fw / 2 - W / 2, 0, fh - D], max: [fw / 2 + W / 2, tf, fh], why: "finger notch in the top edge", fix: "choose Drawer pull > Centred, Near the top or None" });
        // Cut the sub-front behind it lower, so fingers reach behind the front.
        const subTop = fb.z0 + fh - D - FINGER_ROOM - z0;
        if (!(subTop > gz[1] + 10 * MM)) throw new Error(`Drawer ${n} is too short for a ${both(D)} finger notch: the sub-front behind it would reach its bottom groove.`);
        const sx = fb.x0 + fw / 2 - (x0 + ds);
        subNotch.push({ min: [sx - W / 2, 0, subTop], max: [sx + W / 2, ds, boxH], why: "finger notch behind the front", fix: "choose Drawer pull > Centred, Near the top or None" });
        if (i === 0) note("Drawer front", `Finger notch ${both(W)} wide, ${both(D)} deep, centred in the top edge; the sub-front behind is cut ${both(FINGER_ROOM)} lower`, "-", "through", "CNC (profile)");
      } else if (s.hardware && s.drawerPull !== "none") {
        const z = s.drawerPull === "center" ? fh / 2 : fh - s.drawerPullFromTop;
        const c = pullCentres(fw, s.pullSpacing);
        if (!c) throw new Error(`Drawer ${n}'s front is too narrow for pull holes ${both(s.pullSpacing)} apart.`);
        for (const cx of c.xs) {
          fHoles.push(placeHole("Drawer front", fSize, [], pullHoleAt(cx, z, tf), "pull hole", "Move the pull down from the top, or change its spacing."));
          const hit = pullBehind("drawer front", fb.x0, fb.z0, fw, fh, cx, z);
          if (hit) throw new Error(`Drawer ${n}: a pull hole is ${both(fh - z)} from the top of its front and ${both(Math.min(cx, fw - cx))} from its end, and ${hit}.`);
          // The drawer box's sides stand behind the front at its ends: a screw head on one lands on its front edge.
          const wx = fb.x0 + cx;
          const side = /** @type {[number, number, string][]} */ ([[x0, x0 + ds, "left"], [x0 + outside - ds, x0 + outside, "right"]]).find(([a, b]) => wx + PULL_HEAD > a + 1e-9 && wx - PULL_HEAD < b - 1e-9);
          if (side) {
            const need = side[2] === "left" ? x0 + ds + PULL_HEAD - fb.x0 : fb.x0 + fw - (x0 + outside - ds) + PULL_HEAD;
            // A warning, not a refusal: the hole is cut as it was, so nothing that planned before stops.
            note("Drawer front", `Drawer ${n}: a pull hole's screw head would land on the drawer box's ${side[2]} side behind the front: keep the pull holes at least ${both(need)} from the front's ${side[2]} edge, or change the pull's spacing`, "-", "-", "Check");
          }
        }
        note("Drawer front", `${c.n === 2 ? "Two pulls, 2 holes" : "Pull, 2 holes"} ${both(s.pullSpacing)} apart${c.n === 2 ? " each" : ""}, ${s.drawerPull === "center" ? (c.n === 2 ? "centred over each half" : "centred") : `${both(s.drawerPullFromTop)} down from the top`}`, fmtMm(s.pullHole), "through", "CNC");
      }
      add("Drawer front", frontsName, fSize, fPrisms, fHoles, { at: [fb.x0, fb.y, fb.z0], name: `Drawer ${n} front` }, [...drawerBom, ...binBom, ...pullBom(s.drawerPull === "center" || s.drawerPull === "top", s.pullSpacing, tf, drawerPullCount(fw))], edgesIn(bandFronts, FRONT_EDGES));

      // Box: sides run the full length; the sub-front and back sit between them. The bottom
      // slides in under the back, in grooves in the sides and the sub-front.
      /** @param {number} inner */
      const groove = (inner) => /** @type {Prism} */ ({ min: [inner === 0 ? 0 : ds - gd, 0, gz[0]], max: [inner === 0 ? gd : ds, nl, gz[1]] });
      // A trash pull-out: low sides (a tray), the sub-front and back full height as uprights,
      // and a frame between them, at the bins' lip, with a cutout for each bin.
      const trash = s.layout === "trash";
      const sideH = trash ? Math.min(boxH, s.trayHeight) : boxH;
      if (trash && !(sideH >= 60 * MM)) throw new Error("The trash tray's sides must be at least 60 mm (2 3/8 in) tall for the runners' hooks.");
      const dSize = /** @type {V3} */ ([ds, nl, sideH]);
      add("Drawer side", MATERIALS.box.name, dSize, [groove(ds)], [], { at: [x0, y0, z0], name: `Drawer ${n} left` });
      add("Drawer side", MATERIALS.box.name, dSize, [groove(0)], [], { at: [x0 + outside - ds, y0, z0], name: `Drawer ${n} right` });

      /** @type {Prism[]} */
      const subFrame = [];
      /** @type {Prism[]} */
      const backFrame = [];
      if (trash) {
        // The bin: one of Rev-A-Shelf's (its drawing's opening and heights), or measured.
        const spec = s.bin === "custom" ? null : BINS[s.bin];
        const frameTop = spec ? (spec.height - spec.drop) * IN + BIN_FLOOR : s.binHeight;
        const fz1 = gz[1] + frameTop;
        const fz0 = fz1 - ds;
        if (!(fz1 + s.fit / 2 + 10 * MM <= boxH)) throw new Error(`The bins do not fit in height: their frame's top is ${both(frameTop)} above the tray floor, and the pull-out is ${both(boxH - gz[1] - 10 * MM)} tall inside. Make the cabinet taller or pick a shorter bin.`);
        if (spec && !(z0 + fz1 + spec.drop * IN + 3 * MM <= ceiling)) throw new Error(`The bins' rims would reach the cabinet's top: pick a shorter bin.`);
        subFrame.push({ min: [0, ds - gd, fz0 - s.fit / 2], max: [inside, ds, fz1 + s.fit / 2] });
        // At the back the frame's tongue goes through a slot, not into a dado: the back's rear
        // face has the hook holes, and a dado in its front face would need a second setup. The
        // slot runs a bit diameter past the tongue at each end, so its round ends clear it.
        // The frame's margin from the box's sides, 1 in, and webMin below: starting values, no maker's or
        // standard's figure was found (audit 2026-12-05).
        const margin = 1 * IN;
        if (!(inside - 2 * margin > 2 * IN)) throw new Error("The pull-out is too narrow for its bin frame.");
        backFrame.push({ min: [margin - s.bit, 0, fz0 - s.fit / 2 - gz[1]], max: [inside - margin + s.bit, ds, fz1 + s.fit / 2 - gz[1]], why: "slot in the back for the bin frame's tongue" });
        // Frame coordinates: y from the bottom of the sub-front's dado. It spans the opening
        // and runs through the back to its rear face, a tongue between corner notches.
        const open0 = gd - PANEL_GAP;
        const span = nl - 2 * ds;
        const fl = open0 + span + ds;
        const webMin = 0.75 * IN;
        /**
         * The cutouts laid out one way: `turn` puts a bin's long side front to back. Two bins
         * keep enough wood between them that their rims do not meet (1/8 in apart), and every
         * cutout keeps 3/4 in to the frame's edges.
         * @param {boolean} turn
         */
        const layout = (turn) => {
          /** @param {[number, number]} v @returns {[number, number]} */
          const along = (v) => (turn ? [v[1], v[0]] : v);
          const [W, L] = spec ? along(spec.cut).map((v) => v * IN + 2 * CUT_CLEAR) : [s.binWidth, s.binLength];
          const [rimW, rimL] = spec ? along(spec.rim).map((v) => v * IN) : [W, L];
          const middleX = Math.max(webMin, rimW - W + (1 / 8) * IN, (inside - 2 * W) / 3);
          const middleY = Math.max(webMin, rimL - L + (1 / 8) * IN, (span - 2 * L) / 3);
          const edgeX = s.trashBins === "side" ? (inside - 2 * W - middleX) / 2 : (inside - W) / 2;
          const edgeY = s.trashBins === "deep" ? (span - 2 * L - middleY) / 2 : (span - L) / 2;
          return { turn, W, L, cut: spec ? along(spec.cut) : null, middleX, middleY, edgeX, edgeY, fits: edgeX >= webMin - 1e-9 && edgeY >= webMin - 1e-9 };
        };
        // Side by side, bins go long side front to back first; one, or front to back, across.
        // A bin is turned the other way when that is what fits.
        const first = layout(s.trashBins === "side" && !!spec);
        const lay = first.fits || !spec ? first : layout(!first.turn).fits ? layout(!first.turn) : first;
        const { W, L, middleX, middleY, edgeX, edgeY } = lay;
        const mid = open0 + span / 2;
        /** @type {[number, number][]} */
        const centres =
          s.trashBins === "one"
            ? [[inside / 2, mid]]
            : s.trashBins === "side"
              ? [[edgeX + W / 2, mid], [edgeX + W + middleX + W / 2, mid]]
              : [[inside / 2, open0 + edgeY + L / 2], [inside / 2, open0 + edgeY + L + middleY + L / 2]];
        room = {
          across: s.trashBins === "side" ? (inside - 3 * webMin) / 2 : inside - 2 * webMin,
          deep: s.trashBins === "deep" ? (span - 3 * webMin) / 2 : span - 2 * webMin,
        };
        if (!lay.fits) {
          throw new Error(spec
            ? `${s.trashBins === "one" ? `A ${spec.label} bin does` : `Two ${spec.label} bins do`} not fit${s.trashBins === "one" ? "" : s.trashBins === "side" ? " side by side" : " front to back"}, either way round: the frame is ${both(inside)} across and ${both(span)} front to back between the box's uprights, and each rim (${spec.rim[0]} x ${spec.rim[1]} in) needs wood all round. ${s.trashBins === "deep" ? "Two bins front to back need a deeper box than a 533 mm (21 in) runner gives: try them side by side in a wider cabinet, or one bin." : "Pick a smaller bin, one bin, or a wider cabinet."}`
            : `The bins do not fit: each cutout can be at most ${both(room.across)} side to side and ${both(room.deep)} front to back here (3/4 in of wood round each). Change the bins or the cabinet.`);
        }
        const yBack = open0 + span;
        /** @type {Prism[]} */
        const prisms = [
          ...centres.map(([cx, cy]) => /** @type {Prism} */ ({ min: [cx - W / 2, cy - L / 2, 0], max: [cx + W / 2, cy + L / 2, ds], why: "bin cutout" })),
          { min: [0, yBack, 0], max: [margin, fl, ds], why: "back corner notched for the bin frame's tongue", fix: "no setting removes it: the tongue runs through the back's slot" },
          { min: [inside - margin, yBack, 0], max: [inside, fl, ds], why: "back corner notched for the bin frame's tongue", fix: "no setting removes it: the tongue runs through the back's slot" },
        ];
        add("Bin frame", MATERIALS.box.name, [inside, fl, ds], prisms, [], { at: [x0 + ds, y0 + ds - gd + PANEL_GAP, z0 + fz0], name: `Drawer ${n} bin frame` });
        const which = spec && lay.cut ? ` for ${spec.label} bins, long side ${lay.turn ? "front to back" : "across"} (the drawing's minimum opening ${lay.cut.join(" x ")} in, plus 1/32 in each side)` : "";
        note("Bin frame", `${centres.length} bin cutout${centres.length === 1 ? "" : "s"} ${both(W)} x ${both(L)}${which}; the frame's top ${both(frameTop)} above the tray floor${spec ? ` (the rim sits ${spec.drop} in above it, the bin 1/4 in off the floor)` : ""}: in a dado in the sub-front, its tongue through a slot in the back (so the back is cut from one face)`, "-", "through", "CNC (inside profile)");
      }
      add("Drawer sub-front", MATERIALS.box.name, [inside, ds, boxH], [{ min: [0, ds - gd, gz[0]], max: [inside, ds, gz[1]] }, ...subFrame, ...subNotch], [], { at: [x0 + ds, y0, z0], name: `Drawer ${n} sub-front` });
      // Shop sizes: the back's top comes down to the step; it stands on the bottom, so its hook holes do not move.
      const backH = shopDown(boxH - gz[1], step);
      /** @type {Hole[]} */
      const hooks = [];
      if (s.hardware) {
        // The runners' rear hooks: in the back's rear face, 7 mm from each end (the sides' inside
        // faces), 24 mm above the bottom of the box. The back sits on the bottom, so the hole is
        // just above the back's bottom edge: a thick bottom leaves no wood under it.
        const hr = (BLUM.hookDia * MM) / 2;
        const hz = BLUM.hookUp * MM - gz[1];
        if (!(hz - hr >= 1 * MM)) throw new Error(`Drawer ${n}: Blum's rear hook hole is ${BLUM.hookUp} mm up, and the back sits on a ${both(bT)} bottom, so the hole would break out of the back's bottom edge. Use a bottom 6 mm (1/4 in) or thinner, or turn hardware holes off.`);
        if (!(BLUM.hookDepth * MM <= ds - 1 * MM + 1e-9)) throw new Error(`Drawer ${n}: Blum's rear hook hole is ${BLUM.hookDepth} mm deep, too deep for a ${both(ds)} back.`);
        for (const hx of [BLUM.hookIn * MM, inside - BLUM.hookIn * MM]) hooks.push({ axis: 1, at: ds, inward: -1, center: [hx, hz], radius: hr, depth: BLUM.hookDepth * MM });
        if (i === 0) note("Drawer back", `Runner rear hook holes, rear face, ${BLUM.hookIn} mm in from each end (the sides' inside faces), ${BLUM.hookUp} mm above the bottom of the box: thin wood, ${both(hz - hr)} under each and ${both(ds - BLUM.hookDepth * MM)} at its floor`, `${BLUM.hookDia} mm`, `${BLUM.hookDepth} mm`, "CNC");
      }
      add("Drawer back", MATERIALS.box.name, [inside, ds, backH], backFrame, hooks, { at: [x0 + ds, y0 + nl - ds, z0 + gz[1]], name: `Drawer ${n} back` });

      const bw = inside + 2 * (gd - PANEL_GAP);
      const bl = nl - ds + gd - PANEL_GAP;
      // Shop sizes: across, half off each side's groove; front to back, off its rear end, which runs under the back.
      add("Drawer bottom", MATERIALS.back.name, [shopDown(bw, step), shopDown(bl, step), bT], [], [], { at: [x0 + ds - gd + PANEL_GAP + spare(bw), y0 + ds - gd + PANEL_GAP, z0 + recess + s.fit / 2], name: `Drawer ${n} bottom` });
    });
  }

  // --- pull-out trays: a drawer box with no face ------------------------------------------------
  if (trays.length) {
    const R = runnerLine(s);
    const ds = s.drawerThickness;
    if (!(ds >= R.minSide * MM - 1e-9 && ds <= R.maxSide * MM + 1e-9)) throw new Error(`${R.name} takes drawer sides ${R.sides} thick.`);
    // The bottom's groove depth: half the side or 1/4 in, the less. A starting value: no maker's or
    // standard's figure was found (audit 2026-12-05).
    const gd = Math.min(ds / 2, 0.25 * IN);
    const recess = BLUM.bottomRecess * MM;
    const gz = /** @type {[number, number]} */ ([recess, recess + bT + s.fit]);
    const shift = R.thinShift && ds <= 13.5 * MM ? R.thinShift : 0;
    const high = s.trayHigh;
    const hr = (BLUM.hookDia * MM) / 2;
    const hz = BLUM.hookUp * MM - gz[1];
    if (s.hardware && !(hz - hr >= 1 * MM)) throw new Error("The trays' bottoms are too thick for Blum's rear hook holes: use a bottom 6 mm (1/4 in) or thinner, or turn hardware holes off.");
    if (s.hardware && !(BLUM.hookDepth * MM <= ds - 1 * MM + 1e-9)) throw new Error(`Blum's rear hook hole is ${BLUM.hookDepth} mm deep, too deep for a ${both(ds)} tray back.`);
    for (const { n, x, y, z, inside, opening, strip, runner: rl } of trays) {
      runner ??= rl;
      const nl = boxLength(s, metric, R, rl);
      const size = /** @type {V3} */ ([ds, nl, high]);
      const groove = (/** @type {number} */ a) => /** @type {Prism} */ ({ min: [a, 0, gz[0]], max: [a + gd, nl, gz[1]] });
      add("Tray side", MATERIALS.box.name, size, [groove(ds - gd)], [], { at: [x, y, z], name: `Tray ${n} left` });
      add("Tray side", MATERIALS.box.name, size, [groove(0)], [], { at: [x + ds + inside, y, z], name: `Tray ${n} right` });
      add("Tray front", MATERIALS.box.name, [inside, ds, high], [{ min: [0, ds - gd, gz[0]], max: [inside, ds, gz[1]] }], [], { at: [x + ds, y, z], name: `Tray ${n} front` }, runnerBom(rl));
      const hooks = !s.hardware ? [] : [BLUM.hookIn * MM, inside - BLUM.hookIn * MM].map((hx) => /** @type {Hole} */ ({ axis: 1, at: ds, inward: -1, center: [hx, hz], radius: hr, depth: BLUM.hookDepth * MM }));
      add("Tray back", MATERIALS.box.name, [inside, ds, shopDown(high - gz[1], step)], [], hooks, { at: [x + ds, y + nl - ds, z + gz[1]], name: `Tray ${n} back` });
      const [tw, tl] = [inside + 2 * (gd - PANEL_GAP), nl - ds + gd - PANEL_GAP];
      add("Tray bottom", MATERIALS.back.name, [shopDown(tw, step), shopDown(tl, step), bT], [], [], { at: [x + ds - gd + PANEL_GAP + spare(tw), y + ds - gd + PANEL_GAP, z + recess + s.fit / 2], name: `Tray ${n} bottom` });
      if (strip) {
        const long = strips[strips.findIndex((q) => q.trays.includes(n))].long;
        // Shop sizes: shortened at its rear end and its top; the runner's screws keep their places from its front and bottom.
        const sSize = /** @type {V3} */ ([strip, shopDown(long, step), shopDown(2 * R.screwHeight * MM, step)]);
        for (const side of /** @type {const} */ (["left", "right"])) {
          const left = side === "left";
          const holes = !s.hardware ? [] : rl.screws.map((q) => placeHole("Runner strip", sSize, [], /** @type {Hole} */ ({ axis: 0, at: left ? strip : 0, inward: left ? -1 : 1, center: [y + (q - shift) * MM, R.screwHeight * MM], radius: (SYS.dia * MM) / 2, depth: SYS.depth * MM }), "runner screw"));
          add("Runner strip", carcassName, sSize, [], holes, { at: [left ? t : s.width - t - strip, 0, opening], name: `Tray ${n} ${side} strip` });
        }
      } else if (s.hardware) {
        for (const q of rl.screws) for (const which of /** @type {const} */ (["left", "right"])) sideHole(which, (q - shift) * MM, opening + R.screwHeight * MM, `tray ${n} runner screw`);
      }
    }
    const first = trays[0].runner;
    note("Tray", `${R.name} ${first.part}, ${first.nl} mm runners; no face. ${R.lock}`, "-", "-", "Hand");
    note("Tray", `Bottom slides in from the back in grooves ${both(bT + s.fit)} wide, ${both(recess)} up; the back sits on it`, "-", both(gd), "CNC (pocket)");
    if (s.hardware) note(strips.length ? "Runner strip" : "Left and right sides", `Runner screws at ${first.screws.map((q) => q - shift).join(", ")} mm from the tray's front, ${R.screwHeight} mm up`, `${SYS.dia} mm`, `${SYS.depth} mm`, "CNC");
    if (strips.length) note("Runner strip", `Glue and screw one to each side under every tray, flush with the side's front edge: bottoms ${strips.map((q) => both(q.z0 - floor)).join(", ")} up from the cabinet's floor. Screws shorter than the two thicknesses. They keep the trays clear of the open hinges (Blum: 21.5 mm)`, "-", "-", "Hand");
  }

  // --- shelf pins ------------------------------------------------------------------------------
  /** Where each loose shelf rests: the bottom of the shelf. */
  /** @type {number[]} */
  const rests = [];
  let placed = 0;
  if (slotted) {
    // Every slot that fits the space a step apart from its floor, keeps 3 mm of wood to the rails
    // and the next slot, and stays off the hinge plates, the runner strips and every
    // hole in either side: a shelf needs its slot in both.
    for (const { z0, z1 } of spaces) {
      for (let k = 1; z0 + k * slotStep + t + s.fit / 2 <= z1 - s.fit / 2 - WEB + 1e-9; k++) {
        const z = z0 + k * slotStep;
        const [lo, hi] = [z - s.fit / 2, z + t + s.fit / 2];
        if (lo < z0 + s.fit / 2 + WEB - 1e-9) continue;
        if (hingeAt.some((hz) => lo < hz + PLATE_HALF + WEB && hi > hz - PLATE_HALF - WEB)) continue;
        if (strips.some((q) => lo < q.z1 + WEB && hi > q.z0 - WEB)) continue;
        if (!sideHoles.left.every((h) => holeClear(sideSize, [slotPrism(t, z)], h)) || !sideHoles.right.every((h) => holeClear(sideSize, [slotPrism(0, z)], h))) continue;
        slotZs.push(z);
      }
    }
    // Each loose shelf goes in the free slot nearest its place in its space, above the one under it.
    let n = 0;
    for (const { z0, z1, zs } of spaces) {
      const mine = slotZs.filter((z) => z >= z0 && z <= z1);
      // Shelf i of n takes one of slots i to m - n + i, so every shelf above it still has one.
      let from = 0;
      zs.forEach((want, i) => {
        n++;
        const last = mine.length - zs.length + i;
        if (last < from) throw new Error(`Shelf ${n}: no slot left for it${slotZs.length ? "" : " (none fits between the hinge plates and joints)"}. Use fewer shelves, or set the slots closer.`);
        let k = from;
        for (let j = from; j <= last; j++) if (Math.abs(mine[j] - want) < Math.abs(mine[k] - want)) k = j;
        rests.push(mine[k]);
        from = k + 1;
      });
    }
    note("Sides", `${slotZs.length} shelf slots ${both(t + s.fit)} wide, ${both(slotStep)} apart, open at the front, stopped ${both(slotEnd)} from it (the bit leaves a ${both(s.bit / 2)} radius at the stop); none across a hinge plate or a joint`, "-", both(s.dadoDepth), "CNC (pocket)");
    note(shelfZs.length === 1 ? "Shelf" : "Shelves", `${shelfZs.length} loose, slid in from the front: ${both(innerW + 2 * slotTongue)} wide (${both(slotTongue)} in each slot), ${both(slotShelfBack - shelfFront)} deep, stopping short of the slots' round ends. Any slot takes any shelf`, "-", "-", "CNC (profile)");
    if (bandCarcass) note("Sides", "Face the front edge over the slots, then clear each slot's mouth with a flush-trim bit", "-", "-", "Hand");
  }
  for (const { z0, z1, zs } of fixedShelves || slotted ? [] : spaces) {
    const before = placed;
    placed += zs.length;
    // System 32: a row 37 mm from the front, and one at the rear on the same 32 mm grid, 37 mm
    // or more in front of the back. The grid runs the shelves' space at a 32 mm pitch, centred;
    // holes are drilled in a band around each shelf's place (two each way, +-64 mm), as shops
    // do, and any that would meet a hinge plate, a runner screw, a dado or a groove are left
    // out.
    const pitch = PIN.pitch * MM;
    const front = PIN.setback * MM;
    const rear = front + Math.floor((shelfDepth - 2 * front) / pitch + 1e-9) * pitch;
    const ys = rear > front ? [front, rear] : [front];
    const r = (PIN.dia * MM) / 2;
    const full = s.lineBoring === "full";
    /** @type {number[]} */
    let pinZs;
    if (full) {
      // Full height on Blum Process 32's grid (LINE_BORE): 46.5 mm above the bottom of the box,
      // then every 32 mm to the highest at least 56.5 mm below the top; of those, every one in the
      // shelves' space that keeps 3 mm of wood to the rails' faces.
      pinZs = [];
      const lowest = kick + LINE_BORE.bottom * MM;
      const holes = Math.floor((s.height - LINE_BORE.top * MM - lowest) / pitch + 1e-9) + 1;
      for (let k = 0; k < holes; k++) {
        const z = lowest + k * pitch;
        if (z - r - WEB >= z0 - 1e-9 && z + r + WEB <= z1 + 1e-9) pinZs.push(z);
      }
      if (!pinZs.length) throw new Error("The space for adjustable shelves is too short for pin holes: use fixed shelves, or none.");
    } else {
      const count = Math.floor((z1 - z0 - 2 * PIN_END) / pitch + 1e-9) + 1;
      if (count < 1) throw new Error("The space for adjustable shelves is too short for pin holes: use fixed shelves, or none.");
      /** @type {number[]} */
      const grid = [];
      for (let k = 0; k < count; k++) grid.push((z0 + z1) / 2 + (k - (count - 1) / 2) * pitch);
      const nearest = (/** @type {number} */ z) => grid.reduce((a, b, k) => (Math.abs(b - z) < Math.abs(grid[a] - z) ? k : a), 0);
      const keep = new Set(zs.flatMap((z) => Array.from({ length: 2 * PIN_REACH + 1 }, (_, j) => nearest(z) - PIN_REACH + j)).filter((k) => k >= 0 && k < count));
      pinZs = [...keep].sort((a, b) => a - b).map((k) => grid[k]);
    }
    /** The pin heights with every one of their holes drilled, in both sides. */
    const whole = new Map(pinZs.map((z) => [z, 0]));
    let made = 0;
    let missed = 0;
    for (const which of /** @type {const} */ (["left", "right"])) {
      const inner = which === "left" ? t : 0;
      const prisms = sidePrisms(inner);
      for (const y of ys) {
        for (const z of pinZs) {
          // Eight sides: the DXF draws a true circle from the ring's centre and radius either way,
          // and the kernel takes many holes in one face far faster with fewer edges.
          const h = /** @type {Hole} */ ({ axis: 0, at: inner, inward: which === "left" ? -1 : 1, center: [y, z], radius: r, depth: PIN.depth * MM, sides: 8 });
          const underPlate = y === front && plates[which].some((pz) => Math.abs(pz - z) < PLATE_HALF + r);
          if (underPlate || sideHoles[which].some((o) => Math.hypot(o.center[0] - y, o.center[1] - z) < o.radius + r + WEB) || !holeClear(sideSize, prisms, h)) {
            missed++;
            continue;
          }
          sideHoles[which].push(h);
          sideWhat[which].push("shelf pin hole");
          whole.set(z, /** @type {number} */ (whole.get(z)) + 1);
          made++;
        }
      }
    }
    // Each loose shelf rests on the pin height nearest its place that has all its holes, keeps the
    // shelf off every hinge plate (inset or overlay: the plate is on the side either way) and
    // above the shelf under it. None near: refused, never a shelf on three pins or in a hinge.
    let below = -Infinity;
    zs.forEach((z, i) => {
      let best = NaN;
      for (const pz of pinZs) {
        const z0 = pz + r;
        if (whole.get(pz) !== 2 * ys.length || z0 < below - 1e-9) continue;
        if (hingeAt.some((hz) => z0 < hz + PLATE_HALF && z0 + t > hz - PLATE_HALF)) continue;
        if (Number.isNaN(best) || Math.abs(pz - z) < Math.abs(best - z)) best = pz;
      }
      if (Number.isNaN(best)) throw new Error(`Shelf ${before + i + 1}: no pin height near its place has all its pins, clear of the hinge plates${i ? " and above the shelf under it" : ""}. Use fewer shelves, fixed shelves, or change the hinge inset.`);
      rests.push(best + r);
      below = best + r + t;
    });
    const span = full ? `the full height, the lowest ${LINE_BORE.bottom} mm above the bottom of the box and none nearer the top than ${LINE_BORE.top} mm (Blum Process 32's rule)` : `${2 * PIN_REACH + 1} around each shelf`;
    note("Sides", `Shelf pin holes, ${ys.length === 2 ? `rows ${mm(front)} and ${mm(rear)} mm` : `a row ${mm(front)} mm`} from the front, ${span}, ${PIN.pitch} mm apart: ${made}${missed ? ` (${missed} left out where a hinge plate, runner or joint is)` : ""}`, `${PIN.dia} mm`, `${PIN.depth} mm`, "CNC");
  }

  // --- carcass parts ---------------------------------------------------------------------------
  if (!stackOn) {
    add("Left side", carcassName, sideSize, sidePrisms(t), sideHoles.left, { at: [0, 0, 0], name: "Left side" }, [], edgesIn(bandCarcass, ["front"]));
    add("Right side", carcassName, sideSize, sidePrisms(0), sideHoles.right, { at: [s.width - t, 0, 0], name: "Right side" }, [], edgesIn(bandCarcass, ["front"]));
  } else {
    // A stacked cabinet's side is cut at each seam: every box has its own pair. The whole side was laid out first (every dado,
    // groove and hole placed and checked on it), so a piece is the side between two seams, its cuts and holes with it. A seam
    // is the plane two rails' dados meet at, and no hole is within 3 mm of a dado: nothing but those two dados reaches a seam.
    for (const [name, inner, holes, x] of /** @type {[string, number, Hole[], number][]} */ ([["Left side", t, sideHoles.left, 0], ["Right side", 0, sideHoles.right, s.width - t]])) {
      const whole = sidePrisms(inner);
      for (const b of boxSpans) {
        const [lo, hi] = [b.edge, b.z1];
        const cuts = whole.filter((p) => p.max[2] > lo + 1e-9 && p.min[2] < hi - 1e-9).map((p) => ({ ...p, min: /** @type {V3} */ ([p.min[0], p.min[1], Math.max(p.min[2], lo) - lo]), max: /** @type {V3} */ ([p.max[0], p.max[1], Math.min(p.max[2], hi) - lo]) }));
        const drills = holes.filter((h) => h.center[1] - h.radius > lo - 1e-9 && h.center[1] + h.radius < hi + 1e-9).map((h) => ({ ...h, center: /** @type {[number, number]} */ ([h.center[0], h.center[1] - lo]) }));
        add(name, carcassName, [t, s.depth, hi - lo], cuts, drills, { at: [x, 0, lo], name: inBox(b.n, name) }, [], edgesIn(bandCarcass, ["front"]));
      }
      if (holes.some((h) => boxSpans.every((b) => !(h.center[1] - h.radius > b.edge - 1e-9 && h.center[1] + h.radius < b.z1 + 1e-9)))) throw new Error(`${name}: a hole lands on a seam between two boxes. Change the sections' heights.`);
    }
  }

  /**
   * A rail between the sides. The top and the bottom run to the back edge and carry the back's
   * groove (under the top, on the bottom); a shelf stops at the back.
   * @param {number} z @param {string} name @param {string} copyName @param {"top" | "bottom" | "shelf"} kind
   */
  /** @param {number} z @param {string} name @param {string} copyName @param {"top" | "bottom" | "shelf"} kind @param {[number, number]} [ys] its front and rear (a stretcher)
   * @param {boolean} [shows] its front edge shows, and takes the carcass's band (the rear stretcher's does not) */
  const addRail = (z, name, copyName, kind, ys, shows = true) => {
    const len = innerW + 2 * tongue;
    const [ya, yb] = ys ?? (kind === "shelf" ? [shelfFront, shelfDepth] : [0, railEnd]);
    /** @type {Prism[]} */
    const prisms = [];
    // Only a rail at the front of its dado meets the dado's stop (a shelf's dado starts with it). A
    // through dado has no stop: the rail is a plain rectangle, its tongues run out of the front.
    const notch = { why: "notched for stopped dados", fix: "choose Dado ends > Through for straight rails" };
    if (s.dados && !throughDados && (ya === 0 || kind === "shelf")) {
      prisms.push({ min: [0, 0, 0], max: [tongue, notchLen, t], ...notch }, { min: [len - tongue, 0, 0], max: [len, notchLen, t], ...notch });
    }
    // At inset 0 the groove runs out of the rear edge: a rabbet (partMesh cuts it at the blank).
    if (grooved && kind !== "shelf" && backY[0] >= ya - 1e-9 && backY[0] < yb) {
      const [g0, g1] = [backY[0] - ya, backY[1] - ya];
      prisms.push(kind === "top" ? { min: [0, g0, 0], max: [len, g1, bgd] } : { min: [0, g0, t - bgd], max: [len, g1, t] });
    }
    add(name, carcassName, [len, yb - ya, t], prisms, [], { at: [t - tongue, ya, z], name: copyName }, jointBom(copyName), shows ? edgesIn(bandCarcass, ["front"]) : []);
  };
  if (s.top === "stretchers") {
    // Two stretchers under the countertop (open for a sink): the front one notched like a top,
    // the rear one carrying the back's groove.
    const sw = stretcherWidth(s, metric);
    const rear = apron?.rear ?? /** @type {[number, number]} */ ([railEnd - sw, railEnd]);
    if (grooved && !(backY[0] - rear[0] >= 6 * MM)) throw new Error(`The rear stretcher is too narrow to carry the back's groove ${both(backInsetOf(s))} in from the rear: make it wider.`);
    addRail(apron?.under ?? s.height - t, "Front stretcher", "Front stretcher", "top", [0, sw]);
    addRail(s.height - t, "Rear stretcher", "Rear stretcher", "top", rear, false);
    if (apron) {
      for (const [side, x] of /** @type {[string, number][]} */ ([["Left", t], ["Right", s.width - 2 * t]])) {
        const [y0, y1, z0, z1] = apron.rail;
        add("Sink rail", carcassName, [t, y1 - y0, z1 - z0], [], [], { at: [x, y0, z0], name: `${side} sink rail` });
        apron.posts.forEach(([a, b, c, d], i) => add("Sink post", carcassName, [t, b - a, d - c], [], [], { at: [x, a, c], name: `${side} sink post ${i + 1}` }));
      }
      for (const r of apronRows(s, both, rear[1] - rear[0] < sw - 1e-9)) note(...r);
    }
    if (apron) note("Stretchers", `The front one is under the sink, its top ${both(apron.under + t)} from the floor; the rear one is at the top, behind the sink`, "-", "-", "Hand");
    else note("Stretchers", `Two ${both(sw)} wide in place of a top, front and rear${s.dados ? (throughDados ? ": in the rabbet along each side's top (a dado open at the top and the front); the front one is a plain rectangle, the rear one held by the back's groove" : ": in the rabbet along each side's top (a dado open at the top), stopped at the front like the others; the front one notched to the stop, the rear one held by the back's groove") : fastener === "dowels" ? ", dowelled between the sides" : fastener === "confirmat" ? ", screwed between the sides with Confirmat screws" : ", butted between the sides"}`, "-", "-", "CNC (profile)");
    if (sw > s.stretcher + 1e-9) note("Stretchers", `Widened from ${both(s.stretcher)} to ${both(sw)}, the least that takes Häfele's ${DOWEL.upTo[0][1]} ${fastener === "dowels" ? "dowels" : "Confirmat screws"} (${DOWEL.setback} mm from each edge, one between on the ${DOWEL.pitch} mm grid). The Stretcher width setting is kept as you set it.`, "-", "-", "Check");
  } else addRail(s.height - t, "Top", inBox(stackOn ? boxSpans.length : 0, "Top"), "top");
  addRail(kick, "Bottom", inBox(stackOn ? 1 : 0, "Bottom"), "bottom");
  // Stacked: the lower box's top and the upper box's bottom, each as the cabinet's own (front to back, with the back's groove).
  if (stackOn) dividers.forEach((z, i) => (addRail(z, "Top", inBox(i + 1, "Top"), "top"), addRail(z + t, "Bottom", inBox(i + 2, "Bottom"), "bottom")));
  else dividers.forEach((z, i) => addRail(z, "Shelf", `Divider ${i + 1}`, "shelf"));
  if (fixedShelves) shelfZs.forEach((z, i) => addRail(z, "Shelf", `Shelf ${i + 1}`, "shelf"));
  else if (slotted) {
    // Loose shelves in slots: a tongue in each side, square ends, banded on the front only.
    shelfZs.forEach((_, i) => add("Shelf", carcassName, [innerW + 2 * slotTongue, slotShelfBack - shelfFront, t], [], [], { at: [t - slotTongue, shelfFront, rests[i]], name: `Shelf ${i + 1}` }, [], edgesIn(bandShelves, ["front"])));
  } else {
    // Loose shelves on pins, a sliver narrower than the opening so they lift out, each resting
    // on its pins (placed with the pin holes).
    shelfZs.forEach((z, i) => {
      add("Shelf", carcassName, [shopDown(innerW - 2 * PANEL_GAP, step), shelfDepth - shelfFront, t], [], [], { at: [t + PANEL_GAP + spare(innerW - 2 * PANEL_GAP), shelfFront, rests[i] ?? z], name: `Shelf ${i + 1}` }, [{ item: HARDWARE.shelfPin, qty: 4, unit: "each" }], edgesIn(bandShelves, ["front"]));
    });
  }
  if (shelfFront) note(shelfZs.length === 1 ? "Shelf" : "Shelves", `Set back ${both(shelfFront)} from the cabinet's front: ${blind ? `behind the blind stile (${both(t)})` : `behind the inset door (${both(td)})`} and ${blind ? "clear of it" : "its bumpers"}`, "-", "-", "CNC (profile)");
  // A wide shelf: advice only (the woodwork standards' L/144 and the trade magazine's span table, docs/research/design-tips-sources.md); no part changes.
  if (shelfZs.length && innerW > SHELF_SPAN + 1e-9) note(shelfZs.length === 1 ? "Shelf" : "Shelves", `Shelf spans ${both(innerW)}: the Architectural Woodwork Standards allow a sag of the length over 144 (1/4 in in 36 in), and the Journal of Light Construction puts a 3/4 in plywood shelf at 26 in (22 in for canned goods) before it sags visibly. A centre support or a front edge strip is the usual answer (docs/DESIGN-TIPS.md).`, "-", "-", "Check");
  if (throughDados) {
    note("Sides", `Through dados ${both(t + s.fit)} wide, run out of the front edge; rails are plain rectangles (no notches)`, "-", both(s.dadoDepth), "CNC (pocket)");
    note("Rails", `Tongues ${both(tongue)} long, into dados that run out of the front edge: no front corner notch`, "-", "-", "CNC (profile)");
  } else if (s.dados) {
    note("Sides", `Blind dados ${both(t + s.fit)} wide, stop ${both(stop)} from the front`, "-", both(s.dadoDepth), "CNC (pocket)");
    note("Rails", `Tongues ${both(tongue)} long, front corners notched ${both(notchLen)} deep (stop + bit + 1/32 in)`, "-", "through", "CNC (profile)");
  }
  if (joints.length) {
    const dowels = fastener === "dowels";
    /** Places along a joint, as a row lists them: "37, 197, 389 and 553.6 mm", with inches in an inch document. @param {number[]} at */
    const places = (at) => {
      const list = (/** @type {string[]} */ v) => (v.length > 1 ? `${v.slice(0, -1).join(", ")} and ${v[v.length - 1]}` : v[0]);
      return `${list(at.map((y) => String(mm(y))))} mm${metric ? "" : ` (${list(at.map((y) => (y / IN).toFixed(3)))} in)`}`;
    };
    note(dowels ? "Dowels" : "Confirmat screws", dowels
      ? `${DOWEL.dia} mm dowels where each rail meets a side, laid out as Häfele's case-dowelling drawing gives: ${DOWEL.setback} mm from the front and back edges, at least ${DOWEL.upTo.map(([inch, n]) => `${n} up to ${inch} in deep`).join(" and ")}; those between on the ${DOWEL.pitch} mm grid (AWS: dowel joints are "often based on" 32 mm spacing). The holes are the depths Häfele gives for its 8 mm assembly dowel: ${DOWEL.face} mm into the side, ${DOWEL.edge} mm into the edge`
      : `Häfele 7 x ${s.confirmatLength} mm self-countersinking Confirmat screws (${CONFIRMAT.lengths[String(s.confirmatLength)].sku}) where each rail meets a side, at the dowels' places: ${CONFIRMAT_LAYOUT}. A ${CONFIRMAT.through} mm through hole in the side (the nibs under the ${CONFIRMAT.head} mm head cut their own countersink, Häfele: none is cut), a ${CONFIRMAT.pilot} mm pilot in the rail's edge; the heads are on the sides' outer faces`, "-", "-", "Hardware");
    if (dowels && t < DOWEL.minStock * MM - 1e-9) note("Dowels", `Häfele gives its 8 mm assembly dowel, whose depths these are, "for minimum wood thickness ${DOWEL.minStock} mm"; this stock is ${exactThickness(t, metric)}`, "-", "-", "Check");
    /** How far the blank's front edge is inside the finished one (a banded front edge). @param {string} copyName */
    const cutIn = (copyName) => {
      const part = parts.find((p) => p.copies.some((c) => c.name === copyName));
      return part?.offset?.[1] ?? 0;
    };
    for (const j of joints) {
      const word = jointWord(j.name);
      const row = onSide("Left and right sides", j.z + t / 2);
      note(row.who, `${dowels ? "Dowel" : "Confirmat through"} holes for the ${word}: ${j.at.length} at ${places(j.at.map((y) => j.ya + y))} from the front, centred ${both(row.up)} up`, `${dowels ? DOWEL.dia : CONFIRMAT.through} mm`, dowels ? `${DOWEL.face} mm` : "through", "CNC");
      const off = cutIn(j.name);
      const raw = off > 1e-9 ? `; before banding, from the blank's front edge as cut: ${places(j.at.map((y) => y - off))}` : "";
      note(j.name, `${dowels ? "Dowel" : "Confirmat pilot"} holes in both ends (the edges against the sides), for a ${dowels ? "doweling " : ""}jig: ${j.at.length} at ${places(j.at)} from its front edge${raw}, centred in its thickness${dowels ? ` (Häfele's depth for its 8 mm assembly dowel)` : "; deep as the screw maker's instructions give (no maker's pilot depth was found)"}`, `${dowels ? DOWEL.dia : CONFIRMAT.pilot} mm`, dowels ? `${DOWEL.edge} mm` : "per the screw maker", "Jig");
    }
  }

  for (const nl of nailers) {
    add(nl.part, carcassName, [innerW + 2 * tongue, t, nl.z1 - nl.z0], [], [], { at: [t - tongue, s.depth - t, nl.z0], name: nl.name });
  }
  if (s.dados && nailers.length && !nailerExtends(s)) note("Nailers", `Nailer dados: square their front corners with a chisel (the bit leaves a ${both(s.bit / 2)} radius)`, "-", "-", "Hand");
  if (nailers.length) note(nailers.length === 1 ? "Top nailer" : "Nailers", `${both(s.nailerHeight)} tall at the rear edge, behind the back${s.dados ? ", in dados in the sides" : ""}${!s.dados && fastener !== "none" ? ", butted between the sides: no dowels or Confirmat screws are drilled for them, so fasten them yourself" : ""}: screw the cabinet to the wall through ${nailers.length === 1 ? "it" : "them"}`, "-", "-", "CNC (profile)");
  if (s.back) {
    if (grooved) {
      // One back a box (the cabinet's own when it is one box): between its top's and its bottom's grooves.
      for (const b of boxSpans) {
        const [b0, b1] = stackOn ? [b.z0 + t - bgd, b.z1 - t + bgd] : [zb0, zb1];
        const [bw, bh] = [innerW + 2 * (bgd - PANEL_GAP), b1 - b0 - 2 * PANEL_GAP];
        add("Back", MATERIALS.back.name, [shopDown(bw, step), bT, shopDown(bh, step)], [], [], { at: [t - bgd + PANEL_GAP + spare(bw), yb0, b0 + PANEL_GAP + spare(bh)], name: inBox(b.n, "Back") });
      }
      const clip = Math.max(...boxSpans.map((b) => (stackOn ? grooveClipIn(s, b.edge, b.z0, b.z1) : grooveClip(s))));
      if (clip > 1e-9) note("Back", `Clip its corners by ${both(clip)}: the groove's round blind ends need ${both((bT + backClearance(s)) / 2)} clear of the corners, and the sides keep ${both(WEB)} of wood to their edges`, "-", "-", "Hand");
      note("Sides, top, bottom", backInsetOf(s) > 1e-9 ? `Back groove ${both(bT + backClearance(s))} wide${s.wideGroove ? `, ${both(backClearance(s) / 2)} play each side` : ""}, ${both(backInsetOf(s))} in from the rear edge` : `Back rabbet ${both(bT + s.fit / 2)} wide along the rear edge`, "-", both(bgd), "CNC (pocket)");
    } else {
      for (const b of boxSpans) add("Back", MATERIALS.back.name, [innerW, bT, b.z1 - b.z0], [], [], { at: [t, s.depth - bT, b.z0], name: inBox(b.n, "Back") });
    }
  }
  // Shop sizes: a kick butted between the sides, shortened to the step, half off each end.
  if (s.base === "toekick") add("Toe kick", carcassName, [shopDown(innerW, step), t, kick], [], [], { at: [t + spare(innerW), s.toeSetback, 0], name: "Toe kick" });

  // Stacked boxes: what is where, and what holds them. No fastener is drilled or bought: no maker's instructions for stacking
  // frameless boxes were read (docs/research/stacked-tall-cabinet-sources.md), so no screw is named.
  if (stackOn) {
    note("Boxes", `${boxSpans.length} boxes, stacked, each with its own sides, top, bottom${s.back ? ", back" : ""}${s.nailers !== "none" ? " and nailer" : ""}: ${boxSpans.map((b) => `box ${b.n} ${both(b.z1 - b.edge)} tall, its sides from ${both(b.edge)} up`).join("; ")}. A height on a box's side is from that side's bottom edge`, "-", "-", "Check");
    note("Boxes", `Stack them and fasten each to the one under it through the two panels that meet${s.nailers !== "none" ? ", and each box to the wall through its own nailer" : ". There are no nailers: turn Rear nailers on to fasten each box to the wall"}. No screw is named or drilled for: no maker's instructions for stacked frameless boxes were found`, "-", "-", "Hand");
  }
  // How the box comes out square.
  const squares = [s.dados ? "the bottom in its dados" : "the bottom", ...(s.back && grooved ? ["the back in its grooves"] : [])].join(" and ");
  note("Assembly", `${squares[0].toUpperCase()}${squares.slice(1)} hold the box square${s.top === "stretchers" ? "; the stretchers add little on their own" : ""}. Glue it up with the back in place and check the diagonals (equal within 1/32 in, 1 mm) before the glue sets.`, "-", "-", "Hand");

  // Edge banding: what each banded part is cut at and finished at, and its edges.
  const banded = parts.filter((p) => p.bands);
  if (banded.length) {
    const clash = bandClash(parts);
    if (clash) throw new Error(clash);
    note("Edge banding", `Each banded edge's blank is cut short by its band${s.bandPremill > 0 ? ` less the ${both(s.bandPremill)} the edgebander pre-mills off` : ""}, so blank plus band is the size designed. Holes, dados and notches stay where they are in the finished part, each the band's thickness nearer the raw edge (Blum gives the boring distance from the door's edge and the 37 mm lines from the side's front edge; with a band on, that edge is the band's face). Band after the router; type the thickness your band measures. The model shows the blanks, so a banded edge stands a band short of its neighbours and a size measured in the model is the cut size`, "-", "-", "Hand");
    for (const p of banded) {
      const fin = /** @type {V3} */ (p.finished);
      const thin = fin.indexOf(Math.min(...fin));
      const [a, b] = [0, 1, 2].filter((k) => k !== thin);
      const on = /** @type {PartBand[]} */ (p.bands);
      const where = on.length === 4 ? "all four edges" : on.length === 1 ? `the ${on[0].edge} edge` : `${on.map((e) => e.edge).join(", ")} edges`;
      const which = [...new Set(on.map((e) => e.band))].map((n) => bandSet[n - 1].label).join("; ");
      const metres = (p.bom ?? []).filter((x) => x.unit === "m").map((x) => x.qty).reduce((m, q) => m + q, 0);
      // A notch at an end of a banded edge (a side's toe kick, a rail's tongues): an edgebander
      // runs the band across it, and it is trimmed off by hand at the notch's inside corner.
      const notched = on.some((e) => e.span[0] > 1e-9 || e.span[1] < e.run - 1e-9);
      note(p.name, `Edge band ${where} (${which}): finished ${pairText(fin[a], fin[b], metric)}, cut ${pairText(p.blank[a], p.blank[b], metric)}; ${Math.round(metres * 1000) / 1000} m of band each, with waste${notched ? `. ${END_NOTCH}` : ""}`, "-", "-", "Edge band");
    }
  }

  // A groove narrower than the bit cannot be cut with it.
  const narrow = Math.min(s.back && grooved ? bT + backClearance(s) : Infinity, drawerBands.length ? bT + s.fit : Infinity);
  if (narrow < s.bit) note("Grooves", `Back and drawer-bottom grooves are ${both(narrow)} wide, narrower than the ${both(s.bit)} bit: cut their layers with a smaller bit (1/8 in or 3 mm)`, "-", "-", "Change bit");
  if (s.dados && t + s.fit < s.bit - 1e-9) note("Dados", `Dados are ${both(t + s.fit)} wide, narrower than the ${both(s.bit)} bit: cut their layers with a smaller bit`, "-", "-", "Change bit");
  // System holes and pull holes are smaller than a sheet-goods bit.
  const small = rows.filter((r) => r[4] === "CNC" && /^\d+(\.\d+)? mm$/.test(r[2]) && parseFloat(r[2]) * MM < s.bit).map((r) => r[2]);
  if (small.length) {
    const sizes = [...new Set(small)].sort((a, b) => parseFloat(a) - parseFloat(b)).join(" and ");
    note("Holes", `The ${sizes} holes are smaller than the ${both(s.bit)} bit: drill their DRILL_ layers with ${small.length > 1 && new Set(small).size > 1 ? `${sizes} drill bits` : `a ${sizes} drill bit`} (or bore them with a 1/8 in or 3 mm bit)`, "-", "-", "Change bit");
  }

  // Outlines: every part that is not a plain rectangle, with what makes it one and the setting that does.
  if (!outlines.length) note("All parts", "Every part's outline is a plain rectangle: no notches, and no cutouts inside", "-", "-", "CNC (profile)");
  /** @type {Map<string, { names: string[], why: string, fix: string, notch: boolean }>} */
  const groups = new Map();
  for (const c of outlines) {
    const key = `${c.why}\u0000${c.fix}`;
    const g = groups.get(key) ?? { names: [], why: c.why, fix: c.fix, notch: c.notch };
    if (!g.names.includes(c.who)) g.names.push(c.who);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const what = `${g.why[0].toUpperCase()}${g.why.slice(1)}${g.notch ? "" : " inside the part"}`;
    note(g.names.join(", "), `${what}: ${g.fix}`, "-", "-", "Check");
  }

  return { parts, rows, runner, holes: drilled, room };
}

/**
 * A part's outline cuts, from the prisms it is made with. A prism through the whole thickness (the
 * thinnest side) that reaches the part's edge is a notch in its outline: the part is not a
 * rectangle. One through the whole thickness that stays inside is a cutout. A prism short of the
 * thickness is a pocket or a groove, which the outline does not show. Each prism's `why` and `fix`
 * say what makes it and what setting removes it; a prism that says neither gets a generic one.
 * @param {V3} size @param {Prism[]} prisms @returns {{ why: string, fix: string, notch: boolean }[]}
 */
function outlineCuts(size, prisms) {
  const thin = size.indexOf(Math.min(...size));
  /** @type {{ why: string, fix: string, notch: boolean }[]} */
  const out = [];
  for (const p of prisms) {
    if (!(p.min[thin] <= 1e-9 && p.max[thin] >= size[thin] - 1e-9)) continue;
    const notch = [0, 1, 2].some((k) => k !== thin && (p.min[k] <= 1e-9 || p.max[k] >= size[k] - 1e-9));
    out.push({
      why: p.why ?? (notch ? "notch in the outline" : "cutout"),
      fix: p.fix ?? (notch ? "check the part's outline in the model" : "a saw can finish it: no setting removes it"),
      notch,
    });
  }
  return out;
}

/** Shelves evenly spread in a space: the bottom of each. @param {number} z0 @param {number} z1 @param {number} count @param {number} t */
function spread(z0, z1, count, t) {
  const gap = (z1 - z0 - count * t) / (count + 1);
  return Array.from({ length: count }, (_, i) => z0 + gap * (i + 1) + t * i);
}

/** The one space with shelves, or none. @param {Sizes} s @param {number} floor @param {number} ceiling @param {{ z0: number, z1: number, kind: string }[]} bands */
function shelfSpaces(s, floor, ceiling, bands) {
  const door = bands.find((x) => x.kind === "door");
  const z0 = s.layout === "mixed" && door ? door.z0 : floor;
  const z1 = s.layout === "mixed" && door ? door.z1 : ceiling;
  const count = s.layout === "drawers" || s.layout === "trash" ? 0 : s.shelves;
  return count ? [{ z0, z1, zs: spread(z0, z1, count, s.thickness) }] : [];
}

/**
 * The import op: one component per part, one assembly, one undo step. `materials` are the
 * ones to define (those the model does not have yet, so a stock picked for one is kept).
 * @param {Part[]} parts
 * @param {V3 | { linear: number[][], translation: V3 } | undefined} at
 * @param {string} assemblyName
 * @param {string} instanceName
 * @param {{ name: string, color: [number, number, number, number] }[]} [materials]
 */
export function importOp(parts, at, assemblyName, instanceName, materials = []) {
  /** @param {V3 | { linear: number[][], translation: V3 } | undefined} place */
  const xform = (place) => {
    if (place && typeof place === "object" && "linear" in place) return place;
    const p = /** @type {V3} */ (place ?? [0, 0, 0]);
    return { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: p };
  };
  /** @type {{ name: string, items: (import("./mesh.js").Mesh & { material?: string })[], children?: Record<string, unknown>[] }[]} */
  const definitions = parts.map((p) => ({ name: p.name, items: [{ ...p.mesh, material: p.material }] }));
  /** @type {Record<string, unknown>[]} */
  const children = [];
  parts.forEach((p, i) => {
    for (const c of p.copies) {
      /** @type {Record<string, unknown>} */
      const child = { kind: "instance", definition: i, xform: xform(c.at) };
      if (c.name) child.name = c.name;
      children.push(child);
    }
  });
  definitions.push({ name: assemblyName, items: [], children });
  /** @type {Record<string, unknown>} */
  const node = { kind: "instance", definition: definitions.length - 1, xform: xform(at) };
  node.name = instanceName;
  /** @type {Record<string, unknown>} */
  const op = { op: "import", definitions, nodes: [node] };
  if (materials.length) op.materials = materials.map((m) => ({ name: m.name, color: m.color }));
  return op;
}
