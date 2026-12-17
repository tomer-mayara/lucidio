import type { ResponseHead } from "../exchange.ts";
import { RequestGap } from "../gap-line.ts";
import type { JsonObject } from "../json-object.ts";
import { JsonResponse } from "../json-response.ts";
import type { LineWriter } from "../line-writer.ts";

/**
 * The JSON response of the upload of a file to Claude (ticket T22): the
 * response of `POST /api/<organization ID>/upload`, in the form of
 * upload.response.json of the fixtures of Claude. The reader reads only
 * this response, never the request body with the file.
 *
 * At the end of the response, the reader reads four fields, and writes one
 * file-upload line: `file_name` is the name, `size_bytes` is the size,
 * `file_uuid` is the file ID, and `media_type` is the media type. The line
 * has the time of the upload request: the time when the file went to
 * Claude. It takes its seq when the reader writes it, at the end of the
 * response (rule 6 of the browser capture plan). It names the user at the
 * upload request, also after a change of the account or a sign-out (ticket
 * ER07). It has no thread ID (rule 7). A file ID or a media type that is absent, empty, or not a text is left
 * out of the line. The reader writes no other field of the response to a
 * line.
 *
 * A response with a status from 200 to 299 that the reader cannot read gives
 * one unreadable-response gap line at the end of the response, with the
 * endpoint, and no file-upload line (rule 13). The body is not a JSON
 * object, or it has no name that is a text with one character or more, or no
 * size that is a whole number from 0. The message is a fixed text that names
 * the field. The gap line has the file ID when the response has one, and
 * names the user at the upload request. A body
 * that the tap could not get gives only a not-available gap line (see
 * `JsonResponse`). A failure, a redirect and a stop of the capture give no
 * line here: the reader writes the error line of a failure (rule 11).
 */
export class ClaudeUploadResponse extends JsonResponse {
  private static readonly noObject = new RequestGap("unreadable-response", "The response body is not a JSON object.");
  private static readonly noName = new RequestGap("unreadable-response", "The response has no file_name.");
  private static readonly noSize = new RequestGap("unreadable-response", "The response has no size_bytes that is a whole number from 0.");

  /** True when the response has a status from 200 to 299. */
  private succeeded = false;

  constructor(
    endpoint: string,
    lines: LineWriter,
    /** The time of the upload request. */
    private readonly sent: string,
  ) {
    super(endpoint, lines);
  }

  response(_time: string, head: ResponseHead): void {
    this.succeeded = head.succeeded;
  }

  protected read(body: JsonObject, time: string): void {
    const name = body.text("file_name");
    const sizeBytes = body.number("size_bytes");
    const fileId = body.text("file_uuid");
    if (name === undefined) {
      this.unreadable(ClaudeUploadResponse.noName, time, fileId);
      return;
    }
    if (sizeBytes === undefined || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
      this.unreadable(ClaudeUploadResponse.noSize, time, fileId);
      return;
    }
    const mediaType = body.text("media_type");
    this.lines.write({
      ...this.lines.stamp(this.sent, this.actor),
      type: "file-upload",
      ...(fileId === undefined ? {} : { fileId }),
      name,
      sizeBytes,
      ...(mediaType === undefined ? {} : { mediaType }),
    });
  }

  protected notAnObject(time: string): void {
    this.unreadable(ClaudeUploadResponse.noObject, time, undefined);
  }

  /** Writes the gap line of a response with a status from 200 to 299 that the reader cannot read, at `time`. */
  private unreadable(gap: RequestGap, time: string, fileId: string | undefined): void {
    if (this.succeeded) this.lines.write(gap.line(this.lines.stamp(time, this.actor), this.endpoint, { fileId }));
  }
}
