import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { SignatureChecks } from "../../src/macos-release/signature-checks.ts";
import { FakeReleaseBuild } from "../fixtures/macos-release/fake-release-build.ts";
import { ReleaseFiles } from "../fixtures/macos-release/release-files.ts";

// The signature checks of rules 6 and 16 of the macOS plan, with the real
// outputs of codesign for a fake build. Stage A signs ad hoc, with no
// hardened runtime (decision I18).

/** The executable of the Renderer helper, relative to the app. */
const renderer = "Contents/Frameworks/Lucidio Helper (Renderer).app/Contents/MacOS/Lucidio Helper (Renderer)";
/** The executable of the GPU helper, relative to the app. */
const gpu = "Contents/Frameworks/Lucidio Helper (GPU).app/Contents/MacOS/Lucidio Helper (GPU)";
/** The executable of the helper with no entitlement, relative to the app. */
const helper = "Contents/Frameworks/Lucidio Helper.app/Contents/MacOS/Lucidio Helper";
/** Two binaries with no entitlement, relative to the app. */
const mantle = "Contents/Frameworks/Mantle.framework/Versions/A/Mantle";
const shipIt = "Contents/Frameworks/Squirrel.framework/Versions/A/Resources/ShipIt";

test("a build with ad hoc signatures and the entitlements of rule 6 passes each signature check of stage A", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const results = await new SignatureChecks(build.commands, false).run(build.app);

  assert.deepEqual(
    results.map((result) => [result.name, result.passed, result.problems]),
    [
      ["the app passes codesign --verify --deep --strict (rule 16)", true, []],
      ["each binary has an ad hoc signature (rules 6 and 16)", true, []],
      ["each binary has the entitlements of rule 6", true, []],
    ],
  );
});

test("reads the signature of each Mach-O file of the app, and of no other file", async (t) => {
  const build = FakeReleaseBuild.make(t);

  await new SignatureChecks(build.commands, false).run(build.app);

  assert.equal(build.binaries.length, 14);
  assert.deepEqual(
    build.commands.calls.filter((call) => call.startsWith("codesign -dv")),
    build.binaries.map((path) => `codesign -dv --entitlements - --xml ${join(build.app, path)}`),
  );
});

test("the verify check refuses an app with a changed file, and gives the reasons of codesign", async (t) => {
  const build = FakeReleaseBuild.make(t);
  build.commands.answer((program, args) =>
    program === "codesign" && args[0] === "--verify"
      ? { exitCode: 1, stdout: ReleaseFiles.toolOutput("codesign-verify-changed-stdout.txt"), stderr: ReleaseFiles.toolOutput("codesign-verify-changed.txt") }
      : undefined,
  );

  const [verify] = await new SignatureChecks(build.commands, false).run(build.app);

  assert.deepEqual(verify.problems, [
    "codesign --verify --deep --strict ended with the exit code 1.",
    "file modified: /tmp/lucidio-release/Lucidio.app/Contents/Resources/electron.icns",
    "/tmp/lucidio-release/Lucidio.app: a sealed resource is missing or invalid",
  ]);
});

test("the ad hoc check refuses a binary with only the signature of the linker, a binary with another signature, and a binary with no signature", async (t) => {
  const build = FakeReleaseBuild.make(t);
  build.answerSignature(mantle, ReleaseFiles.toolOutput("codesign-details-linker-signed.txt"));
  // Not a real output: the details of the GPU helper with no ad hoc flag, as for a signature with an identity. Lucidio has no Apple account yet (decision I8).
  const identity = ReleaseFiles.toolOutput("codesign-details-renderer-helper.txt").replace("flags=0x2(adhoc)", "flags=0x0(none)").replace("Signature=adhoc\n", "");
  build.answerSignature(gpu, identity, ReleaseFiles.toolOutput("codesign-entitlements-renderer-helper.xml"));
  build.commands.answer((program, args) => (program === "codesign" && args.at(-1) === join(build.app, shipIt) ? { exitCode: 1, stderr: ReleaseFiles.toolOutput("codesign-details-unsigned.txt") } : undefined));

  const [, adHoc, entitlements] = await new SignatureChecks(build.commands, false).run(build.app);

  assert.deepEqual(adHoc.problems, [
    `${gpu} does not have an ad hoc signature. Its flags are none.`,
    `${mantle} has only the signature of the linker.`,
    `codesign cannot read the signature of ${shipIt}: /tmp/lucidio-release/Lucidio.app/Contents/Frameworks/Squirrel.framework/Versions/A/Resources/ShipIt: code object is not signed at all`,
  ]);
  assert.deepEqual(entitlements.problems, []);
});

test("the hardened runtime check runs only when the setting is on, and then refuses each binary with no hardened runtime", async (t) => {
  const build = FakeReleaseBuild.make(t);
  build.answerSignature(renderer, ReleaseFiles.toolOutput("codesign-details-runtime.txt"), ReleaseFiles.toolOutput("codesign-entitlements-runtime.xml"));

  const stageA = await new SignatureChecks(build.commands, false).run(build.app);
  const stageB = await new SignatureChecks(build.commands, true).run(build.app);

  assert.equal(
    stageA.some((result) => result.name.includes("hardened runtime")),
    false,
  );
  const runtime = stageB.find((result) => result.name === "each binary has the hardened runtime (rules 6 and 16)");
  assert.deepEqual(
    runtime?.problems,
    build.binaries.filter((path) => path !== renderer).map((path) => `${path} does not have the hardened runtime. Its flags are adhoc.`),
  );
});

test("the entitlement check refuses the three entitlements that rule 6 forbids, another entitlement, and a missing allow-jit", async (t) => {
  const build = FakeReleaseBuild.make(t);
  build.answerSignature(renderer, ReleaseFiles.toolOutput("codesign-details-renderer-helper.txt"), ReleaseFiles.toolOutput("codesign-entitlements-forbidden.xml"));
  build.answerSignature(helper, ReleaseFiles.toolOutput("codesign-details-helper.txt"), ReleaseFiles.toolOutput("codesign-entitlements-renderer-helper.xml"));
  build.answerSignature(gpu, ReleaseFiles.toolOutput("codesign-details-renderer-helper.txt"), ReleaseFiles.toolOutput("codesign-entitlements-helper.xml"));

  const [, , entitlements] = await new SignatureChecks(build.commands, false).run(build.app);

  assert.deepEqual(entitlements.problems, [
    `${gpu} does not have com.apple.security.cs.allow-jit of rule 6.`,
    `${renderer} has com.apple.security.cs.allow-dyld-environment-variables, which rule 6 forbids.`,
    `${renderer} has com.apple.security.cs.disable-library-validation, which rule 6 forbids.`,
    `${renderer} has com.apple.security.device.camera, which rule 6 does not give it.`,
    `${renderer} has com.apple.security.get-task-allow, which rule 6 forbids.`,
    `${helper} has com.apple.security.cs.allow-jit, which rule 6 does not give it.`,
  ]);
});
