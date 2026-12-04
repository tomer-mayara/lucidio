import { join } from "node:path";
import { nativeImage, type NativeImage } from "electron";

/** The dock of the operating system, where present (macOS). */
export interface DockIconTarget {
  setIcon(image: NativeImage): void;
}

export interface AppIconLoadOptions {
  /** Operating system platform used to choose the icon format. Defaults to the current platform. */
  readonly platform?: NodeJS.Platform;
  /** Receives a message when the icon file is missing or cannot be read. */
  readonly onError?: (message: string) => void;
}

/**
 * Loads the Lucidio app icon from the application folder and applies it to
 * the operating system dock where supported.
 */
export class AppIcon {
  private static readonly folder = join("assets", "icons");

  private constructor(
    /** The absolute path of the loaded icon file. */
    readonly filePath: string,
    /** The decoded icon image for Electron window and dock APIs. */
    readonly image: NativeImage,
  ) {}

  /** The relative path of the runtime icon for `platform`, from the app folder. */
  static relativePath(platform: NodeJS.Platform = process.platform): string {
    const fileName = platform === "win32" ? "lucidio.ico" : "lucidio-icon-512.png";
    return join(AppIcon.folder, fileName);
  }

  /**
   * Loads the app icon from `appFolder`. Returns `undefined` when the file is
   * missing or cannot be decoded as an image.
   */
  static load(appFolder: string, options?: AppIconLoadOptions): AppIcon | undefined {
    const filePath = join(appFolder, AppIcon.relativePath(options?.platform));
    const image = nativeImage.createFromPath(filePath);
    if (image.isEmpty()) {
      options?.onError?.(`Lucidio could not load its app icon from ${filePath}.`);
      return undefined;
    }
    return new AppIcon(filePath, image);
  }

  /** Applies the icon to the dock when the platform provides one (macOS). */
  applyToDock(dock: DockIconTarget | undefined): void {
    dock?.setIcon(this.image);
  }
}
