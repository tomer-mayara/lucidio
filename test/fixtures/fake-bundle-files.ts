import type { BundleFiles } from "../../src/lucidio-app/shell/bundle-watch.ts";

/**
 * The file `Contents/Info.plist` of the bundle of the app, for the unit
 * tests of `BundleWatch`. Each read gives what the test set last: the
 * property list of a version, other text or bytes, or an error of the file
 * system.
 */
export class FakeBundleFiles implements BundleFiles {
  /** The path of each read, in the order of the reads. */
  readonly reads: string[] = [];
  /** The bytes that a read gives, or the error that it throws. */
  private content: Uint8Array | Error;

  /** A file with the property list of an app with `version`. */
  constructor(version: string) {
    this.content = FakeBundleFiles.bytes(FakeBundleFiles.infoPlist(version));
  }

  /**
   * An `Info.plist` in the XML form that `@electron/packager` writes, with
   * `version` as `CFBundleShortVersionString` and `CFBundleVersion`. As in
   * the Electron app, inner dicts, an array and `<true/>` come before the
   * version.
   */
  static infoPlist(version: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>CFBundleDisplayName</key>
    <string>Lucidio</string>
    <key>CFBundleExecutable</key>
    <string>Lucidio</string>
    <key>CFBundleIdentifier</key>
    <string>ai.lucidio.app</string>
    <key>ElectronAsarIntegrity</key>
    <dict>
      <key>Resources/app.asar</key>
      <dict>
        <key>algorithm</key>
        <string>SHA256</string>
        <key>hash</key>
        <string>0000000000000000000000000000000000000000000000000000000000000000</string>
      </dict>
    </dict>
    <key>LSArchitecturePriority</key>
    <array>
      <string>arm64</string>
    </array>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>CFBundleShortVersionString</key>
    <string>${version}</string>
    <key>CFBundleVersion</key>
    <string>${version}</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
  </dict>
</plist>
`;
  }

  /** From now on, the file has the property list of an app with `version`. */
  setVersion(version: string): void {
    this.setText(FakeBundleFiles.infoPlist(version));
  }

  /** From now on, the file has `text`, in UTF-8. */
  setText(text: string): void {
    this.content = FakeBundleFiles.bytes(text);
  }

  /** From now on, the file has `bytes`. */
  setBytes(bytes: Uint8Array): void {
    this.content = bytes;
  }

  /**
   * From now on, each read fails with the error of the file system with
   * `code`: for example `ENOENT` when the file is missing, or `EACCES` when
   * the app has no permission to read it.
   */
  fail(code: string): void {
    this.content = Object.assign(new Error(`${code}: the fake file system refuses the read`), { code });
  }

  read(path: string): Uint8Array {
    this.reads.push(path);
    if (this.content instanceof Error) throw this.content;
    return this.content;
  }

  private static bytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
  }
}
