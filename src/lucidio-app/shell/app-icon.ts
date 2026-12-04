import { join } from "node:path";
import { nativeImage, type NativeImage } from "electron";

/** The dock of the operating system, where present (macOS). */
export interface AppDock {
  setIcon(image: NativeImage): void;
}

/**
 * Loads the Lucidio PNG icons from the app folder. Wraps Electron's
 * `nativeImage` and returns `undefined` when an icon file is missing or cannot
 * be decoded, so the app still opens.
 */
export class AppIcon {
  private static readonly windowFile = join("assets", "icons", "lucidio-icon-512.png");
  private static readonly macDockFile = join("assets", "icons", "lucidio-dock-512.png");

  private constructor(
    private readonly appFolder: string,
    private readonly onError?: (message: string) => void,
  ) {}

  static fromFolder(appFolder: string, onError?: (message: string) => void): AppIcon {
    return new AppIcon(appFolder, onError);
  }

  /** The full-bleed PNG icon for the Electron window (Linux and Windows). */
  windowIcon(): NativeImage | undefined {
    return this.loadImage(AppIcon.windowFile);
  }

  /**
   * Sets the macOS Dock icon when the app is not packaged (for example with
   * `bun run app`). Packaged macOS builds use `lucidio.icns` from the app
   * bundle instead.
   */
  applyDockIcon(dock: AppDock | undefined, isPackaged: boolean): void {
    if (isPackaged || dock === undefined) return;
    const image = this.loadImage(AppIcon.macDockFile);
    if (image !== undefined) dock.setIcon(image);
  }

  private loadImage(relativePath: string): NativeImage | undefined {
    const filePath = join(this.appFolder, relativePath);
    const image = nativeImage.createFromPath(filePath);
    if (image.isEmpty()) {
      this.onError?.(`Lucidio could not load its app icon from ${filePath}.`);
      return undefined;
    }
    return image;
  }
}
