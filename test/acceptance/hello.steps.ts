import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Then, When, type World } from "@cucumber/cucumber";

interface StarterWorld extends World {
  output: string;
}

When("I run the starter", function (this: StarterWorld) {
  this.output = execFileSync(process.execPath, ["dist/src/index.js"], { encoding: "utf8" });
});

Then("it prints {string}", function (this: StarterWorld, expected: string) {
  assert.equal(this.output, `${expected}\n`);
});
