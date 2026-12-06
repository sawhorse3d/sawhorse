// @ts-check
// The "Why?" under each design tip: the quote and its source key, verbatim from docs/research/design-tips-sources.md (the
// keys are that file's). Nothing here that file does not say. Pure data.

const FILE = "Sources: docs/research/design-tips-sources.md.";

/** @type {Record<"wallEnd" | "deadSpace" | "corner" | "aisle" | "walkway" | "sink" | "cooktop" | "fridge" | "dishwasher", string>} */
export const WHY = {
  wallEnd: [
    `BK-BF (Barker, "Base cabinet filler"): "Anytime you have a run of cabinets that dies off into a wall, you would use a filler to effectively space the cabinet away from the wall by at least 2" (2" is the most common filler width)."`,
    `AWS-10 (p. 290): "scribes at wall to wall installations not exceeding 1-1/2” (38.1 mm) in width".`,
    `JLC-SC ("Setting Kitchen Cabinets"): "Scribe filler strips to close gaps where cabinets meet irregular or out-of-plumb walls."`,
    FILE,
  ].join("\n"),
  deadSpace: [
    `BLUM-HNG (Blum, "Number of hinges"): "The values mentioned above are valid for door widths of up to 600 mm." and "If doors with a width of up to 650 mm are installed, you will have to use an additional hinge."`,
    `Drawer width, undermount: "NOT FOUND in a readable Blum, Grass or Hettich document." (the research file's own line).`,
    `BK-BF (Barker): "Widths are adjustable by 1/4" increments."`,
    FILE,
  ].join("\n"),
  corner: [
    `AWS-10 (p. 285): "CORNERS created by tall, wall, or base casework will create non usable space."`,
    `JLC-SC ("Corner drawers or appliances"): "use filler strips to provide at least 2 1/2 inches of clearance in each direction".`,
    `NKBA-KPG (Guideline 29, p. 33): "At least one corner cabinet should include a functional storage device." and "This guideline does not apply if there are no cabinets located in corners."`,
    FILE,
  ].join("\n"),
  aisle: [`NKBA-KPG (Guideline 6, p. 6): "The width of a work aisle should be at least 42″ (1067 mm) for one cook and at least 48″ (1219 mm) for multiple cooks. Measure between the counter frontage, tall cabinets, and/or appliances."`, FILE].join("\n"),
  walkway: [`NKBA-KPG (Guideline 7, p. 8): "The width of a walkway should be at least 36″ (914 mm)."`, FILE].join("\n"),
  sink: [
    `NKBA-KPG (Guideline 11, p. 13): "Include at least a 24″ (610 mm) wide landing area* to one side of the sink and at least an 18″ (457 mm) wide landing area on the other side."`,
    `Same page: "The 24″ (610 mm) of recommended landing area can be met by 3″ (76 mm) of countertop frontage from the edge of the sink to the inside corner of the countertop if no more than 21″ (533 mm) of countertop frontage is available on the return."`,
    FILE,
  ].join("\n"),
  cooktop: [`NKBA-KPG (Guideline 17, p. 18): "Include a minimum of 12″ (305 mm) of landing area on one side of a cooking surface and 15″ (381 mm) on the other side."`, FILE].join("\n"),
  fridge: [
    `NKBA-KPG (Guideline 16, p. 17): "15″ (381 mm) of landing area on the handle side of the refrigerator, or" and "15″ (381 mm) of landing area that is no more than 48″ (1219 mm) across from the front of the refrigerator, or".`,
    "The model does not know which side the handle is on, so a landing on either side counts.",
    FILE,
  ].join("\n"),
  dishwasher: [
    `NKBA-KPG (Guideline 13, p. 15): "Locate nearest edge of the primary dishwasher within 36″ (914 mm) of the nearest edge of a cleanup/prep sink."`,
    `Same page: "Provide at least 21″* (533 mm) of standing space between the edge of the dishwasher and countertop frontage, appliances and/or cabinets, which are placed at a right angle to the dishwasher."`,
    FILE,
  ].join("\n"),
};
