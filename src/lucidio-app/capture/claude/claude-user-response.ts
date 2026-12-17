import type { UserChange } from "../account-order.ts";
import { JsonObject } from "../json-object.ts";
import { JsonResponse } from "../json-response.ts";
import type { LineWriter } from "../line-writer.ts";

/**
 * A response that tells who is signed in to Claude (tickets T16 and T19):
 * the response of the account request or of the sign-out. At the end of the
 * response, the reader reads its JSON body, and sets the user of the next
 * lines. It keeps only the email of the account. The response of the
 * account request also has the name of the account and other data of the
 * person: the reader writes none of them to a line. A body that is not JSON,
 * or that has another form, does not change the user. A redirect and an
 * HTTP error end the request before its body (see `ClaudeReader`), so they
 * do not change the user. A body that the tap could not get gives a
 * not-available gap line, and does not change the user (see
 * `JsonResponse`). A late response of an earlier account request does not
 * change the user after a newer account request changed it, or after a
 * sign-out. A successful sign-out always sets "unknown" (ticket ER06, see
 * `AccountOrder`).
 */
export class ClaudeUserResponse extends JsonResponse {
  private constructor(
    /** Reads the body, and changes the user when the body tells who is signed in. */
    private readonly apply: (body: JsonObject) => void,
    /** The method, the origin and the path of the request. */
    endpoint: string,
    lines: LineWriter,
  ) {
    super(endpoint, lines);
  }

  /**
   * The response of the account request (README of the fixtures of Claude,
   * app-start.response.json and bootstrap-signed-out.response.json).
   * `account.email_address` is the email of the account. `account: null`
   * means that no account is signed in, for example after a sign-out. An
   * account with no email gives the user "unknown": the reader does not know
   * who is signed in.
   */
  static account(endpoint: string, lines: LineWriter, setUser: UserChange): ClaudeUserResponse {
    return new ClaudeUserResponse(
      (body) => {
        const email = ClaudeUserResponse.email(body);
        if (email !== undefined) setUser(email);
      },
      endpoint,
      lines,
    );
  }

  /**
   * The response of the sign-out (logout.response.json): `{"success": true}`
   * ends the sign-in, and calls `signedOut`. Another body changes nothing.
   */
  static signOut(endpoint: string, lines: LineWriter, signedOut: () => void): ClaudeUserResponse {
    return new ClaudeUserResponse(
      (body) => {
        if (body.field("success") === true) signedOut();
      },
      endpoint,
      lines,
    );
  }

  protected read(body: JsonObject): void {
    this.apply(body);
  }

  /** The email in the body of the account response: an empty email when no account is signed in. Undefined when the body does not change the user. */
  private static email(body: JsonObject): string | undefined {
    const account = body.field("account");
    if (account === null) return "";
    const object = JsonObject.from(account);
    return object === undefined ? undefined : (object.text("email_address") ?? "");
  }
}
