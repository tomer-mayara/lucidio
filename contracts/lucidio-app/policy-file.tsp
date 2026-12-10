import "@typespec/json-schema";
import "./capture-record.tsp";

using JsonSchema;

/**
 * The policy file of one group. Each file is one JSON object, in UTF-8, that matches `PolicyFile`.
 * docs/spec/policy-file.md describes it for admins. Change it when you change this file.
 * The schema checks each field. The app checks the rules that the schema cannot check, and its tests check each one.
 */
@jsonSchema
namespace Lucidio.App.Policy;

/** A name: 1 to 64 letters, digits, ".", "_" or "-". */
@pattern("^[A-Za-z0-9._-]{1,64}$")
scalar PolicyName extends string;

/** The value of a header: only tabs, spaces and visible ASCII characters (U+0009, and U+0020 to U+007E). It can be empty. */
@pattern("^[\\t\\x20-\\x7E]*$")
scalar HeaderValue extends string;

/** The policy file of one group. */
model PolicyFile {
  ...Record<never>;

  /** The version of the file format. The app refuses a file with another version. */
  formatVersion: 1;

  /** The name of this policy. Each policy result on a line has it. Change it when you change the file. */
  id: PolicyName;

  /** What the records contain, and how much space they can use on the laptop. */
  records?: RecordSettings;

  /** Where the app sends the records. */
  otel: OtelSettings;

  /** The rules of the group. Can be empty. At most one model rule for each AI product. Each rule `id` is unique in the file. */
  rules: ModelRule[];
}

/** What the records contain, and how much space they can use on the laptop. */
model RecordSettings {
  ...Record<never>;

  /** False removes the text of the records. The default is true. */
  text?: boolean;

  /** The size limit of the send buffer, in MiB. The default is 100. */
  @minValue(1)
  @maxValue(1024)
  localLimitMiB?: int32;
}

/** Where the app sends the records. */
model OtelSettings {
  ...Record<never>;

  /** The full address of the OTLP/HTTP logs endpoint. The app adds no path. It must be https. Only an address on the laptop itself (localhost, 127.0.0.1 or [::1]) can be http. The app refuses an address with a user name or a password. */
  @format("uri")
  @pattern("^https?://")
  logsEndpoint: string;

  /** The headers of each request, for example the key. The app refuses the names that it sets itself: Content-Type, Content-Encoding, Content-Length, Host and User-Agent, in each case of the letters. It also refuses two names that differ only in case, and a name that is not a valid HTTP header name. Each value can have only tabs, spaces and visible ASCII characters. */
  headers?: Record<HeaderValue>;
}

/** The models that the group can use in one AI product. */
model ModelRule {
  ...Record<never>;

  /** The name of the rule. The policy result of a line names the rule that gave the decision. */
  id: PolicyName;

  /** The ID of the AI product, as the lines name it, for example "chatgpt-webapp". The versions of the app up to 0.2.0 used "chatgpt". */
  product: Lucidio.App.Capture.Product;

  /** The models that the group can use, by the ID that the request sends, for example "gpt-6-2". The comparison is exact, with the same case. */
  @minItems(1)
  models: Lucidio.App.Capture.Text[];
}
