import { JsonObject } from "../json-object.ts";
import type { LostCause, ReadBodies, RequestSent } from "../network-event.ts";
import type { ErrorLinks } from "../request-failure.ts";
import { type Exchange, LinkedRequest, type ResponseHead } from "../exchange.ts";
import { RequestGap, StopGap } from "../gap-line.ts";
import type { Actor, LineWriter } from "../line-writer.ts";

/** The name, the size and the media type of a file, from the JSON body of an upload request. */
class UploadedFile {
  private static readonly noName = new RequestGap("unreadable-request", "The body has no file_name.");
  private static readonly noSize = new RequestGap("unreadable-request", "The body has no file_size that is a whole number from 0.");

  private constructor(
    readonly name: string,
    readonly sizeBytes: number,
    readonly mediaType: string | undefined,
  ) {}

  /**
   * The file in a JSON body with `file_name`, `file_size` and `mime_type`,
   * as the claim and the create request have. Gives the gap line when the
   * name is not a text of one character or more, or when the size is not a
   * whole number of 0 or more. The media type is the `mime_type` when it is
   * a text of one character or more. Else it is the
   * `client_resolved_mime_type` when that is such a text, because a browser
   * can give no type for a file. Else the file has no media type.
   */
  static read(body: string | undefined): UploadedFile | RequestGap {
    const fields = body === undefined ? undefined : JsonObject.parse(body);
    const name = fields?.text("file_name");
    const size = fields?.number("file_size");
    if (name === undefined) return UploadedFile.noName;
    if (size === undefined || !Number.isSafeInteger(size) || size < 0) return UploadedFile.noSize;
    return new UploadedFile(name, size, fields?.text("mime_type") ?? fields?.text("client_resolved_mime_type"));
  }
}

/** One file that the page uploads, from the response that gives its upload address. */
class Upload {
  private static readonly notClaimed = new StopGap("The app stopped reading before the claim of the upload, so it does not know the file name.");

  /** The time of the first PUT to the upload address. */
  private sent: string | undefined;
  /** The user at the first PUT. The file-upload line and the gap line of the upload name it (ticket ER07). */
  private actor: Actor | undefined;
  /** True when the upload wrote its file-upload line. */
  private written = false;
  /** True when the claim of a reservation came, also when the reader could not read or get its body. */
  private claimed = false;

  constructor(
    readonly fileId: string,
    /** The origin and the path of the upload address, with no query. */
    readonly address: string,
    /** The file. A reservation gets it from its claim. */
    private file: UploadedFile | undefined,
  ) {}

  /** The page sent a PUT to the upload address at `time`, as `actor`. A large file can use more than one PUT: only the first counts. */
  put(time: string, actor: Actor): void {
    this.sent ??= time;
    this.actor ??= actor;
  }

  /**
   * The claim of a reservation came. It gives the file, or no file when the
   * reader cannot read or get its body: then the claim has its own gap line.
   * An upload that has its file keeps it.
   */
  claim(file: UploadedFile | undefined): void {
    this.claimed = true;
    this.file ??= file;
  }

  /**
   * The capture stopped. A reservation with a PUT and no claim gives a
   * capture-stopped gap line with its file ID, because the reader does not
   * know the file. The line has the time and the user of the first PUT, and
   * takes its seq now. Only a reservation has no file before its claim.
   */
  captureStopped(lines: LineWriter): void {
    if (this.sent === undefined || this.claimed || this.file !== undefined) return;
    lines.write(Upload.notClaimed.line(lines.stamp(this.sent, this.actor), this.fileId));
  }

  /**
   * Writes the file-upload line once, when the upload has the time of its
   * first PUT and the file. The line has the time and the user of the first
   * PUT, and takes its seq now.
   */
  write(lines: LineWriter): void {
    if (this.written || this.sent === undefined || this.file === undefined) return;
    this.written = true;
    const { name, sizeBytes, mediaType } = this.file;
    lines.write({ ...lines.stamp(this.sent, this.actor), type: "file-upload", fileId: this.fileId, name, sizeBytes, ...(mediaType === undefined ? {} : { mediaType }) });
  }
}

