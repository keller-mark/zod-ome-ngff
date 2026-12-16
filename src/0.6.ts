/**
 * zod schemas for OME-NGFF (OME-Zarr) v0.6.
 *
 * Hand-written from the JSON schemas and specification text at
 * https://github.com/ome/ngff-spec/tree/0.6 (see `schemas/` and `index.md`).
 *
 * Major changes relative to v0.5:
 * - RFC-5 coordinate systems and coordinate transformations
 *   (`multiscales[].coordinateSystems` replaces `multiscales[].axes`).
 * - `input` / `output` of transformations are `{ name, path }` objects.
 * - New `scene` metadata.
 *
 * This module only uses APIs that are available in both zod 3 and zod 4.
 */
import { z } from "zod";
import { to_date } from "./shared.js";

export const VersionSchema = z
  .enum(["0.6", "0.6rc0"])
  .describe("The version of the OME-Zarr Metadata");

// Note: takes a raw shape (rather than a ZodObject, as in 0.5.ts) so that the
// inferred types of the inner keys are preserved.
function withVersion<T extends z.ZodRawShape>(shape: T) {
  return z.object({
    ome: z.object({
      ...shape,
      version: VersionSchema,
    }).describe("The versioned OME-Zarr Metadata namespace"),
  }).describe("The zarr.json attributes key");
}

function hasDuplicates(values: unknown[]): boolean {
  return values.length !== new Set(values).size;
}

// Reports a custom issue. Works with both the zod 3 and zod 4 refinement ctx.
type Report = (message: string, path?: (string | number)[]) => void;

// deno-lint-ignore no-explicit-any
function reporter(ctx: { addIssue: (issue: any) => void }): Report {
  return (message, path) => ctx.addIssue({ code: "custom", message, path });
}

// PLATE

const StrictAquisition = z.object({
  id: z
    .number()
    .int()
    .gte(0)
    .describe("A unique identifier within the context of the plate"),
  maximumfieldcount: z
    .number()
    .int()
    .gt(0)
    .describe("The maximum number of fields of view for the acquisition"),
  name: z.string().describe("The name of the acquisition"),
  description: z
    .string()
    .describe("The description of the acquisition")
    .optional(),
  starttime: z
    .number()
    .int()
    .gte(0)
    .describe(
      "The start timestamp of the acquisition, expressed as epoch time i.e. the number seconds since the Epoch",
    )
    .transform(to_date)
    .optional(),
  endtime: z
    .number()
    .int()
    .gte(0)
    .describe(
      "The end timestamp of the acquisition, expressed as epoch time i.e. the number seconds since the Epoch",
    )
    .transform(to_date)
    .optional(),
});

const Aquisition = StrictAquisition.partial({
  maximumfieldcount: true,
  name: true,
});

const Columns = z
  .array(
    z.object({
      name: z
        .string()
        .regex(new RegExp("^[A-Za-z0-9]+$"))
        .describe("The column name"),
    }),
  )
  .min(1)
  .superRefine((cols, ctx) => {
    if (hasDuplicates(cols.map((col) => col.name))) {
      ctx.addIssue({ code: "custom", message: `No duplicate columns allowed.` });
    }
  })
  .describe("The columns of the plate");

const Rows = z
  .array(
    z.object({
      name: z
        .string()
        .regex(new RegExp("^[A-Za-z0-9]+$"))
        .describe("The row name"),
    }),
  )
  .min(1)
  .superRefine((rows, ctx) => {
    if (hasDuplicates(rows.map((row) => row.name))) {
      ctx.addIssue({ code: "custom", message: `No duplicate rows allowed.` });
    }
  })
  .describe("The rows of the plate");

const PlateWells = z
  .array(
    z.object({
      path: z
        .string()
        .regex(new RegExp("^[A-Za-z0-9]+/[A-Za-z0-9]+$"))
        .describe("The path to the well subgroup"),
      rowIndex: z
        .number()
        .int()
        .gte(0)
        .describe("The index of the well in the rows list"),
      columnIndex: z
        .number()
        .int()
        .gte(0)
        .describe("The index of the well in the columns list"),
    }),
  )
  .min(1)
  .superRefine((wells, ctx) => {
    if (hasDuplicates(wells.map((well) => well.path))) {
      ctx.addIssue({ code: "custom", message: `No duplicate wells allowed.` });
    }
  })
  .describe("The wells of the plate");

