import { app, BaseWindow } from "electron";
import { appendFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const folder = join(process.resourcesPath, "../../..", app.name);
app.commandLine.appendSwitch("use-mock-keychain");
app.setPath("userData", folder);
const running = join(folder, "running");
app.on("quit", () => rmSync(running, { force: true }));
setInterval(() => {
  if (!existsSync(folder) || existsSync(join(folder, "stop"))) app.exit();
}, 50);
setTimeout(() => app.exit(), 60_000);

app.on("ready", () => {
  const window = new BaseWindow({ width: 240, height: 100, title: "Test Agent", show: false });
  window.on("focus", () => appendFileSync(join(folder, "focus"), `${process.pid}\n`));
  app.on("activate", () => {
    appendFileSync(join(folder, "activate"), `${process.pid}\n`);
    window.focus();
  });
  window.show();
  writeFileSync(running, String(process.pid));
});
