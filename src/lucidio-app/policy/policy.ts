import type { PolicyResult } from "../audit-log/capture-record.ts";
import { type ModelRule, PolicyFileCheck, type Product } from "./policy-file-check.ts";

/**
 * The result of `Policy.read()`: the policy, or the errors of the document.
 * Each error names the field and the rule, never a value of the file.
 */
export type PolicyReading = { readonly policy: Policy } | { readonly errors: readonly string[] };

/**
 * The policy of the employee's group, from its policy file (plan of the
 * policy file and the OTEL records, rules 2 and 6). It has the rules of the
 * checks. The app does not block: a check gives what the policy would decide,
 * and the app permits the request in each case (observe mode).
 */
export class Policy {
  private constructor(
    /** The `id` of the policy file. Each result of a check has it. */
    private readonly id: string,
    /** The model rule of each AI product that has one. */
    private readonly modelRules: ReadonlyMap<Product, ModelRule>,
  ) {}

  /**
   * Reads a policy document, for example the JSON value of the policy file.
   * Gives the policy when the document matches the contract and the rules
   * that its JSON Schema cannot check. Else gives each error.
   */
  static read(document: unknown): PolicyReading {
    const check = new PolicyFileCheck();
    const fields = check.read(document);
    return fields === undefined ? { errors: check.errors } : { policy: new Policy(fields.id, fields.modelRules) };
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
