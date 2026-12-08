import { parseArgs } from "node:util";

/**
 * The only option of a manual program: a whole number in a range, for
 * example `--port 4318`. The option can also have the form `--port=4318`.
 * The manual check of item 7 and the live helper of item 8 use it (plan of
 * the policy file and the OTEL records).
 */
export class WholeNumberOption {
  constructor(
    /** The name of the option, with no `--`. */
    private readonly name: string,
    private readonly lowest: number,
    private readonly highest: number,
    /** The value when the arguments do not have the option. */
    private readonly defaultValue: number,
    /** The unit of the number for the error, for example `seconds`. */
    private readonly unit?: string,
  ) {}

  /**
   * The value of the option in the arguments of the program: the arguments
   * after the path of the program. Throws an error that names the option when
   * an argument is wrong.
   */
  read(args: readonly string[]): number {
    let value: unknown;
    try {
      value = parseArgs({ args: [...args], options: { [this.name]: { type: "string" } }, allowPositionals: false, strict: true }).values[this.name];
    } catch {
      throw new Error(`An option is not known, has no value, or an argument is not an option. The only option is --${this.name}.`);
    }
    if (value === undefined) return this.defaultValue;
    const digits = new RegExp(`^[0-9]{1,${String(this.highest).length}}$`);
    const number = Number(value);
    if (typeof value !== "string" || !digits.test(value) || number < this.lowest || number > this.highest) {
      const unit = this.unit === undefined ? "" : ` of ${this.unit}`;
      throw new Error(`--${this.name} must be a whole number${unit} from ${this.lowest} to ${this.highest}.`);
    }
    return number;
  }
}
