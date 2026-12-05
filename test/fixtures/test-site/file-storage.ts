import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { LocalServer } from "./local-server.ts";

/**
 * The storage host of the test AI product, as
 * sdmntprcentralus.oaiusercontent.com is for ChatGPT. It listens on another
 * port than the site, so it is on another origin than the page.
 *
 * - The upload address of a file is `/files/<the 32 hexadecimal digits of
 *   the file ID, as a UUID>/raw`, with a fake signed query.
 * - The page sends the PUT of the file to its upload address, with the
 *   signed query. The storage answers with HTTP 201. As Azure storage does,
 *   it refuses a PUT with another signature.
 * - Before the PUT, the browser sends a CORS `OPTIONS` request to the same
 *   address. The storage allows the PUT.
 *
 * The storage keeps the bytes that it received for each file.
 */
export class FileStorage {
  /** The signature in the signed query of each upload address. It is fake. */
  private static readonly signature = "FAKE-SIGNATURE";
  /** The path of an upload address. Its group is the UUID form of the file ID. */
  private static readonly uploadPath = /^\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/raw$/u;
  /** A file ID: `file_` and 32 hexadecimal digits. Its groups are the groups of a UUID. */
  private static readonly fileIdForm = /^file_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/u;
  /** The page is on another origin. Without this header, the browser does not give the response to the page. */
  private static readonly allowPage = { "access-control-allow-origin": "*" };

  /** The bytes that the storage received for each file, by the UUID form of its file ID. */
  private readonly received = new Map<string, Buffer>();

  private constructor(
    private readonly server: Server,
    /** The address of the storage host, for example `http://127.0.0.1:53212/`. */
    private readonly address: URL,
  ) {}

  static async start(): Promise<FileStorage> {
    const server = createServer();
    const storage = new FileStorage(server, await LocalServer.listen(server));
    // No request can come before this, because no page has the address of the storage yet.
    server.on("request", (request: IncomingMessage, response: ServerResponse) => storage.respond(request, response));
    return storage;
  }

  /** The upload address of the file with this ID, with the signed query. */
  uploadUrl(fileId: string): URL {
    const url = new URL(`/files/${FileStorage.uuidOf(fileId)}/raw`, this.address);
    url.search = new URLSearchParams({ se: "fake", sp: "cw", sig: FileStorage.signature }).toString();
    return url;
  }

  /** The bytes that the storage received for the file with this ID, or undefined when it received none. */
  receivedFile(fileId: string): Buffer | undefined {
    return this.received.get(FileStorage.uuidOf(fileId));
  }

  close(): Promise<void> {
    return LocalServer.close(this.server);
  }

  /** The 32 hexadecimal digits of the file ID, in the form of a UUID. */
  private static uuidOf(fileId: string): string {
    const groups = FileStorage.fileIdForm.exec(fileId)?.slice(1);
    if (groups === undefined) throw new Error(`${fileId} is not a file ID.`);
    return groups.join("-");
  }

  private respond(request: IncomingMessage, response: ServerResponse): void {
    // The host is not the host of the storage.
    const url = new URL(request.url ?? "/", "http://storage.invalid");
    const uuid = FileStorage.uploadPath.exec(url.pathname)?.[1];
    if (uuid === undefined) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    switch (request.method) {
      case "OPTIONS":
        response
          .writeHead(200, { ...FileStorage.allowPage, "access-control-allow-methods": "PUT", "access-control-allow-headers": "content-type, x-ms-blob-type" })
          .end();
        return;
      case "PUT":
        this.receive(uuid, url.searchParams.get("sig"), request, response).catch(() => response.destroy());
        return;
      default:
        response.writeHead(405, { ...FileStorage.allowPage, allow: "OPTIONS, PUT" }).end();
    }
  }

  /** Keeps the bytes of a PUT with the signature of the upload address. When a file has more than one PUT, the storage keeps the bytes of each. */
  private async receive(uuid: string, signature: string | null, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    if (signature !== FileStorage.signature) {
      response.writeHead(403, FileStorage.allowPage).end();
      return;
    }
    this.received.set(uuid, Buffer.concat([this.received.get(uuid) ?? Buffer.alloc(0), ...chunks]));
    response.writeHead(201, FileStorage.allowPage).end();
  }
}
