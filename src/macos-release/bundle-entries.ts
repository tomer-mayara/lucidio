import { readdirSync } from "node:fs";
import { join } from "node:path";

/** A folder, a file or a symbolic link in a bundle on the disk. */
export interface BundleEntry {
  /** The path relative to the bundle, with "/" between the names. For example `Contents/MacOS/Lucidio`. */
  readonly path: string;
  readonly type: "folder" | "file" | "link";
}

/**
 * The entries of a bundle on the disk, for example `Lucidio.app`, for the
 * release checks. A bundle has links, for example `Versions/Current` in a
 * framework. The list does not follow them. Thus each entry is in the list
 * one time.
 */
export class BundleEntries {
  /** Each folder, file and link in `bundle` and in its subfolders, sorted by the path. Throws for another kind of entry. */
  static list(bundle: string): BundleEntry[] {
    return BundleEntries.collect(bundle, "").sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  private static collect(bundle: string, folder: string): BundleEntry[] {
    return readdirSync(join(bundle, folder), { withFileTypes: true }).flatMap((entry): BundleEntry[] => {
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (entry.isSymbolicLink()) return [{ path, type: "link" }];
      if (entry.isDirectory()) return [{ path, type: "folder" }, ...BundleEntries.collect(bundle, path)];
      if (entry.isFile()) return [{ path, type: "file" }];
      throw new Error(`${join(bundle, path)} is not a folder, a file or a link.`);
    });
  }
}