/**
 * The JSON response of an upload request. It gives the file ID and the
 * upload address. The page sends the PUT when it has the address, and the
 * PUT can come before the end of the response. Thus the exchange reads the
 * body so far at each piece of data, and at the end.
 *
 * A response with a status from 200 to 299 can end with no text file ID, or
 * with no `upload_url` that is an http or https address. Then the exchange
 * writes an unreadable-response gap line at the end of the response, with
 * the file ID if the body has it (plan, rule 13). A response body that the
 * tap could not get gives only a not-available gap line, with no file ID
 * (plan, rule 14). The reader makes the exchange at the request event, and
 * each gap line names the user at that event (ticket ER07).
 */
class UploadResponse implements Exchange {
  private static readonly noAddress = new RequestGap("unreadable-response", "The response has no upload_url that is an address.");
  /** The protocols of an upload address. Another address, for example a data or a file address, is not an upload address. */
  private static readonly protocols: ReadonlySet<string> = new Set(["http:", "https:"]);

  /**
   * The body so far. It can have the signed query of the upload address.
   * Thus the exchange clears it when it has the address, at the end of the
   * response, and when the request fails or the page aborts it.
   */
  private body = "";
  private read = false;
  /** True when the response has a status from 200 to 299. */
  private succeeded = false;
  /** True when the tap could not get the body. */
  private lost = false;
  /** The user at the request event. */
  private readonly actor: Actor;

  constructor(
    /** The field of the file ID. */
    private readonly idField: "reservation_id" | "file_id",
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    private readonly lines: LineWriter,
    /** Takes the file ID and the upload address: the origin and the path of the `upload_url`, with no query. */
    private readonly found: (fileId: string, address: string) => void,
  ) {
    this.actor = lines.actor();
  }

  response(_time: string, head: ResponseHead): void {
    this.succeeded = head.succeeded;
  }

  data(_time: string, text: string): void {
    if (this.read) return;
    this.body += text;
    this.readBody();
  }

  /**
   * The response is complete. When it has a status from 200 to 299 but did
   * not give the file ID and the upload address, the exchange writes its gap
   * line, unless the tap lost the body. Then the exchange clears the body.
   */
  finished(time: string): void {
    if (!this.read) this.readBody();
    if (!this.read && !this.lost && this.succeeded) {
      const fileId = JsonObject.parse(this.body)?.text(this.idField);
      const gap = fileId === undefined ? new RequestGap("unreadable-response", `The response has no ${this.idField}.`) : UploadResponse.noAddress;
      this.lines.write(gap.line(this.lines.stamp(time, this.actor), this.endpoint, { fileId }));
    }
    this.body = "";
  }

  /** Clears the body. The reader writes the error line of a failed request. It has no file ID, because the response did not give it. */
  failed(): void {
    this.body = "";
  }

  redirected(): void {}

  responseLost(time: string, cause: LostCause): void {
    this.lost = true;
    this.lines.write(RequestGap.lostResponse(cause).line(this.lines.stamp(time, this.actor), this.endpoint));
  }

  /**
   * A response that gave the upload address gave its upload to the uploads
   * (see `ChatGptUploads.captureStopped()`). A response that did not give it
   * gives no line.
   */
  captureStopped(): void {}

  /** Gives the file ID and the upload address, when the body so far is a JSON object that has them. */
  private readBody(): void {
    const response = JsonObject.parse(this.body);
    const fileId = response?.text(this.idField);
    const address = UploadResponse.addressOf(response?.string("upload_url"));
    if (fileId === undefined || address === undefined) return;
    this.read = true;
    this.body = "";
    this.found(fileId, address);
  }

  /** The origin and the path of an http or https address, with no query. Undefined for another value, because it is not an upload address. */
  private static addressOf(url: string | undefined): string | undefined {
    const address = url !== undefined && URL.canParse(url) ? new URL(url) : undefined;
    return address !== undefined && UploadResponse.protocols.has(address.protocol) ? `${address.origin}${address.pathname}` : undefined;
  }
}

/** An upload request that the reader reads. A claim names the file ID of its reservation. */
type UploadRequest = { readonly kind: "reservation" | "create" | "put" } | { readonly kind: "claim"; readonly fileId: string };

