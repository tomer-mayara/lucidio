import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ChatGptFixtures } from "../chatgpt/chatgpt-fixtures.ts";
import { Poll } from "../poll.ts";
import { ChatBackend } from "./chat-backend.ts";
import { FileStorage } from "./file-storage.ts";

/** How the page uploads a file: with a reservation, or with a create request. */
export type UploadFlow = "reservation" | "create";

/** A file that the backend gave a file ID to, with the name and the media type that the page sent. */
interface NamedFile {
  readonly fileId: string;
  readonly name: string;
  readonly mimeType: string;
}

/** Answers an upload request, with the fields of its JSON body. */
type Answer = (body: Readonly<Record<string, unknown>>) => Promise<void> | void;

/**
 * The upload backend of the test AI product. It acts as ChatGPT in its two
 * upload flows, in the form of the section "An attached file" of
 * test/fixtures/chatgpt/README.md. Each file ID has the form `file_` and 32
 * hexadecimal digits, and is new for each file.
 *
 * - The reservation flow: `POST /backend-api/files/upload_reservations`
 *   gives a file ID and the upload address of the file on the storage host
 *   (see `FileStorage`). The page sends the PUT of the file there. Then
 *   `POST /backend-api/files/upload_reservations/<file ID>/claim_and_finish`
 *   names the file, with its size and its media type.
 * - The create flow: `POST /backend-api/files` names the file, and gets a
 *   file ID and an upload address. After the PUT,
 *   `POST /backend-api/files/process_upload_stream` names the file ID.
 * - The claim and the process request get a `text/event-stream` response,
 *   with the processing events of the file: one JSON object for each line,
 *   in the form of files-claim-and-finish.response.jsonl. The last event
 *   gives the ID of the file in the library. The sample kept no response of
 *   the process request, so it gets the same events. The backend keeps the
 *   connection open, and the page aborts the response, as on chatgpt.com.
 *
 * The page selects the flow when it loads: see `flow`. The backend keeps the
 * file ID that it gave to each name. The storage host keeps the bytes of each
 * PUT.
 */
export class UploadBackend {
  static readonly reservationsPath = "/backend-api/files/upload_reservations";
  static readonly createPath = "/backend-api/files";
  static readonly processPath = "/backend-api/files/process_upload_stream";
  /** The path of a claim. Its group is the file ID of the reservation. */
  private static readonly claimPath = /^\/backend-api\/files\/upload_reservations\/([^/]+)\/claim_and_finish$/u;

  /** The flow that the page uses. The site gives it to the page with the start page, so a change applies from the next load. */
  flow: UploadFlow = "reservation";
  /** The file IDs of the reservations that have no claim yet. */
  private readonly reserved = new Set<string>();
  /** The files of the create requests that have no process request yet, by file ID. */
  private readonly created = new Map<string, NamedFile>();
  /** The files of the whole uploads, in their order: each has its claim or its process request. */
  private readonly wholeUploads: NamedFile[] = [];

  private constructor(private readonly storage: FileStorage) {}

  /** Starts the backend and its storage host. */
  static async start(): Promise<UploadBackend> {
    return new UploadBackend(await FileStorage.start());
  }

  /** Handles a request to an upload path. Returns false for another request. */
  handle(request: IncomingMessage, response: ServerResponse, path: string): boolean {
    const answer = this.answerOf(request.method, path, response);
    if (answer === undefined) return false;
    ChatBackend.readBody(request)
      .then(answer)
      .catch(() => response.destroy());
    return true;
  }

  /** Resolves with the file ID that the backend gave to the file with this name, when it has the whole upload of the file. */
  uploaded(name: string): Promise<string> {
    return Poll.until(`whole upload of ${name}`, () => this.wholeUploads.find((file) => file.name === name)?.fileId);
  }

  /** The upload address of the file with this ID, on the storage host, with its signed query. */
  uploadUrl(fileId: string): URL {
    return this.storage.uploadUrl(fileId);
  }

  /** The bytes that the storage host received for the file with this ID, or undefined when it received none. */
  receivedFile(fileId: string): Buffer | undefined {
    return this.storage.receivedFile(fileId);
  }

  /** Stops the storage host. */
  close(): Promise<void> {
    return this.storage.close();
  }