const FieldCount = z
  .number()
  .int()
  .gt(0)
  .describe("The maximum number of fields per view across all wells")
  .optional();

function createPlateSchema<T extends z.ZodTypeAny>(Aquisition: T) {
  return z.object({
    name: z.string().describe("The name of the plate"),
    acquisitions: z
      .array(Aquisition)
      .describe("The acquisitions for this plate")
      .optional(),
    field_count: FieldCount,
    columns: Columns,
    rows: Rows,
    wells: PlateWells,
  });
}

const InnerPlateSchema = createPlateSchema(Aquisition).partial({ name: true });
const StrictInnerPlateSchema = createPlateSchema(StrictAquisition);

export const PlateSchema = withVersion({
  plate: InnerPlateSchema,
});

export const StrictPlateSchema = withVersion({
  plate: StrictInnerPlateSchema,
});

// BF2Raw

const Bf2RawLayout = z
  .literal(3)
  .describe("The top-level identifier metadata added by bioformats2raw");

export const Bf2RawSchema = withVersion({
  "bioformats2raw.layout": Bf2RawLayout,
});

// OME

const Series = z
  .array(z.string())
  .describe(
    "An array of the same length and the same order as the images defined in the OME-XML",
  );

export const OmeSchema = withVersion({
  series: Series,
});

// Axes & coordinate systems

export const AxisTypeSchema = z
  .enum([
    "array",
    "channel",
    "time",
    "space",
    "displacement",
    "coordinate",
    "frequency",
  ])
  .describe("Predefined axis types (strict)");

function createAxisSchema<T extends z.ZodTypeAny>(AxisType: T) {
  return z.object({
    name: z
      .string()
      .min(1)
      .describe("Name of the axis. Must be unique within the coordinate system."),
    longName: z
      .string()
      .describe("Longer name or description of the axis.")
      .optional(),
    type: AxisType
      .describe("Type of the axis. Can be a predefined type or custom type.")
      .optional(),
    discrete: z
      .boolean()
      .describe("Whether the dimension is discrete")
      .optional(),
    unit: z.string().describe("Unit for the axis").optional(),
  });
}

export const AxisSchema = createAxisSchema(z.string());
export const StrictAxisSchema = createAxisSchema(AxisTypeSchema);

function checkAxes(axes: { name: string; type?: string }[], report: Report) {
  if (hasDuplicates(axes.map((ax) => ax.name))) {
    report(`No duplicate axes allowed.`);
  }
  // From axes.schema: oneOf [2-3 space axes, >= 2 array axes]
  let space = axes.filter((ax) => ax.type === "space").length;
  let array = axes.filter((ax) => ax.type === "array").length;
  let space_ok = space >= 2 && space <= 3;
  let array_ok = array >= 2;
  if (space_ok === array_ok) {
    report(
      space_ok
        ? "Axes must not contain both 2-3 space axes and 2+ array axes."
        : space > 3
        ? "Too many space axes."
        : "Missing space axes (expected 2-3 space axes, or at least 2 array axes).",
    );
  }
}

export const AxesSchema = z
  .array(AxisSchema)
  .min(1)
  .max(5)
  .superRefine((axes, ctx) => checkAxes(axes, reporter(ctx)))
  .describe("OME-Zarr Axes.");

export const StrictAxesSchema = z
  .array(StrictAxisSchema)
  .min(1)
  .max(5)
  .superRefine((axes, ctx) => checkAxes(axes, reporter(ctx)))
  .describe("OME-Zarr Axes (strict axis types).");

function createCoordinateSystemSchema<T extends z.ZodTypeAny>(Axes: T) {
  return z
    .object({
      name: z
        .string()
        .min(1)
        .describe(
          "Name of coordinate system. Must be unique among all coordinate systems.",
        ),
      axes: Axes,
    })
    .describe("Coordinate Systems for OME-NGFF");
}

