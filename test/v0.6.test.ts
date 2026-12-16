import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as url from "node:url";

import { describe, expect, test } from "vitest";
import * as schemas from "../src/0.6";
import { gather_attribute_cases, gather_examples } from "./utils";

let __dirname = path.dirname(url.fileURLToPath(import.meta.url));

let cases = await gather_attribute_cases("0.6", schemas);

describe("ngff-spec 0.6 test suite (tests/attributes)", () => {
  test("found the test cases", () => {
    // Guard against a missing/empty `0.6` git submodule.
    expect(cases.length).toBeGreaterThan(100);
  });

  test.each(cases)("$id ($schema_name)", ({ Schema, data, valid }) => {
    const result = Schema.safeParse(data);
    expect(result.success).toBe(valid);
    expect(result).toMatchSnapshot();
  });

  // The upstream harness validates every case against the generic
  // (or strict) `ome_zarr.schema`, which is the union of all schemas.
  test.each(cases)("$id (OmeZarrSchema)", ({ data, valid, strict }) => {
    const Schema = strict ? schemas.StrictOmeZarrSchema : schemas.OmeZarrSchema;
    expect(Schema.safeParse(data).success).toBe(valid);
  });
});

// Spec examples that are not expected to validate against their declared schema.
const INVALID_EXAMPLES: Record<string, string> = {
  // Stale example in ngff-spec@0.6: no `ome` wrapper and `version` inside multiscales.
  "multiscales_strict/multiscales_example_relative":
    "uses the pre-0.5 layout (no ome key)",
  // Intentionally invalid: the same output axis appears in two child transformations.
  "transformations/byDimensionInvalid1": "duplicate outputAxes",
  "transformations/byDimensionInvalid2": "duplicate outputAxes",
  // Coordinate systems without typed axes violate axes.schema
  // (2-3 "space" axes or >= 2 "array" axes are required).
  "transformations/projectAxis": "untyped axes",
  "transformations/projectAxis2": "untyped axes",
  // The "in" coordinate system has 4 space axes (axes.schema allows at most 3).
  "transformations/byDimension2": "too many space axes",
  // Missing multiscales[].type and .metadata, required by strict_image.schema.
  "multiscales_strict/multiscales_reference_to_label": "not strict",
};

let examples = await gather_examples("0.6");

describe("ngff-spec 0.6 examples", () => {
  test("found the examples", () => {
    expect(examples.length).toBeGreaterThan(30);
  });

  test.each(examples)("$id ($schema_name)", ({ id, schema_name, json }) => {
    const expected = !(id in INVALID_EXAMPLES);
    let success: boolean;
    if ("attributes" in json || "ome" in json || "multiscales" in json) {
      // A zarr.json document, or its attributes.
      const attrs = json.attributes ?? json;
      // Some directories declare the (non-existent) coordinate_systems_and_transforms
      // schema; fall back to the generic schema for those.
      const Schema = ((schemas as Record<string, unknown>)[schema_name] ??
        schemas.OmeZarrSchema) as typeof schemas.OmeZarrSchema;
      success = Schema.safeParse(attrs).success &&
        schemas.OmeZarrSchema.safeParse(attrs).success;
    } else if ("coordinateTransformations" in json) {
      // Fragment with coordinateSystems and coordinateTransformations
      // (schema: coordinate_systems_and_transforms.schema, not part of the spec).
      success = schemas.CoordinateSystemsSchema
        .safeParse(json.coordinateSystems).success &&
        json.coordinateTransformations.every((t: unknown) =>
          schemas.SceneCoordinateTransformationSchema.safeParse(t).success
        );
    } else {
      // A single transformation.
      success = schemas.CoordinateTransformationSchema.safeParse(json).success;
    }
    expect(success).toBe(expected);
  });
});

