import { readFileSync } from "node:fs";
import { RepositoryFolder } from "../repository-folder.ts";

/**
 * The fixture files of the release tests. `tool-outputs/` has real outputs
 * of the tools of macOS from the owner's Mac (macOS 27.2, from 8 December
 * 2026), for the fake command runner. Each path of the owner's Mac in them is a
 * neutral path, for example `/tmp/lucidio-release/Lucidio.app`. They have no
 * name of a person, no token and no key. `expected/` has the files that the
 * release code must write.
 */
export class ReleaseFiles {
  /** The text of a real output of a tool, in `tool-outputs/`. */
  static toolOutput(name: string): string {
    return ReleaseFiles.read("tool-outputs", name);
  }

  /** The text of a file that the release code must write, in `expected/`. */
  static expected(name: string): string {
    return ReleaseFiles.read("expected", name);
  }

  private static read(folder: string, name: string): string {
    return readFileSync(RepositoryFolder.path("test", "fixtures", "macos-release", folder, name), "utf8");
  }
}