export const CoordinateSystemSchema = createCoordinateSystemSchema(AxesSchema);
export const StrictCoordinateSystemSchema = createCoordinateSystemSchema(
  StrictAxesSchema,
);

function checkCoordinateSystems(systems: { name: string }[], report: Report) {
  if (hasDuplicates(systems.map((cs) => cs.name))) {
    report(`Coordinate system names must be unique.`);
  }
}

export const CoordinateSystemsSchema = z
  .array(CoordinateSystemSchema)
  .superRefine((systems, ctx) => checkCoordinateSystems(systems, reporter(ctx)))
  .describe("OME-Zarr coordinate systems.");

export const StrictCoordinateSystemsSchema = z
  .array(StrictCoordinateSystemSchema)
  .superRefine((systems, ctx) => checkCoordinateSystems(systems, reporter(ctx)))
  .describe("OME-Zarr coordinate systems (strict axis types).");

// Coordinate transformations

export type InputOutput = { name?: string; path?: string };

type TransformationCommon = {
  name?: string;
  input?: InputOutput;
  output?: InputOutput;
};

export type Interpolation = "nearest" | "linear" | "cubic";

export type IdentityTransformation = TransformationCommon & {
  type: "identity";
};
export type MapAxisTransformation = TransformationCommon & {
  type: "mapAxis";
  mapAxis: number[];
};
export type ProjectAxisTransformation = TransformationCommon & {
  type: "projectAxis";
  droppedInputs?: number[];
  createdOutputs?: number[];
};
export type ScaleTransformation = TransformationCommon & {
  type: "scale";
  scale: number[];
};
export type TranslationTransformation = TransformationCommon & {
  type: "translation";
  translation: number[];
};
export type AffineTransformation = TransformationCommon & {
  type: "affine";
  affine?: number[][];
  path?: string;
};
export type RotationTransformation = TransformationCommon & {
  type: "rotation";
  rotation?: number[][];
  path?: string;
};
export type BijectionTransformation = TransformationCommon & {
  type: "bijection";
  forward: CoordinateTransformation;
  inverse: CoordinateTransformation;
};
export type SequenceTransformation = TransformationCommon & {
  type: "sequence";
  transformations: CoordinateTransformation[];
};
export type ByDimensionTransformation = TransformationCommon & {
  type: "byDimension";
  transformations: {
    transformation: CoordinateTransformation;
    inputAxes: number[];
    outputAxes: number[];
  }[];
};
export type DisplacementsTransformation = TransformationCommon & {
  type: "displacements";
  path: string;
  interpolation?: Interpolation;
};
export type CoordinatesTransformation = TransformationCommon & {
  type: "coordinates";
  path: string;
  interpolation?: Interpolation;
};

export type CoordinateTransformation =
  | IdentityTransformation
  | MapAxisTransformation
  | ProjectAxisTransformation
  | ScaleTransformation
  | TranslationTransformation
  | AffineTransformation
  | RotationTransformation
  | BijectionTransformation
  | SequenceTransformation
  | ByDimensionTransformation
  | DisplacementsTransformation
  | CoordinatesTransformation;

/** `{ name?, path? }` reference to a coordinate system (or array, via `path`). */
export const InputOutputSchema = z.object({
  name: z.string().optional(),
  path: z.string().optional(),
});

const AxisIndices = (description: string) =>
  z
    .array(z.number().int().gte(0).lte(4))
    .min(1)
    .max(3)
    .superRefine((idx, ctx) => {
      if (hasDuplicates(idx)) {
        ctx.addIssue({ code: "custom", message: `Indices must be unique.` });
      }
    })
    .describe(description);

const Matrix = z.array(z.array(z.number()));

const InterpolationSchema = z
  .enum(["nearest", "linear", "cubic"])
  .describe(
    "Interpolation method to use when applying the field (default: linear).",
  );

