/**
 * The `postinstall` script of the policy folder component of
 * `Lucidio-<version>.pkg` (rule 9 of the macOS plan, decision I19). An
 * install does not give the owner and the mode of the payload to a policy
 * folder that is already there (fact M17). Thus the installer runs this
 * script as `root` after it installs the component. The script gives the
 * folder the owner `root`, the group `wheel` and the mode `755`. It is the
 * only code of Lucidio that runs as `root`. The script is in POSIX `sh`, not
 * in TypeScript: the owner approved this exception in decision I19.
 *
 * `InstallerPackage` writes the script to the scripts folder of `pkgbuild`,
 * and `PackageChecks` compares the script in the package with this text.
 */
export class PolicyFolderScript {
  /** The name of the script. The installer runs the script with this name after it installs the component (`man pkgbuild`). */
  static readonly fileName = "postinstall";
  /** The mode of the script in the package (rule 9): each account can run it, and only its owner can change it. */
  static readonly mode = 0o755;
  /**
   * The text of the script. It sets the owner first, and then the mode. Thus
   * the earlier owner cannot change the mode after the script. `-h` changes
   * a symbolic link, not the file that it points to. The script copies `$3`
   * to `volume` first: the `sh` of macOS (bash 3.2) does not apply `set -u`
   * to `${3%/}`, but it stops at `volume="$3"` when the installer gives no
   * volume.
   */
  static readonly text = `#!/bin/sh
# The postinstall script of the policy folder component of Lucidio.
# The installer runs it as root after it installs the component. It sets
# the owner root, the group wheel and the mode 755 on the policy folder,
# because the installer does not set them on a folder that is already
# there. It does not change the files in the folder, or an access control
# list. $3 is the volume of the install, for example /.
set -eu
volume="$3"
folder="\${volume%/}/Library/Application Support/Lucidio"
if [ -L "$folder" ] || [ ! -d "$folder" ]; then
  echo "Lucidio: $folder is not a folder. The install did not change it." >&2
  exit 1
fi
/usr/sbin/chown -h root:wheel "$folder"
/bin/chmod -h 755 "$folder"
`;
}
