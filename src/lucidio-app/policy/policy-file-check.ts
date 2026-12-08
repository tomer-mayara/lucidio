import type { RecordBase } from "../audit-log/capture-record.ts";
import { JsonFields } from "./json-fields.ts";
import { OtelAddress, OtelHeaders } from "./otel-settings.ts";

/** An AI product that a rule can name. */
export type Product = RecordBase["product"];

/** A model rule: the models that the group can use in one AI product (check 2). */
export interface ModelRule {
  readonly id: string;
  /** The model IDs, as the request sends them. */
  readonly models: ReadonlySet<string>;
}

/** The fields of a policy file that the app uses. */
interface PolicyFields {
  /** The `id` of the policy file. */
  readonly id: string;
  /** The model rule of each AI product that has one. */
  readonly modelRules: ReadonlyMap<Product, ModelRule>;
}

/**
 * Checks a policy document against its contract,
 * contracts/lucidio-app/policy-file.tsp, and against the rules that the
 * JSON Schema of the contract cannot check (plan of the policy file and the
 * OTEL records, rule 2):
 *
 * - the checks of `OtelAddress` and `OtelHeaders`,
 * - at most one model rule for each AI product,
 * - a unique `id` for each rule.
 *
 * The app has no JSON Schema validator, so the check makes each rule of the
 * contract itself. An interface test checks that it agrees with the JSON
 * Schema. Each error names the field and the rule, never a value of the
 * file (rules 4 and 12). Use one check for one document.
 */
export class PolicyFileCheck {
  /** The AI products that a rule can name: the values of `Product` in the contract. */
  private static readonly products: readonly Product[] = ["chatgpt"];
  /** A name of a policy or a rule: `PolicyName` in the contract. */
  private static readonly name = /^[A-Za-z0-9._-]{1,64}$/;

  private readonly found: string[] = [];

  /** The errors that `read()` found, in the order of the fields. */
  get errors(): readonly string[] {
    return this.found;
  }

  /** The fields of the document that the app uses, or undefined when the document has an error. */
  read(document: unknown): PolicyFields | undefined {
    const file = this.object("", document, ["formatVersion", "id", "records", "otel", "rules"], ["formatVersion", "id", "otel", "rules"]);
    if (file === undefined) return undefined;
    const formatVersion = file.field("formatVersion");
    if (formatVersion !== undefined && formatVersion !== 1) this.refuse("formatVersion", "must be 1");
    const id = this.policyName("id", file.field("id"));
    this.records(file.field("records"));
    this.otel(file.field("otel"));
    const modelRules = this.rules(file.field("rules"));
    return this.found.length === 0 && id !== undefined && modelRules !== undefined ? { id, modelRules } : undefined;
  }

  /** Adds an error: the field, and the rule that the value breaks. The field "" is the whole file. */
  private refuse(field: string, rule: string): void {
    this.found.push(`${field === "" ? "the file" : field} ${rule}`);
  }

  /**
   * The fields of `value` when it is a JSON object. Adds an error when the
   * object has a field that `known` does not name, and for each field of
   * `required` that it does not have. When `value` is not an object, adds an
   * error and gives undefined.
   */
  private object(field: string, value: unknown, known: readonly string[], required: readonly string[]): JsonFields | undefined {
    const fields = JsonFields.of(value);
    if (fields === undefined) {
      this.refuse(field, "must be a JSON object");
      return undefined;
    }
    if (fields.entries().some(([name]) => !known.includes(name))) this.refuse(field, "has a field that the app does not know");
    for (const name of required) {
      if (fields.field(name) === undefined) this.refuse(field === "" ? name : `${field}.${name}`, "is missing");
    }
    return fields;
  }

  /** The name, or undefined when it is absent or not correct. */
  private policyName(field: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string" && PolicyFileCheck.name.test(value)) return value;
    this.refuse(field, "must be 1 to 64 letters, digits, '.', '_' or '-'");
    return undefined;
  }

  /** Checks the optional `records`. The app uses its settings from later work items. */
  private records(value: unknown): void {
    if (value === undefined) return;
    const records = this.object("records", value, ["text", "localLimitMiB"], []);
    const text = records?.field("text");
    if (text !== undefined && typeof text !== "boolean") this.refuse("records.text", "must be true or false");
    const limit = records?.field("localLimitMiB");
    if (limit !== undefined && !(typeof limit === "number" && Number.isInteger(limit) && limit >= 1 && limit <= 1024)) {
      this.refuse("records.localLimitMiB", "must be a whole number from 1 to 1024");
    }
  }

  /** Checks `otel`. The app sends the records from a later work item. */
  private otel(value: unknown): void {
    if (value === undefined) return;
    const otel = this.object("otel", value, ["logsEndpoint", "headers"], ["logsEndpoint"]);
    const logsEndpoint = otel?.field("logsEndpoint");
    const addressError = logsEndpoint === undefined ? undefined : OtelAddress.error(logsEndpoint);
    if (addressError !== undefined) this.refuse("otel.logsEndpoint", addressError);
    const headers = otel?.field("headers");
    for (const error of headers === undefined ? [] : OtelHeaders.errors(headers)) this.refuse("otel.headers", error);
  }

  /** The model rule of each AI product, or undefined when `rules` is absent or not a list. */
  private rules(value: unknown): Map<Product, ModelRule> | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      this.refuse("rules", "must be a list");
      return undefined;
    }
    const byProduct = new Map<Product, ModelRule>();
    const ids = new Set<string>();
    let sameProduct = false;
    let sameId = false;
    value.forEach((item: unknown, index) => {
      const rule = this.modelRule(`rules[${index}]`, item);
      if (rule === undefined) return;
      sameProduct ||= byProduct.has(rule.product);
      sameId ||= ids.has(rule.id);
      if (!byProduct.has(rule.product)) byProduct.set(rule.product, rule);
      ids.add(rule.id);
    });
    if (sameProduct) this.refuse("rules", "must have at most one model rule for each AI product");
    if (sameId) this.refuse("rules", "must have a unique id for each rule");
    return byProduct;
  }

  /** The model rule and its AI product, or undefined when the rule has an error. */
  private modelRule(field: string, value: unknown): (ModelRule & { readonly product: Product }) | undefined {
    const rule = this.object(field, value, ["id", "product", "models"], ["id", "product", "models"]);
    if (rule === undefined) return undefined;
    const id = this.policyName(`${field}.id`, rule.field("id"));
    const product = this.product(`${field}.product`, rule.field("product"));
    const models = this.models(`${field}.models`, rule.field("models"));
    return id === undefined || product === undefined || models === undefined ? undefined : { id, product, models };
  }

  /** The AI product, or undefined when it is absent or not a product of the contract. */
  private product(field: string, value: unknown): Product | undefined {
    if (value === undefined) return undefined;
    const product = PolicyFileCheck.products.find((known) => known === value);
    if (product === undefined) this.refuse(field, `must be ${PolicyFileCheck.products.map((known) => `"${known}"`).join(" or ")}`);
    return product;
  }

  /** The models, or undefined when they are absent or not a list of texts with one model or more. */
  private models(field: string, value: unknown): ReadonlySet<string> | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length === 0) {
      this.refuse(field, "must be a list with one model or more");
      return undefined;
    }
    const models = new Set<string>();
    let correct = true;
    value.forEach((model: unknown, index) => {
      if (typeof model === "string" && model !== "") {
        models.add(model);
      } else {
        this.refuse(`${field}[${index}]`, "must be a text with one character or more");
        correct = false;
      }
    });
    return correct ? models : undefined;
  }
}