// Parameters for each transformation type (without `name`, `input`, `output`).
// Nested (recursive) transformations are referenced lazily.
const TransformationParams = {
  identity: {
    type: z.literal("identity"),
  },
  mapAxis: {
    type: z.literal("mapAxis"),
    mapAxis: z
      .array(z.number().int().gte(0).lte(4))
      .min(2)
      .max(5)
      .superRefine((idx, ctx) => {
        if (hasDuplicates(idx)) {
          ctx.addIssue({
            code: "custom",
            message: `Each axis index must appear exactly once.`,
          });
        }
      })
      .describe(
        "An array of integers representing the new axis order as zero-based indices of the input axes.",
      ),
  },
  projectAxis: {
    type: z.literal("projectAxis"),
    droppedInputs: AxisIndices(
      "An array of integers representing the indices of the input axes to drop.",
    ).optional(),
    createdOutputs: AxisIndices(
      "An array of integers representing the indices where zeros are inserted in the output coordinate vector.",
    ).optional(),
  },
  scale: {
    type: z.literal("scale"),
    scale: z.array(z.number().gt(0)),
  },
  translation: {
    type: z.literal("translation"),
    translation: z.array(z.number()),
  },
  affine: {
    type: z.literal("affine"),
    affine: Matrix.describe("The (M)x(N+1) affine matrix.").optional(),
    path: z
      .string()
      .describe("Path to a zarr array containing the affine matrix.")
      .optional(),
  },
  rotation: {
    type: z.literal("rotation"),
    rotation: Matrix.describe("The NxN rotation matrix.").optional(),
    path: z
      .string()
      .describe("Path to a zarr array containing the rotation matrix.")
      .optional(),
  },
  bijection: {
    type: z.literal("bijection"),
    forward: z.lazy(() => CoordinateTransformationSchema),
    inverse: z.lazy(() => CoordinateTransformationSchema),
  },
  sequence: {
    type: z.literal("sequence"),
    transformations: z.array(z.lazy(() => CoordinateTransformationSchema)),
  },
  byDimension: {
    type: z.literal("byDimension"),
    transformations: z.array(
      z.object({
        transformation: z.lazy(() => CoordinateTransformationSchema),
        inputAxes: z
          .array(z.number().int().gte(0))
          .describe("Indices of the input axes for this transformation."),
        outputAxes: z
          .array(z.number().int().gte(0))
          .describe("Indices of the output axes for this transformation."),
      }),
    ),
  },
  displacements: {
    type: z.literal("displacements"),
    path: z
      .string()
      .describe("Path to the zarr group containing the displacement field."),
    interpolation: InterpolationSchema.optional(),
  },
  coordinates: {
    type: z.literal("coordinates"),
    path: z
      .string()
      .describe("Path to the zarr group containing the coordinate field."),
    interpolation: InterpolationSchema.optional(),
  },
};

// Constraints that cannot be expressed as plain object shapes.
function checkTransformation(t: CoordinateTransformation, report: Report) {
  switch (t.type) {
    case "projectAxis":
      if (t.droppedInputs === undefined && t.createdOutputs === undefined) {
        report(
          "projectAxis requires at least one of droppedInputs or createdOutputs.",
        );
      }
      break;
    case "affine":
    case "rotation": {
      let matrix = t.type === "affine" ? t.affine : t.rotation;
      if ((matrix === undefined) === (t.path === undefined)) {
        report(`${t.type} requires exactly one of "${t.type}" or "path".`);
      }
      if (t.type === "rotation" && t.rotation !== undefined) {
        let n = t.rotation.length;
        if (
          n < 2 || n > 5 || t.rotation.some((row) => row.length !== n)
        ) {
          report("rotation must be a square NxN matrix with 2 <= N <= 5.", [
            "rotation",
          ]);
        }
      }
      break;
    }
    case "byDimension": {
      // Each output axis must appear in exactly one child's outputAxes.
      let outputs = t.transformations.flatMap((child) => child.outputAxes);
      if (hasDuplicates(outputs)) {
        report(
          "Each output axis must appear in exactly one child transformation's outputAxes.",
          ["transformations"],
        );
      }
      break;
    }
  }
}

function createTransformationSchema<
  I extends z.ZodTypeAny,
  O extends z.ZodTypeAny,
