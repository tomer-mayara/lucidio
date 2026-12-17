import type { MacApps, MacLaunchResult } from "../../src/lucidio-app/shell/mac-app-launch.ts";

/** Record requests without opening any installed app. */
export class FakeMacApps implements MacApps {
  readonly opened: string[] = [];
  result: MacLaunchResult = "opened";
  private next: Promise<MacLaunchResult> | undefined;

  constructor(
    readonly offered: MacApps["offered"] = [
      { id: "claude-mac", name: "Claude", icon: "claude-webapp" },
    ],
  ) {}

  holdNext(): PromiseWithResolvers<MacLaunchResult> {
    const request = Promise.withResolvers<MacLaunchResult>();
    this.next = request.promise;
    return request;
  }

  open(id: string) {
    this.opened.push(id);
    const result = this.next ?? Promise.resolve(this.result);
    this.next = undefined;
    return result;
  }
}
