import { Menu } from "electron";
import type { AppMenu } from "./app-menu.ts";

/**
 * The menu of the app in Electron (plan of more AI products, ticket T11). It
 * wraps the menu API of Electron. `AppMenu` makes the template, with no
 * Electron, so that a unit test reads it.
 */
export class ApplicationMenu {
  /**
   * Makes the menu of `menu` the menu of the app, in the place of the
   * default menu of Electron. On Linux and Windows, it is also the menu bar
   * of each window.
   */
  static set(menu: AppMenu): void {
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu.template()));
  }
}
