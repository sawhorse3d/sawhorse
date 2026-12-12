import { describe, expect, it } from "vitest";
import { heightKind } from "../../plugins/cabinet-generator/project.js";
import { spotFor } from "../../plugins/room-layout/placespot.js";
import { applyPreset, defaults, normalize, plan, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import { kindByPlace, kindFromParts, kindOf, type Cab } from "../../plugins/room-layout/room.js";
import { IN, ownerCabNamed, ownerKitchen } from "./ownerKitchen.testkit";

// A cabinet's kind comes from its own parts (the Cabinet generator's nailers and height), not from its depth alone: the owner's
// 12 in deep bar bases were read as uppers, and Place refused them on the invisible wall's far side.

describe("kindFromParts", () => {
  it("is a wall cabinet with nailers top and bottom", () => {
    expect(kindFromParts(["Left side", "Right side", "Top nailer", "Bottom nailer"], 0.9)).toBe("wall");
  });
  it("is a tall cabinet with a top nailer alone, whatever its height", () => {
    expect(kindFromParts(["Left side", "Top nailer"], 2.27)).toBe("tall");
    expect(kindFromParts(["Left side", "Top nailer"], 0.8)).toBe("tall");
  });
  it("is a tall cabinet over 1.5 m high, and a base under it", () => {
    expect(kindFromParts(["Left side"], 1.5)).toBe("tall");
    expect(kindFromParts(["Left side"], 1.49)).toBe("base");
  });
  it("is a base with a bottom nailer alone, or with none", () => {
    expect(kindFromParts(["Left side", "Bottom nailer"], 0.8)).toBe("base");
    expect(kindFromParts(["Left side", "Right side"], 0.8)).toBe("base");
  });
  it("is a base with a stretcher top, whatever nailers or height it has", () => {
    expect(kindFromParts(["Left side", "Front stretcher", "Rear stretcher", "Top nailer", "Bottom nailer"], 0.88)).toBe("base");
    expect(kindFromParts(["Left side", "Front stretcher", "Rear stretcher", "Top nailer"], 0.88)).toBe("base");
    expect(kindFromParts(["Left side", "Front stretcher", "Rear stretcher"], 1.6)).toBe("base");
  });
  it("is a tall cabinet over 1.5 m high with nailers top and bottom too", () => {
    expect(kindFromParts(["Left side", "Top nailer", "Bottom nailer"], 2.13)).toBe("tall");
  });
  it("is the generator's own kind (heightKind) for every preset, top, nailers and height it builds", () => {
    let built = 0;
    for (const [preset, stack] of PRESETS.flatMap((x) => (["one", "boxes"] as const).filter((k) => k === "one" || x.layout === "sections").map((k) => [x, k] as const)))
      for (const top of ["stretchers", "full"] as const)
        for (const nailers of ["none", "top", "both"] as const)
          for (const height of [34.5, 48, 59, 59.1, 84]) {
            const s = normalize({ ...applyPreset(defaults(false), preset.id, false), stack, top, nailers, height: height * IN }, false);
            const made = plan(s, false);
            if (made.error) continue; // a cabinet that cannot be built has no parts to read
            const { parts } = made;
            built++;
            // The model names a part by its copy ("Box 2 left side" in a stacked cabinet).
            expect(kindFromParts(parts.flatMap((p) => p.copies.map((c) => c.name ?? p.name)), s.height), `${preset.id}, ${stack}, ${top}, nailers ${nailers}, ${height} in`).toBe(heightKind(s));
          }
    expect(built).toBeGreaterThan(200);
  });
  it("is null when there is no left side: not a cabinet the generator made", () => {
    expect(kindFromParts(["Shelf 1", "Top nailer", "Bottom nailer"], 0.9)).toBeNull();
    expect(kindFromParts([], 0.9)).toBeNull();
  });
});

describe("kindByPlace: a base that hangs is an upper", () => {
  // A cabinet of 12 in deep, 39 in high, standing at `z` in (its box is its own axes; the world puts it at z).
  const at = (z: number): Cab => ({ id: 1, name: "Upper", min: [0, 0, 0], max: [24 * IN, 12 * IN, 39 * IN], world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, z * IN] } });
  it("keeps a base that stands low, a wall that hangs high, and a tall one", () => {
    expect(kindByPlace(at(3.5), "base")).toBe("base");
    expect(kindByPlace(at(54), "wall")).toBe("wall");
    expect(kindByPlace(at(0), "tall")).toBe("tall");
  });
  it("gives null for a base that hangs above 12 in: the room reads it by place, as an upper", () => {
    expect(kindByPlace(at(54), "base")).toBeNull();
    expect(kindOf({ ...at(54), kind: undefined })).toBe("wall");
  });
  it("passes null through", () => expect(kindByPlace(at(54), null)).toBeNull());
});

describe("the owner's kitchen: kinds from the settings", () => {
  it("gives each cabinet the kind its settings give (heightKind)", () => {
    const { cabs, list } = ownerKitchen();
    for (const [i, c] of list.entries()) expect(cabs[i].kind, c.name).toBe(heightKind(c.settings));
  });
  it("reads the 12 in deep bar bases as bases and the wall cabinets as walls, the pantries as tall", () => {
    expect(ownerCabNamed("Base 61").kind).toBe("base");
    expect(ownerCabNamed("Base 65").kind).toBe("base");
    expect(ownerCabNamed("Wall 53").kind).toBe("wall");
    expect(ownerCabNamed("Wall 54").kind).toBe("wall");
    expect(ownerCabNamed("Pantry 48").kind).toBe("tall");
    expect(ownerCabNamed("A1 · Pantry 47").kind).toBe("tall");
  });
  it("without a kind, the room reads a 12 in deep base as an upper (the old reading)", () => {
    expect(kindOf(ownerCabNamed("Base 61", false))).toBe("wall");
    expect(kindOf(ownerCabNamed("Base 61", true))).toBe("base");
  });
});

describe("Place on the owner's invisible wall", () => {
  // A 24 in wide, 12 in deep base of 31.82 in, standing at 3 1/2 in, at 75 in, 145 in: past the invisible wall H1, on its far side.
  const bar = (kind?: Cab["kind"]): Cab => ({
    id: 61,
    name: "Base 61",
    min: [0, 0, 0],
    max: [24 * IN, 12 * IN, 31.82 * IN],
    world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 3.5 * IN] },
    ...(kind ? { kind } : {}),
  });
  const point: [number, number] = [75 * IN, 145 * IN];

  it("puts a 12 in deep base on a new run on the invisible wall's far face", () => {
    const { room, cabs } = ownerKitchen();
    const s = spotFor({ room, frames: [], reach: 24 * IN, grid: 0, near: 0, hangAt: 54 * IN }, point, bar("base"), cabs);
    expect(s?.ok).toBe(true);
    expect(s?.made).toBe(true);
    expect(s?.run.wall).toBe("h1b");
    expect(s?.run.kind).toBe("base");
  });

  it("is refused without the kind, as the uppers rule said before", () => {
    const { room, cabs } = ownerKitchen();
    const s = spotFor({ room, frames: [], reach: 24 * IN, grid: 0, near: 0, hangAt: 54 * IN }, point, bar(), cabs);
    expect(s?.ok).toBe(false);
    expect(s?.why).toContain("uppers hang on a full wall");
  });
});
