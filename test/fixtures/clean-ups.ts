/**
 * The clean-up steps of a test fixture. The fixture adds the step of each
 * thing when it makes the thing. `close()` runs the steps in the reverse
 * order, so the last thing goes first. It runs each step also after a failed
 * step, and then rejects with the first error.
 */
export class CleanUps {
  private readonly steps: (() => unknown)[] = [];

  add(step: () => unknown): void {
    this.steps.push(step);
  }

  async close(): Promise<void> {
    const errors: unknown[] = [];
    for (const step of this.steps.toReversed()) {
      try {
        await step();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  }
}
