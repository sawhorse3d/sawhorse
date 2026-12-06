// @ts-check
// The project sheet a cabinet's typed thicknesses still are. Typing a thickness used to drop the
// sheet's name for good, so a cabinet typed to exactly the project's sheet stopped being "the
// project's sheet". Now the name stays while the numbers are a project sheet's. Pure.

/**
 * The name of the project sheet whose thickness both the carcass and the faces are, else ""
 * (the Sheet select then reads "Typed by hand"). A cabinet already named for a sheet keeps that
 * name while it still fits; any other sheet of the same thickness is named after it.
 * @param {{ stocks: { name: string, thickness: number }[] } | null} project
 * @param {{ stock: string, thickness: number, frontThickness: number }} s
 * @returns {string}
 */
export function sheetNamed(project, s) {
  const fits = (/** @type {{ name: string, thickness: number }} */ x) => Math.abs(x.thickness - s.thickness) < 1e-9 && Math.abs(x.thickness - s.frontThickness) < 1e-9;
  const stocks = project?.stocks ?? [];
  return (stocks.find((x) => x.name === s.stock && fits(x)) ?? stocks.find(fits))?.name ?? "";
}
