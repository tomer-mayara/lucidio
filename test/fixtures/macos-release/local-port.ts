import { createConnection } from "node:net";

/** A TCP port on 127.0.0.1, for the scenarios of the packaged app. */
export class LocalPort {
  /** The longest wait for an answer, in ms. */
  private static readonly timeout = 1000;

  constructor(readonly port: number) {}

  /**
   * Tries one time to connect to the port, and closes the connection at once
   * when it opens. Gives "refused" when no program listens on the port,
   * "accepted" when a program listens, and else the error.
   */
  tryToConnect(): Promise<string> {
    return new Promise((resolve) => {
      const socket = createConnection({ host: "127.0.0.1", port: this.port });
      socket.setTimeout(LocalPort.timeout, () => {
        socket.destroy();
        resolve(`no answer in ${LocalPort.timeout} ms`);
      });
      socket.once("connect", () => {
        socket.destroy();
        resolve("accepted");
      });
      socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "ECONNREFUSED" ? "refused" : `the error ${error.code ?? error.message}`));
    });
  }
}
