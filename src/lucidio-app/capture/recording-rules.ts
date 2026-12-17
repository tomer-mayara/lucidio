/**
 * The form of a body that the traffic recorder reads (plan of more AI
 * products, rule 15): `text`, as before rule 15, or `protobuf`, a protobuf
 * message or a frame of the Connect protocol, which the recorder writes as a
 * tree.
 */
export type BodyForm = "text" | "protobuf";

/**
 * A path on the host of the product whose bodies the traffic recorder reads.
 * Each body that the path names has its form. The recorder does not read a
 * body that the path does not name, for example the request body of an
 * upload, which has the bytes of a file.
 */
export interface PathWithBody {
  /**
   * The path, from `/`, with no query. A part of the path between two `/`
   * can be `*`, for example in the place of an ID. A `*` matches one part
   * that is not empty, and not two parts.
   */
  readonly path: string;
  /** The form of the request body. Absent when the recorder does not read the request body. */
  readonly requestBody?: BodyForm;
  /** The form of the response body. Absent when the recorder does not read the response body. */
  readonly responseBody?: BodyForm;
  /**
   * The fields of a protobuf request body that the recorder leaves out, for
   * example a field with the text of a file (ticket ER01). A field path is
   * the field numbers from the message of the body, each from 1 to
   * 536870911, with a `.` between two numbers, for example `2.15.4`. The line
   * has only the count of the bytes of such a value, with each wire type, and
   * no text reading of a value that holds it. Only with a protobuf request
   * body. Two listed paths that a path can match must leave out the same
   * fields.
   */
  readonly requestFieldsLeftOut?: readonly string[];
}

/** What the traffic recorder reads of a web app (development only). */
export interface RecordingRules {
  /**
   * The paths on the host of the product whose bodies the traffic recorder
   * does not read, for example a path whose response has the sign-in token
   * of the page. This list applies also to a path of `pathsWithBody`.
   */
  readonly pathsWithNoBody: readonly string[];
  /**
   * The paths on the host of the product whose bodies the traffic recorder
   * reads, and the form of each body (plan of more AI products, rule 15).
   * With this list, the recorder reads no body of another path. Absent: the
   * recorder reads the bodies of each path, as text, as before rule 15.
   */
  readonly pathsWithBody?: readonly PathWithBody[];
}
