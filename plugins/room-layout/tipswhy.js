// @ts-check
// The "Why?" under each design tip: who says so, in words, and the quote, verbatim from docs/research/design-tips-sources.md.
// Nothing here that file does not say. The research keys stay in that file. Pure data.

const FILE = "What each tip means, and the documents with links: docs/DESIGN-TIPS.md.";

/** @type {Record<"wallEnd" | "deadSpace" | "corner" | "aisle" | "walkway" | "sink" | "cooktop" | "fridge" | "dishwasher", string>} */
export const WHY = {
  wallEnd: [
    `Barker Cabinets, a frameless cabinet maker, on its base cabinet filler page: "Anytime you have a run of cabinets that dies off into a wall, you would use a filler to effectively space the cabinet away from the wall by at least 2" (2" is the most common filler width)."`,
    `The Architectural Woodwork Standards, 2nd edition (2014), the North American standard architects specify cabinetwork to, Section 10 Casework, page 290: "scribes at wall to wall installations not exceeding 1-1/2” (38.1 mm) in width".`,
    `The Journal of Light Construction, a builders' trade magazine, in "Setting Kitchen Cabinets" (2014): "Scribe filler strips to close gaps where cabinets meet irregular or out-of-plumb walls."`,
    FILE,
  ].join("\n"),
  deadSpace: [
    `Blum, the hinge maker, on its "Number of hinges" planning page for CLIP top BLUMOTION: "The values mentioned above are valid for door widths of up to 600 mm." and "If doors with a width of up to 650 mm are installed, you will have to use an additional hinge."`,
    `No drawer width limit was found in any Blum, Grass or Hettich document that could be read.`,
    `Barker Cabinets, a frameless cabinet maker, on its base cabinet filler page: "Widths are adjustable by 1/4" increments."`,
    FILE,
  ].join("\n"),
  corner: [
    `The Architectural Woodwork Standards, 2nd edition (2014), the North American standard architects specify cabinetwork to, Section 10 Casework, page 285: "CORNERS created by tall, wall, or base casework will create non usable space."`,
    `The Journal of Light Construction, a builders' trade magazine, in "Setting Kitchen Cabinets" (2014), under "Corner drawers or appliances": "use filler strips to provide at least 2 1/2 inches of clearance in each direction".`,
    `The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 29, page 33: "At least one corner cabinet should include a functional storage device." and "This guideline does not apply if there are no cabinets located in corners."`,
    FILE,
  ].join("\n"),
  aisle: [`The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 6, page 6: "The width of a work aisle should be at least 42″ (1067 mm) for one cook and at least 48″ (1219 mm) for multiple cooks. Measure between the counter frontage, tall cabinets, and/or appliances."`, FILE].join("\n"),
  walkway: [`The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 7, page 8: "The width of a walkway should be at least 36″ (914 mm)."`, FILE].join("\n"),
  sink: [
    `The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 11, page 13: "Include at least a 24″ (610 mm) wide landing area* to one side of the sink and at least an 18″ (457 mm) wide landing area on the other side."`,
    `Same page: "The 24″ (610 mm) of recommended landing area can be met by 3″ (76 mm) of countertop frontage from the edge of the sink to the inside corner of the countertop if no more than 21″ (533 mm) of countertop frontage is available on the return."`,
    FILE,
  ].join("\n"),
  cooktop: [`The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 17, page 18: "Include a minimum of 12″ (305 mm) of landing area on one side of a cooking surface and 15″ (381 mm) on the other side."`, FILE].join("\n"),
  fridge: [
    `The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 16, page 17: "15″ (381 mm) of landing area on the handle side of the refrigerator, or" and "15″ (381 mm) of landing area that is no more than 48″ (1219 mm) across from the front of the refrigerator, or".`,
    "The model does not know which side the handle is on, so a landing on either side counts.",
    FILE,
  ].join("\n"),
  dishwasher: [
    `The National Kitchen & Bath Association's Kitchen Planning Guidelines (2022), the kitchen trade's own planning rules, Guideline 13, page 15: "Locate nearest edge of the primary dishwasher within 36″ (914 mm) of the nearest edge of a cleanup/prep sink."`,
    `Same page: "Provide at least 21″* (533 mm) of standing space between the edge of the dishwasher and countertop frontage, appliances and/or cabinets, which are placed at a right angle to the dishwasher."`,
    FILE,
  ].join("\n"),
};
