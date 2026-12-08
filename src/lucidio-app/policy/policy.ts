import type { PolicyResult } from "../audit-log/capture-record.ts";
import { type ModelRule, PolicyFileCheck, type OtelSettings, type Product, type RecordSettings } from "./policy-file-check.ts";

/**
 * The result of `Policy.read()`: the policy, or the errors of the document.
 * Each error names the field and the rule, never a value of the file.
 */
export type PolicyReading = { readonly policy: Policy } | { readonly errors: readonly string[] };

/**
 * The policy of the employee's group, from its policy file (plan of the
 * policy file and the OTEL records, rules 2 and 6). It has the rules of the
 * checks, and the OTEL settings of the sender. The app does not block: a
 * check gives what the policy would decide, and the app permits the request
 * in each case (observe mode).
 */
export class Policy {
  /**
   * The OTEL settings. The field is private with `#`, so that an inspection of
   * the policy, for example in a console message, does not show the headers
   * (rule 12).
   */
  readonly #otel: OtelSettings;

  private constructor(
    /** The `id` of the policy file. Each result of a check has it. */
    private readonly id: string,
    /** The model rule of each AI product that has one. */
    private readonly modelRules: ReadonlyMap<Product, ModelRule>,
    /**
     * The settings of `records`, with the default value of each field that
     * the file does not have: the text (rule 7) and the size limit of the
     * send buffer (rule 9). `main.ts` gives the size limit to the event log
     * as a value, because the audit log does not use the policy.
     */
    readonly records: RecordSettings,
    otel: OtelSettings,
  ) {
    this.#otel = otel;
  }

  /**
   * Where the app sends the records: the logs endpoint and the headers, as
   * plain values. `main.ts` gives them to the sender, because the audit log
   * does not use the policy. A header value can be a key: give it only to
   * the request (rule 12).
   */
  get otel(): OtelSettings {
    return this.#otel;
  }

  /**
   * Reads a policy document, for example the JSON value of the policy file.
   * Gives the policy when the document matches the contract and the rules
   * that its JSON Schema cannot check. Else gives each error.
   */
  static read(document: unknown): PolicyReading {
    const check = new PolicyFileCheck();
    const fields = check.read(document);
    return fields === undefined ? { errors: check.errors } : { policy: new Policy(fields.id, fields.modelRules, fields.records, fields.otel) };
  }

  /**
   * Check 2: what the policy would decide for a prompt with the model
   * `model` in the AI product `product`. The comparison is exact, with the
   * same case:
   *
   * - The model rule of the product lists the model: `permit`, with the rule.
   * - The model rule does not list it: `would-block`, with the rule.
   * - The product has no model rule, or the prompt has no model: `permit`,
   *   with no rule.
   */
  checkModel(product: Product, model: string | undefined): PolicyResult {
    const rule = this.modelRules.get(product);
    if (rule === undefined || model === undefined) return { decision: "permit", policyId: this.id };
    return { decision: rule.models.has(model) ? "permit" : "would-block", rule: rule.id, policyId: this.id };
  }
}