>(input: I, output: O) {
  let common = {
    name: z.string().optional(),
    input,
    output,
  };
  let P = TransformationParams;
  return z
    .discriminatedUnion("type", [
      z.object({ ...common, ...P.identity }),
      z.object({ ...common, ...P.mapAxis }),
      z.object({ ...common, ...P.projectAxis }),
      z.object({ ...common, ...P.scale }),
      z.object({ ...common, ...P.translation }),
      z.object({ ...common, ...P.affine }),
      z.object({ ...common, ...P.rotation }),
      z.object({ ...common, ...P.bijection }),
      z.object({ ...common, ...P.sequence }),
      z.object({ ...common, ...P.byDimension }),
      z.object({ ...common, ...P.displacements }),
      z.object({ ...common, ...P.coordinates }),
    ])
    .superRefine((t, ctx) =>
      checkTransformation(t as unknown as CoordinateTransformation, reporter(ctx))
    )
    .describe("OME-NGFF coordinate transformation.");
}

/**
 * Any coordinate transformation. `input` and `output` are optional,
 * which is the case for transformations nested inside `sequence`,
 * `bijection` and `byDimension`.
 */
export const CoordinateTransformationSchema: z.ZodType<
  CoordinateTransformation
> = z.lazy(() =>
  createTransformationSchema(
    InputOutputSchema.optional(),
    InputOutputSchema.optional(),
  )
);

const NamedReference = z
  .object({
    name: z.string(),
    path: z.string().optional(),
  })
  .describe(
    "Reference to a named coordinate system in the same metadata document (path empty) or in a child group (path provided)",
  );

/**
 * A transformation between two named coordinate systems, as used in
 * `multiscales[].coordinateTransformations`.
 */
export const NamedCoordinateTransformationSchema = createTransformationSchema(
  NamedReference,
  NamedReference,
);

/**
 * A transformation between two referenced coordinate systems, as used in
 * `scene.coordinateTransformations` (no additional reference keys allowed).
 */
export const SceneCoordinateTransformationSchema = createTransformationSchema(
  NamedReference.strict(),
  NamedReference.strict(),
);

// Image

// Transformations from a dataset (array) to the intrinsic coordinate system.
const DatasetInput = InputOutputSchema.extend({ path: z.string() });
const DatasetOutput = InputOutputSchema.extend({ name: z.string() });

const DatasetTransformation = z.discriminatedUnion("type", [
  z.object({
    name: z.string().optional(),
    input: DatasetInput,
    output: DatasetOutput,
    ...TransformationParams.scale,
  }).describe("A single scale transformation"),
  z.object({
    name: z.string().optional(),
    input: DatasetInput,
    output: DatasetOutput,
    ...TransformationParams.identity,
  }).describe("A single identity transformation"),
  z.object({
    name: z.string().optional(),
    input: DatasetInput,
    output: DatasetOutput,
    type: z.literal("sequence"),
    transformations: z
      .array(
        z.discriminatedUnion("type", [
          z.object({
            ...TransformationParams.scale,
            name: z.string().optional(),
          }),
          z.object({
            ...TransformationParams.translation,
            name: z.string().optional(),
          }),
        ]),
      )
      .min(2)
      .max(2),
  }).describe("A sequence of a single scale followed by a single translation"),
]);

const Dataset = z.object({
  path: z.string(),
  coordinateTransformations: z
    .array(DatasetTransformation)
    .min(1)
    .max(1)
    .describe(
      "Multiscale transformations (identity/scale/sequence of scale and translation) from this dataset to the coordinate system specified by 'output'.",
    ),
});

const MultiscaleCoordinateSystems = z
  .array(CoordinateSystemSchema)
  .min(1)
  .superRefine((systems, ctx) => checkCoordinateSystems(systems, reporter(ctx)));

const StrictMultiscaleObject = z.object({
  name: z.string(),
  type: z
    .string()
    .describe("The type of downscaling method used to generate the levels"),
  metadata: z
    .record(z.string(), z.unknown())
    .describe("Information about the downscaling method"),
  datasets: z.array(Dataset).min(1),
  coordinateSystems: MultiscaleCoordinateSystems,
  coordinateTransformations: z
    .array(NamedCoordinateTransformationSchema)
    .min(1)
    .optional(),
});