  /** How the backend answers a request with this method and path, or undefined for another request. */
  private answerOf(method: string | undefined, path: string, response: ServerResponse): Answer | undefined {
    if (method !== "POST") return undefined;
    switch (path) {
      case UploadBackend.reservationsPath:
        return () => this.reserve(response);
      case UploadBackend.createPath:
        return (body) => this.create(body, response);
      case UploadBackend.processPath:
        return (body) => this.process(body, response);
    }
    const fileId = UploadBackend.claimPath.exec(path)?.[1];
    return fileId === undefined ? undefined : (body) => this.claim(fileId, body, response);
  }

  /** Gives a new file ID and its upload address, in the form of files-upload-reservations.response.json. */
  private reserve(response: ServerResponse): void {
    const fileId = UploadBackend.newFileId();
    this.reserved.add(fileId);
    const upload = { reservation_id: fileId, upload_url: this.storage.uploadUrl(fileId).href };
    UploadBackend.sendJson(response, ChatGptFixtures.changed("files-upload-reservations.response.json", upload));
  }

  /** The claim names the file of a reservation. Then the backend has the whole upload. */
  private async claim(fileId: string, body: Readonly<Record<string, unknown>>, response: ServerResponse): Promise<void> {
    const file = this.reserved.has(fileId) ? UploadBackend.fileOf(fileId, body) : undefined;
    if (file === undefined) {
      UploadBackend.refuse(response);
      return;
    }
    this.reserved.delete(fileId);
    await this.finish(file, response);
  }

  /** The create request names the file. The backend gives it a new file ID and its upload address, in the form of files-create.response.json. */
  private create(body: Readonly<Record<string, unknown>>, response: ServerResponse): void {
    const file = UploadBackend.fileOf(UploadBackend.newFileId(), body);
    if (file === undefined) {
      UploadBackend.refuse(response);
      return;
    }
    this.created.set(file.fileId, file);
    const upload = { upload_url: this.storage.uploadUrl(file.fileId).href, file_id: file.fileId };
    UploadBackend.sendJson(response, ChatGptFixtures.changed("files-create.response.json", upload));
  }

  /** The process request names the file ID of a create request. Then the backend has the whole upload. */
  private async process(body: Readonly<Record<string, unknown>>, response: ServerResponse): Promise<void> {
    const file = typeof body.file_id === "string" ? this.created.get(body.file_id) : undefined;
    if (file === undefined) {
      UploadBackend.refuse(response);
      return;
    }
    this.created.delete(file.fileId);
    await this.finish(file, response);
  }

  /** The backend has the whole upload of the file. It sends the processing events, and keeps the connection open. */
  private async finish(file: NamedFile, response: ServerResponse): Promise<void> {
    this.wholeUploads.push(file);
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
    await ChatBackend.send(response, UploadBackend.processingEvents(file));
  }

  /**
   * The processing events of a file, in the form of
   * files-claim-and-finish.response.jsonl: one JSON object for each line.
   * The last event gives a new ID of the file in the library.
   */
  private static processingEvents({ fileId, name, mimeType }: NamedFile): string[] {
    const event = (type: string, message: string, progress: number, extra: object | null) =>
      `${JSON.stringify({ file_id: fileId, event: type, message, progress, extra })}\n`;
    const library = { metadata_object_id: `libfile_${randomUUID()}`, library_file_name: name, mime_type: mimeType };
    return [
      event("file.processing.started", `Start processing file: ${fileId}`, 0, null),
      event("file.processing.file_ready", `File ${fileId} is ready to download`, 100, null),
      event("file.processing.completed", `Succeeded processing file ${fileId}`, 100, library),
    ];
  }

  /** The file that a JSON body names with `file_name` and `mime_type`, or undefined when the body names no file. */
  private static fileOf(fileId: string, { file_name: name, mime_type: mimeType }: Readonly<Record<string, unknown>>): NamedFile | undefined {
    return typeof name === "string" && name !== "" && typeof mimeType === "string" ? { fileId, name, mimeType } : undefined;
  }

  /** A new file ID: `file_` and the 32 hexadecimal digits of a random UUID. */
  private static newFileId(): string {
    return `file_${randomUUID().replaceAll("-", "")}`;
  }

  private static sendJson(response: ServerResponse, body: string): void {
    response.writeHead(200, { "content-type": "application/json" }).end(body);
  }

  /** Refuses a request that names no file, or a file that the backend does not know. */
  private static refuse(response: ServerResponse): void {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("No file that the backend knows");
  }
}
