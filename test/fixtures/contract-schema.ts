import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020, type SchemaObject, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { RepositoryFolder } from "./repository-folder.ts";

/** The JSON Schema of each contract: an event log line, a policy file, and the release list of the download page. */
type ContractSchemaName = "CaptureRecord.json" | "PolicyFile.json" | "ReleaseList.json";

/**
 * The JSON Schema of a contract, which `bun run contracts` makes from the
 * contracts in dist/contracts/. It uses the Ajv class for JSON Schema
 * 2020-12, because the schemas use `unevaluatedProperties`.
 */
export class ContractSchema {
  private static readonly folder = RepositoryFolder.path("dist", "contracts");

  private constructor(
    private readonly ajv: Ajv2020,
    private readonly validate: ValidateFunction,
  ) {}

  /** The schema with this name. It can refer to each other schema in the folder. */
  static load(name: ContractSchemaName): ContractSchema {
    const ajv = new Ajv2020({ strict: true, allErrors: true });
    addFormats.default(ajv);
    for (const file of ContractSchema.schemaFiles()) {
      const schema: unknown = JSON.parse(readFileSync(join(ContractSchema.folder, file), "utf8"));
      if (!ContractSchema.isSchema(schema)) throw new Error(`${file} is not a JSON Schema object.`);
      ajv.addSchema(schema);
    }
    const validate = ajv.getSchema(name);
    if (validate === undefined) throw new Error(`${ContractSchema.folder} has no ${name}.`);
    return new ContractSchema(ajv, validate);
  }

  /** The values of an enum of the contracts, for example the AI products, in the order of the contract. */
  static enumValues(name: "Product.json"): unknown[] {
    const schema: unknown = JSON.parse(readFileSync(join(ContractSchema.folder, name), "utf8"));
    const values = typeof schema === "object" && schema !== null && "enum" in schema ? schema.enum : undefined;
    if (!Array.isArray(values)) throw new Error(`${name} has no enum.`);
    return values;
  }

  /** The errors of the value, or undefined when the value matches the schema. */
  errors(value: unknown): string | undefined {
    return this.validate(value) ? undefined : this.ajv.errorsText(this.validate.errors);
  }

  private static schemaFiles(): string[] {
    try {
      return readdirSync(ContractSchema.folder).filter((file) => file.endsWith(".json"));
    } catch (error) {
      throw new Error(`Run "bun run contracts" first. It writes the JSON Schema to ${ContractSchema.folder}.`, { cause: error });
    }
  }

  private static isSchema(value: unknown): value is SchemaObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