function checkMultiscale(
  ms: {
    datasets: { coordinateTransformations: { output: { name: string } }[] }[];
    coordinateSystems: { name: string }[];
    coordinateTransformations?: {
      input: { name: string; path?: string };
      output: { name: string; path?: string };
    }[];
  },
  report: Report,
) {
  let names = new Set(ms.coordinateSystems.map((cs) => cs.name));
  let intrinsic = new Set(
    ms.datasets.flatMap((ds) =>
      ds.coordinateTransformations.map((t) => t.output.name)
    ),
  );
  if (intrinsic.size > 1) {
    report(
      "The output coordinate system of every dataset must be the same (intrinsic) coordinate system.",
      ["datasets"],
    );
  }
  for (let name of intrinsic) {
    if (!names.has(name)) {
      report(
        `Dataset output coordinate system "${name}" is not defined in coordinateSystems.`,
        ["datasets"],
      );
    }
  }
  ms.coordinateTransformations?.forEach((t, i) => {
    for (let key of ["input", "output"] as const) {
      let ref = t[key];
      if (ref.path === undefined && !names.has(ref.name)) {
        report(
          `Coordinate system "${ref.name}" is not defined in coordinateSystems.`,
          ["coordinateTransformations", i, key],
        );
      }
    }
  });
}

const Omero = z.object({
  channels: z.array(
    z.object({
      window: z
        .object({
          end: z.number(),
          max: z.number(),
          min: z.number(),
          start: z.number(),
        })
        .optional(),
      label: z.string().optional(),
      family: z.string().optional(),
      color: z.string().optional(),
      active: z.boolean().optional(),
    }),
  ),
});

const StrictMultiscale = StrictMultiscaleObject.superRefine((ms, ctx) =>
  checkMultiscale(ms, reporter(ctx))
);

const Multiscale = StrictMultiscaleObject
  .partial({ name: true, type: true, metadata: true })
  .superRefine((ms, ctx) => checkMultiscale(ms, reporter(ctx)));

function createImageSchema<T extends z.ZodTypeAny>(Multiscale: T) {
  return z.object({
    multiscales: z
      .array(Multiscale)
      .min(1)
      .describe("The multiscale datasets for this image"),
    omero: Omero.optional(),
  });
}

const InnerImageSchema = createImageSchema(Multiscale);
const StrictInnerImageSchema = createImageSchema(StrictMultiscale);

export const ImageSchema = withVersion(InnerImageSchema.shape);

export const StrictImageSchema = withVersion(StrictInnerImageSchema.shape);

// Label

const StrictImageLabelSchema = z.object({
  colors: z
    .array(
      z.object({
        "label-value": z.number().describe("The value of the label"),
        rgba: z
          .array(z.number().int().gte(0).lte(255))
          .min(4)
          .max(4)
          .describe(
            "The RGBA color stored as an array of four integers between 0 and 255",
          )
          .optional(),
      }),
    )
    .min(1)
    .describe("The colors for this label image")
    .superRefine((colors, ctx) => {
      if (hasDuplicates(colors.map((color) => color["label-value"]))) {
        ctx.addIssue({
          code: "custom",
          message: `No duplicate color label-values allowed.`,
        });
      }
    }),
  properties: z
    .array(
      z
        .object({
          "label-value": z
            .number()
            .int()
            .describe("The pixel value for this label"),
        })
        // Arbitrary additional properties are the point of this field.
        .passthrough(),
    )
    .min(1)
    .describe("The properties for this label image")
    .optional(),
  source: z
    .object({ image: z.string().optional() })
    .describe("The source of this label image")
    .optional(),
});

const ImageLabelSchema = StrictImageLabelSchema.partial({
  colors: true,
});

export const LabelSchema = withVersion({
  "image-label": ImageLabelSchema,
});

export const StrictLabelSchema = withVersion({
  "image-label": StrictImageLabelSchema,
});

// Labels group (the `labels/` group listing the label images)

