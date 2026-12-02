import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020, type SchemaObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { RepositoryFolder } from "./repository-folder.ts";

/**
 * The JSON Schema of an event log line, which `bun run contracts` makes from
 * the contract in dist/contracts/. It uses the Ajv class for JSON Schema
 * 2020-12, because the schemas use `unevaluatedProperties`.
 */
export class CaptureRecordSchema {
  private static readonly folder = RepositoryFolder.path("dist", "contracts");

  private constructor(
    private readonly ajv: Ajv2020,
    private readonly validate: ValidateFunction,
  ) {}

  static load(): CaptureRecordSchema {
    const ajv = new Ajv2020({ strict: true, allErrors: true });
    addFormats.default(ajv);
    for (const file of CaptureRecordSchema.schemaFiles()) {
      const schema: unknown = JSON.parse(readFileSync(join(CaptureRecordSchema.folder, file), "utf8"));
      if (!CaptureRecordSchema.isSchema(schema)) throw new Error(`${file} is not a JSON Schema object.`);
      ajv.addSchema(schema);
    }
    const validate = ajv.getSchema("CaptureRecord.json");
    if (validate === undefined) throw new Error(`${CaptureRecordSchema.folder} has no CaptureRecord.json.`);
    return new CaptureRecordSchema(ajv, validate);
  }

  /** The errors of the value, or undefined when it is a valid line. */
  errors(value: unknown): string | undefined {
    return this.validate(value) ? undefined : this.ajv.errorsText(this.validate.errors);
  }

  private static schemaFiles(): string[] {
    try {
      return readdirSync(CaptureRecordSchema.folder).filter((file) => file.endsWith(".json"));
    } catch (error) {
      throw new Error(`Run "bun run contracts" first. It writes the JSON Schema to ${CaptureRecordSchema.folder}.`, { cause: error });
    }
  }

  private static isSchema(value: unknown): value is SchemaObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