/**
 * The uploads of files to ChatGPT, in its two upload flows (plan, rule 5).
 * The section "An attached file" of test/fixtures/chatgpt/README.md gives
 * the form of the requests.
 *
 * - The reservation flow: the response of
 *   `POST /backend-api/files/upload_reservations` gives the file ID and the
 *   upload address. Then the page sends the PUT, and
 *   `POST /backend-api/files/upload_reservations/<file ID>/claim_and_finish`
 *   gives the name, the size and the media type.
 * - The create flow: `POST /backend-api/files` gives the name, the size and
 *   the media type, and its response gives the file ID and the upload
 *   address. Then the page sends the PUT.
 *
 * Each upload gives one file-upload line, with the time of the first PUT to
 * its upload address. The line is written when the upload has that time and
 * the file: at the PUT in the create flow, and at the claim in the
 * reservation flow. The line takes its seq then, so an upload that never
 * ends uses no seq. The uploads keep only the origin and the path of an
 * upload address, never its signed query. They never read the file.
 *
 * A failed upload request gives an error line (plan, rule 11). The error
 * line of a PUT or a claim has the file ID. A large file can use more than
 * one PUT, and each of them can fail. Thus the uploads keep each upload
 * address until the capture stops, and read each PUT to it.
 *
 * An upload that the reader cannot read gives a gap line with no thread ID,
 * and no file-upload line (plan, rule 13). A create or claim body with no
 * file name or size gives an unreadable-request gap line at the time of the
 * request. The gap line of a claim has the file ID of its path. The create
 * request has no file ID: only its response gives it. A response with no
 * file ID or upload address gives an unreadable-response gap line (see
 * `UploadResponse`). A body that the tap could not get gives a not-available
 * gap line in the same way (plan, rule 14).
 *
 * At a stop of the capture, a reservation with a PUT and no claim gives a
 * capture-stopped gap line (see `captureStopped()`).
 */
export class ChatGptUploads {
  /** The bodies that the reader reads of each upload request. It never reads the file in the PUT. */
  private static readonly bodies: Readonly<Record<UploadRequest["kind"], ReadBodies>> = {
    reservation: { requestBody: false, responseBody: true },
    claim: { requestBody: true, responseBody: false },
    create: { requestBody: true, responseBody: true },
    put: { requestBody: false, responseBody: false },
  };
  /** The path of a claim. Its group is the file ID of the reservation, with percent-encoding. */
  private static readonly claimPath = /^\/backend-api\/files\/upload_reservations\/([^/]+)\/claim_and_finish$/u;

  private readonly origin: string;
  private readonly reservationsUrl: string;
  private readonly createUrl: string;
  /**
   * The uploads, by their upload address: its origin and its path. The tap
   * gives the address of a PUT with no query, so a PUT can match only these.
   * When two uploads have the same address, it has the first.
   */
  private readonly byAddress = new Map<string, Upload>();
  /**
   * The same uploads, by their file ID. A claim names only the file ID. When
   * two uploads have the same file ID, it has the first. Both maps keep the
   * first, so that the PUT and the claim of a reservation that comes again
   * find the same upload.
   */
  private readonly byFileId = new Map<string, Upload>();

  /** `product` is the address of the AI product. */
  constructor(
    product: URL,
    private readonly lines: LineWriter,
  ) {
    this.origin = product.origin;
    this.reservationsUrl = new URL("/backend-api/files/upload_reservations", product.origin).href;
    this.createUrl = new URL("/backend-api/files", product.origin).href;
  }

  /**
   * The bodies that the reader reads of an upload request, or undefined for
   * another request. A PUT is an upload request only when its address is
   * the upload address of an upload.
   */
  reads(method: string, url: string): ReadBodies | undefined {
    const request = this.requestOf(method, url);
    return request === undefined ? undefined : ChatGptUploads.bodies[request.kind];
  }

