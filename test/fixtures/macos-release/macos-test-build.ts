/**
 * The app and the package that `bun run test:macos` made in its temporary
 * folder, for the Mac-only tests and the scenarios with the tag `@macos-app`.
 * The runner gives their paths in two environment variables.
 */
export class MacosTestBuild {
  /** The variable with the path of `Lucidio.app`. */
  static readonly appVariable = "MACOS_TEST_APP";
  /** The variable with the path of `Lucidio-<version>.pkg`. */
  static readonly packageVariable = "MACOS_TEST_PACKAGE";

  /** The variables that the runner gives to the tests. */
  static variables(app: string, packagePath: string): Record<string, string> {
    return { [MacosTestBuild.appVariable]: app, [MacosTestBuild.packageVariable]: packagePath };
  }

  /** The path of the app, or undefined when `bun run test:macos` did not start the test. */
  static app(): string | undefined {
    return process.env[MacosTestBuild.appVariable];
  }

  /** The path of the package, or undefined when `bun run test:macos` did not start the test. */
  static packagePath(): string | undefined {
    return process.env[MacosTestBuild.packageVariable];
  }
}
