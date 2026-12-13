import type { WebContents } from "electron";
import { WebAddress } from "./web-address.ts";

/** A navigation that a page starts, or a redirect, as Electron gives it. */
interface Navigation {
  readonly url: string;
  readonly isMainFrame: boolean;
  preventDefault(): void;
}

/**
 * The hosts where the top-level navigations of a page stay in the app
 * (browser capture plan, rule 15). The page of an AI product can go to the
 * host of its product and to its sign-in hosts (plan of more AI products,
 * rule 8). A sign-in window can go only to the sign-in hosts of its product
 * (rule 13). Thus the two use this rule, each with its own hosts.
 *
 * A host can have a port, for example in a test. Capital letters in a host
 * have no effect: a parsed address has its host in small letters.
 */
export class NavigationRule {
  private readonly hosts: ReadonlySet<string>;

  constructor(hosts: readonly string[]) {
    this.hosts = new Set(hosts.map((host) => host.toLowerCase()));
  }

  /** True when `address` is an http or https address on one of the hosts. */
  allows(address: string): boolean {
    const url = WebAddress.parse(address);
    return url !== undefined && this.hosts.has(url.host);
  }

  /**
   * Applies the rule to `contents`: it stops each top-level navigation and
   * each top-level redirect to an address that the rule does not allow, and
   * gives that address to `stopped`. A navigation in a frame does not change.
   */
  apply(contents: WebContents, stopped: (address: string) => void): void {
    const check = (navigation: Navigation): void => {
      if (!navigation.isMainFrame || this.allows(navigation.url)) return;
      navigation.preventDefault();
      stopped(navigation.url);
    };
    contents.on("will-navigate", check);
    contents.on("will-redirect", check);
  }
}