  /**
   * Takes the request event of a request. Gives the exchange that reads the
   * response of a reservation, or of a create request whose body has a file.
   * For a PUT or a claim, gives the file ID for its error line.
   */
  start(event: RequestSent): Exchange | undefined {
    const request = this.requestOf(event.method, event.url);
    const endpoint = `${event.method} ${event.url}`;
    switch (request?.kind) {
      case "reservation":
        return new UploadResponse("reservation_id", endpoint, this.lines, (fileId, address) => this.add(new Upload(fileId, address, undefined)));
      case "create": {
        const file = UploadedFile.read(event.body);
        if (file instanceof RequestGap) {
          this.lines.write(file.line(this.lines.stamp(event.time), endpoint));
          return new LinkedRequest({});
        }
        return new UploadResponse("file_id", endpoint, this.lines, (fileId, address) => this.add(new Upload(fileId, address, file)));
      }
      case "claim": {
        const { fileId } = request;
        const file = UploadedFile.read(event.body);
        if (file instanceof RequestGap) this.lines.write(file.line(this.lines.stamp(event.time), endpoint, { fileId }));
        this.claim(fileId, file instanceof RequestGap ? undefined : file);
        return new LinkedRequest({ fileId });
      }
      case "put":
        return new LinkedRequest({ fileId: this.put(event.url, event.time)?.fileId });
      case undefined:
        return undefined;
    }
  }

  /**
   * The tap could not get the body of the upload request `event`. Gives the
   * links of its gap line: the file ID of a claim. A claim whose body is
   * lost counts as the claim of its reservation. Thus a stop gives no second
   * gap line for the file.
   */
  requestLost(event: RequestSent): ErrorLinks {
    const request = this.requestOf(event.method, event.url);
    if (request?.kind !== "claim") return {};
    this.claim(request.fileId, undefined);
    return { fileId: request.fileId };
  }

  /**
   * The capture stopped. Each reservation with a PUT and no claim gives a
   * capture-stopped gap line. Then the uploads forget each upload, and do
   * not read a PUT to its address again.
   */
  captureStopped(): void {
    for (const upload of this.uploads()) upload.captureStopped(this.lines);
    this.byAddress.clear();
    this.byFileId.clear();
  }

  /** Each upload that the uploads keep, one time, also when it is in both maps. */
  private uploads(): Set<Upload> {
    return new Set([...this.byAddress.values(), ...this.byFileId.values()]);
  }

  /**
   * Keeps the upload until the app quits or the capture stops, by its upload
   * address and by its file ID, because each later PUT to its address can
   * fail.
   */
  private add(upload: Upload): void {
    if (!this.byAddress.has(upload.address)) this.byAddress.set(upload.address, upload);
    if (!this.byFileId.has(upload.fileId)) this.byFileId.set(upload.fileId, upload);
  }

  /** The page sent a PUT to the upload address at `time`. Gives the upload of the address. */
  private put(address: string, time: string): Upload | undefined {
    const upload = this.byAddress.get(address);
    upload?.put(time, this.lines.actor());
    upload?.write(this.lines);
    return upload;
  }

  /**
   * The claim of the reservation with this file ID came. It gives the file,
   * or no file when the reader cannot read or get its body. Only the first
   * reservation with the file ID gets the file. The claim also covers each
   * other reservation with the file ID: it gets no file, and gives no
   * capture-stopped gap line at a stop. A claim of a reservation that the
   * uploads do not have gives nothing.
   */
  private claim(fileId: string, file: UploadedFile | undefined): void {
    const first = this.byFileId.get(fileId);
    for (const upload of this.uploads()) {
      if (upload.fileId === fileId && upload !== first) upload.claim(undefined);
    }
    first?.claim(file);
    first?.write(this.lines);
  }

  /** The upload request with this method and address, or undefined for another request. */
  private requestOf(method: string, url: string): UploadRequest | undefined {
    if (method === "PUT") return this.byAddress.has(url) ? { kind: "put" } : undefined;
    if (method !== "POST") return undefined;
    if (url === this.reservationsUrl) return { kind: "reservation" };
    if (url === this.createUrl) return { kind: "create" };
    const fileId = this.claimedFileId(url);
    return fileId === undefined ? undefined : { kind: "claim", fileId };
  }

  /**
   * The file ID in the address of a claim on the origin of the AI product,
   * with its percent-encoding decoded, or undefined for another address.
   * The decoded file ID links the claim to its reservation, and goes on the
   * gap line and the error line of the claim.
   */
  private claimedFileId(url: string): string | undefined {
    if (!url.startsWith(`${this.origin}/`)) return undefined;
    const segment = ChatGptUploads.claimPath.exec(url.slice(this.origin.length))?.[1];
    return segment === undefined ? undefined : ChatGptUploads.decoded(segment);
  }

  /** The path segment with its percent-encoding decoded. A segment that does not decode, for example `%E0%A4%A`, stays as it is. */
  private static decoded(segment: string): string {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }
}
