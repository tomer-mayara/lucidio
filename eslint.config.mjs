import tseslint from "typescript-eslint";

/** Rule 5 of the macOS plan: the app has no update code. IT sends each version with MDM. */
const noUpdateCode = "The app has no update code. IT sends each version with MDM (macOS plan, rule 5).";

export default [
  {
    files: ["src/**/*.ts", "test/**/*.ts"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    // The import of autoUpdater by name, or of all of Electron with "* as".
    // The second rule finds `electron.autoUpdater` after another import.
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "electron", importNames: ["autoUpdater"], message: noUpdateCode }] }],
      "no-restricted-properties": ["error", { property: "autoUpdater", message: noUpdateCode }],
    },
  },
];
