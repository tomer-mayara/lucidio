import { once } from "node:events";
import type { Server } from "node:http";

/** Starts and stops an HTTP server of the test site. Each server listens on 127.0.0.1, by default on a free port. */
export class LocalServer {
  /** Starts the server on the port, or on a free port when the port is 0. Resolves with its address, for example `http://127.0.0.1:53211/`. */
  static async listen(server: Server, port = 0): Promise<URL> {
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      throw new Error("The test site did not get a TCP port.");
    }
    return new URL(`http://127.0.0.1:${address.port}/`);
  }

  /** Stops the server, and closes its connections at once. Resolves when the server is closed. */
  static async close(server: Server): Promise<void> {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}