const Labels = z
  .array(z.string())
  .describe("The paths to the labeled multiscale images");

export const LabelsSchema = withVersion({
  labels: Labels,
});

// Well

const StrictInnerWellSchema = z.object({
  images: z
    .array(
      z.object({
        acquisition: z
          .number()
          .int()
          .describe("A unique identifier within the context of the plate")
          .optional(),
        path: z
          .string()
          .min(1)
          .regex(new RegExp("^[A-Za-z0-9_.-]+$"))
          .refine((p) => !/^\.+$/.test(p) && !p.startsWith("__"), {
            message:
              "The path must not consist only of periods or start with the reserved prefix __",
          })
          .describe("The path for this field of view subgroup"),
      }),
    )
    .min(1)
    .describe("The fields of view for this well")
    .superRefine((imgs, ctx) => {
      if (hasDuplicates(imgs.map((img) => img.path))) {
        ctx.addIssue({ code: "custom", message: `No duplicate images allowed.` });
      }
    }),
});

export const WellSchema = withVersion({
  well: StrictInnerWellSchema,
});

export const StrictWellSchema = withVersion({
  well: StrictInnerWellSchema,
});

// Scene

const InnerSceneSchema = z.object({
  coordinateSystems: CoordinateSystemsSchema
    .describe(
      "Coordinate systems to combine with transforms to define spatial relationships",
    )
    .optional(),
  coordinateTransformations: z
    .array(SceneCoordinateTransformationSchema)
    .min(1),
}).superRefine((scene, ctx) => {
  let names = new Set((scene.coordinateSystems ?? []).map((cs) => cs.name));
  scene.coordinateTransformations.forEach((t, i) => {
    for (let key of ["input", "output"] as const) {
      let ref = t[key];
      if (ref.path === undefined && !names.has(ref.name)) {
        reporter(ctx)(
          `Coordinate system "${ref.name}" (without path) is not defined in scene.coordinateSystems.`,
          ["coordinateTransformations", i, key],
        );
      }
    }
  });
}).describe(
  "Scene metadata combining coordinate systems and coordinate transformations to define spatial relationships",
);

export const SceneSchema = withVersion({
  scene: InnerSceneSchema,
});

// Any OME-Zarr group

const OME_KEYS = [
  "bioformats2raw.layout",
  "multiscales",
  "image-label",
  "labels",
  "series",
  "plate",
  "well",
  "scene",
] as const;

function createOmeZarrSchema<
  Image extends z.ZodTypeAny,
  Label extends z.ZodTypeAny,
  Plate extends z.ZodTypeAny,
>(image: Image, label: Label, plate: Plate) {
  return z.object({
    ome: z
      .object({
        version: VersionSchema,
        "bioformats2raw.layout": Bf2RawLayout.optional(),
        multiscales: image.optional(),
        omero: Omero.optional(),
        "image-label": label.optional(),
        labels: Labels.optional(),
        series: Series.optional(),
        plate: plate.optional(),
        well: StrictInnerWellSchema.optional(),
        scene: InnerSceneSchema.optional(),
      })
      .superRefine((ome, ctx) => {
        if (!OME_KEYS.some((key) => ome[key] !== undefined)) {
          ctx.addIssue({
            code: "custom",
            message: `Expected at least one of: ${OME_KEYS.join(", ")}.`,
          });
        }
      })
      .describe("The versioned OME-Zarr Metadata namespace"),
  }).describe("The zarr.json attributes key");
}

/**
 * Any OME-Zarr group's attributes (bioformats2raw, image, label, labels,
 * series, plate, well or scene). Unlike a `z.union`, every recognized key
 * present in `ome` is validated and kept in the output.
 */
export const OmeZarrSchema = createOmeZarrSchema(
  InnerImageSchema.shape.multiscales,
  ImageLabelSchema,
  InnerPlateSchema,
);

/** Like `OmeZarrSchema` but using the strict image, label and plate schemas. */
export const StrictOmeZarrSchema = createOmeZarrSchema(
  StrictInnerImageSchema.shape.multiscales,
  StrictImageLabelSchema,
  StrictInnerPlateSchema,
);