describe("Vitessce OME-NGFF v0.6 fixture (vitessce#2786)", () => {
  let root = path.join(
    __dirname,
    "fixtures",
    "vitessce-ome-ngff-0.6",
    "image.ome.zarr",
  );
  let read = async (p: string) =>
    JSON.parse(await fs.readFile(path.join(root, p), "utf-8")).attributes;

  test("image zarr.json", async () => {
    const attrs = await read("zarr.json");
    const image = schemas.StrictImageSchema.safeParse(attrs);
    // StrictImageSchema requires multiscales[].type and .metadata, which the fixture omits.
    expect(image.success).toBe(false);
    const result = schemas.ImageSchema.parse(attrs);
    expect(result.ome.version).toBe("0.6");
    const [ms] = result.ome.multiscales;
    expect(ms.coordinateSystems.map((cs) => cs.name)).toEqual([
      "physical",
      "global",
    ]);
    expect(ms.datasets.map((ds) => ds.coordinateTransformations[0].type))
      .toEqual(["scale", "sequence"]);
    expect(ms.coordinateTransformations?.map((t) => t.type)).toEqual([
      "sequence",
      "identity",
    ]);
    expect(ms.coordinateTransformations?.[1].output).toEqual({
      name: "physical",
      path: "labels/cells",
    });
    const any = schemas.OmeZarrSchema.parse(attrs);
    expect(any.ome.omero?.channels.map((c) => c.color)).toEqual([
      "FF0000",
      "00FF00",
      "0000FF",
    ]);
  });

  test("labels group zarr.json", async () => {
    const attrs = await read("labels/zarr.json");
    expect(schemas.LabelsSchema.parse(attrs).ome.labels).toEqual(["cells"]);
    expect(schemas.OmeZarrSchema.safeParse(attrs).success).toBe(true);
  });

  test("label image zarr.json", async () => {
    const attrs = await read("labels/cells/zarr.json");
    const label = schemas.StrictLabelSchema.parse(attrs);
    expect(label.ome["image-label"].colors).toEqual([
      { "label-value": 1, rgba: [255, 0, 0, 255] },
    ]);
    expect(schemas.ImageSchema.safeParse(attrs).success).toBe(true);
    // The combined schema keeps both the multiscales and image-label keys.
    const any = schemas.OmeZarrSchema.parse(attrs);
    expect(any.ome.multiscales?.[0].name).toBe("cells");
    expect(any.ome["image-label"]?.source?.image).toBe("../../");
  });
});

describe("v0.6 transformations", () => {
  const io = { input: { name: "a" }, output: { name: "b" } };
  const valid = (t: unknown) =>
    schemas.NamedCoordinateTransformationSchema.safeParse(t).success;

  test("affine requires exactly one of affine/path", () => {
    expect(valid({ ...io, type: "affine", affine: [[1, 0, 0], [0, 1, 0]] }))
      .toBe(true);
    expect(valid({ ...io, type: "affine", path: "p" })).toBe(true);
    expect(valid({ ...io, type: "affine" })).toBe(false);
    expect(valid({ ...io, type: "affine", path: "p", affine: [[1]] })).toBe(
      false,
    );
  });

  test("nested transformations are validated recursively", () => {
    const seq = (inner: unknown) => ({
      ...io,
      type: "sequence",
      transformations: [{
        type: "bijection",
        forward: { type: "sequence", transformations: [inner] },
        inverse: { type: "identity" },
      }],
    });
    expect(valid(seq({ type: "scale", scale: [1, 2] }))).toBe(true);
    expect(valid(seq({ type: "scale", scale: [0, 2] }))).toBe(false);
    expect(valid(seq({ type: "rotation", rotation: [[1, 0, 0], [0, 1, 0]] })))
      .toBe(false);
    expect(valid(seq({ type: "inverseOf" }))).toBe(false);
  });

  test("multiscale references must be defined coordinate systems", () => {
    const attrs = (output: { name: string; path?: string }) => ({
      ome: {
        version: "0.6",
        multiscales: [{
          coordinateSystems: [{
            name: "physical",
            axes: [{ name: "y", type: "space" }, { name: "x", type: "space" }],
          }],
          datasets: [{
            path: "s0",
            coordinateTransformations: [{
              type: "scale",
              scale: [1, 1],
              input: { path: "s0" },
              output: { name: "physical" },
            }],
          }],
          coordinateTransformations: [{
            type: "identity",
            input: { name: "physical" },
            output,
          }],
        }],
      },
    });
    expect(schemas.ImageSchema.safeParse(attrs({ name: "physical" })).success)
      .toBe(true);
    expect(
      schemas.ImageSchema.safeParse(attrs({ name: "world" })).success,
    ).toBe(false);
    expect(
      schemas.ImageSchema.safeParse(
        attrs({ name: "world", path: "labels/x" }),
      ).success,
    ).toBe(true);
  });
});
