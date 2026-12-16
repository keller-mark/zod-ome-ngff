import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as url from "node:url";

import * as glob from "glob";
import { z } from "zod";
import camelcase from "camelcase";

let __dirname = path.dirname(url.fileURLToPath(import.meta.url));
let fixtures = path.join(__dirname, "..");

export function globber(version: string) {
  return async (pattern: string) => {
    let files = await glob.glob(
      path.join(fixtures, version, "examples", pattern),
    );
    return files.map((file) => ({
      name: path.basename(file),
      path: file,
      json: () => fs.readFile(file, { encoding: "utf-8" }).then((text) => {
        const exampleObject = JSON.parse(text);
        if (["0.1", "0.2", "0.3", "0.4"].includes(version)) {
          return exampleObject;
        }
        // Starting with v0.5, the examples are structured like Zarr v3 zarr.json contents.
        return exampleObject["attributes"];
      }),
    }));
  };
}

let Test = z.object({
  formerly: z.string(),
  data: z.any(),
  valid: z.boolean(),
});

let Suite = z.object({
  description: z.string(),
  schema: z.object({
    id: z.string(),
  }),
  tests: z.array(Test),
});

export async function gather_test_cases<T extends Record<string, z.ZodSchema>>(
  version: "0.4" | "0.5" | "latest",
  schemas: T,
) {
  let files = await glob.glob(
    path.join(__dirname, "..", version, "/tests/*.json"),
  );

  let cases = files.map(async (file) => {
    let suite = await fs.readFile(file, "utf-8")
      .then(JSON.parse)
      .then(Suite.parse);

    let cased = camelcase(suite.schema.id.split("/").pop()!);
    let name = cased.charAt(0).toUpperCase() +
      cased.slice(1) as keyof typeof schemas;

    return Object.assign(suite, { Schema: schemas[name] });
  });

  return Promise.all(cases);
}

/** Parse JSON that may contain whole-line `//` comments (as some spec examples do). */
export function parse_jsonc(text: string) {
  return JSON.parse(
    text
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n"),
  );
}

let Conformance = z.object({
  schema: z.object({ id: z.string() }),
  valid: z.boolean().optional(),
  strict: z.boolean().optional(),
});

function schema_export_name(schema_id: string) {
  // e.g. "schemas/strict_image.schema" -> "StrictImageSchema"
  let base = path.basename(schema_id).replace(/\.schema$/, "");
  let cased = camelcase(base);
  return cased.charAt(0).toUpperCase() + cased.slice(1) + "Schema";
}

/**
 * Starting with v0.6 (ome/ngff-spec), test cases are individual JSON files under
 * `tests/attributes/{spec,strict}/{valid,invalid}/<kind>/*.json`, each with a
 * `_conformance` key describing the schema and expected validity.
 */
export async function gather_attribute_cases<
  T extends Record<string, unknown>,
>(version: "0.6", schemas: T) {
  let root = path.join(fixtures, version, "tests", "attributes");
  let files = (await glob.glob(path.join(root, "**", "*.json"))).sort();
  return Promise.all(files.map(async (file) => {
    let data = JSON.parse(await fs.readFile(file, "utf-8"));
    // A few cases have no `_conformance` key; like the upstream harness,
    // treat them as valid and infer the schema from the directory name.
    let [level, , kind] = path.relative(root, file).split(path.sep);
    let conformance = Conformance.parse(data["_conformance"] ?? {
      schema: {
        id: `schemas/${level === "strict" ? "strict_" : ""}${
          kind === "transforms" ? "image" : kind
        }.schema`,
      },
      strict: level === "strict",
    });
    let schema_name = schema_export_name(conformance.schema.id);
    let Schema = schemas[schema_name];
    if (!Schema) {
      throw new Error(`No export ${schema_name} for ${file}`);
    }
    return {
      id: path.relative(root, file).replace(/\.json$/, ""),
      schema_name,
      Schema: Schema as unknown as z.ZodSchema,
      data,
      valid: conformance.valid ?? true,
      strict: conformance.strict ?? false,
    };
  }));
}

/**
 * Gather the spec examples (`examples/<dir>/*.json`) together with the schema
 * name declared in the `.config.json` of their directory.
 */
export async function gather_examples(version: "0.6") {
  let root = path.join(fixtures, version, "examples");
  let configs = (await glob.glob(path.join(root, "**", ".config.json"), {
    dot: true,
  })).sort();
  let examples = [];
  for (let config_file of configs) {
    let config = JSON.parse(await fs.readFile(config_file, "utf-8"));
    let dir = path.dirname(config_file);
    let files = (await glob.glob(path.join(dir, "*.json"))).sort();
    for (let file of files) {
      examples.push({
        id: path.relative(root, file).replace(/\.json$/, ""),
        schema_name: schema_export_name(config.schema as string),
        json: parse_jsonc(await fs.readFile(file, "utf-8")),
      });
    }
  }
  return examples;
}
