import { connect } from "node:net";

/**
 * A port of 127.0.0.1 on the laptop, for the live helper of item 8 (plan of
 * the policy file and the OTEL records, item 8).
 *
 * The helper must know if another program uses the port before Docker
 * publishes the Collector on it. With Colima, `docker start` does not fail
 * when the port is in use: the requests then go to the other program. And
 * macOS lets a program listen on 127.0.0.1 when another program listens on
 * the same port of each address. Thus the helper tries to connect: when a
 * program accepts the connection, the port is in use.
 */
export class LocalPort {
  /** The longest wait for the connection, in ms. On 127.0.0.1, a port with no program refuses at once. */
  private static readonly connectLimitMs = 1000;

  /** True when a program accepts connections on the port of 127.0.0.1, also when it listens on each address. */
  static inUse(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect({ host: "127.0.0.1", port, timeout: LocalPort.connectLimitMs });
      const done = (inUse: boolean): void => {
        socket.destroy();
        resolve(inUse);
      };
      socket.once("connect", () => done(true));
      // No answer in the time limit is not a free port.
      socket.once("timeout", () => done(true));
      socket.once("error", (error: NodeJS.ErrnoException) => done(error.code !== "ECONNREFUSED"));
    });
  }
}
