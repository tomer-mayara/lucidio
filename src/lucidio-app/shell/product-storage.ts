import { session, type Session } from "electron";
import { WebAddress } from "./web-address.ts";

/**
 * The storage of one AI product: the session of its partition (plan of more
 * AI products, rule 4). The app makes one storage for each product, and each
 * page of the product uses its session. Thus the pages of a product share its
 * sign-in, and the sign-in of one product does not sign in another product.
 *
 * Electron keeps the permission rule on the session. Thus the storage sets
 * the rule one time, for each page of the product: a page gets no
 * permission, except clipboard writing for the origin of the AI product. Its
 * Copy button needs this permission.
 */
export class ProductStorage {
  private static readonly clipboardWrite = "clipboard-sanitized-write";

  /** The session of the partition of the product, with the permission rule. */
  readonly session: Session;

  constructor(
    /**
     * The storage partition of the product. A partition with "persist:" is
     * on disk, in the data folder of the app, and separate from the
     * employee's usual browser. The sign-in stays after a restart.
     */
    partition: string,
    /** The address of the AI product in this run: its start page, or the address of a development setting. Its origin is the origin of the product. */
    readonly product: URL,
  ) {
    this.session = session.fromPartition(partition);
    this.session.setPermissionRequestHandler((_contents, permission, callback, details) =>
      callback(this.allowsPermission(permission, details.requestingUrl)),
    );
    this.session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => this.allowsPermission(permission, requestingOrigin));
  }

  private allowsPermission(permission: string, requestingAddress: string): boolean {
    return permission === ProductStorage.clipboardWrite && WebAddress.parse(requestingAddress)?.origin === this.product.origin;
  }
}
