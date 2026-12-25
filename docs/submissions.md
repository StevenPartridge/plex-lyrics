# Marketplace submissions

Record one row per actual upload going forward. Earlier submissions have not been reconstructed. Leave local development builds out of the table. Multiple development snapshots can share a manifest version, including the DJ experiment and later queue changes at 2.28.

| Submitted (UTC) | Browser | Version | Source commit | ZIP SHA-256 | Status |
| --- | --- | --- | --- | --- | --- |
| 2026-12-25 | Firefox | 2.29 | `993e624542078059403ae1e07622982c9ce84814` | `805392cd577ab85bb0d02fe96d15c48f28015c86674fdfdffb4dd35a6c643882` | Submitted |

After an authorized submission, enter the date as YYYY-MM-DD, Chrome or Firefox, the version from the uploaded manifest, the full 40-character Git commit that produced it and the 64-character digest from the successful build's `SHA256SUMS`. Set the status to Submitted and update it to Published, Rejected or Withdrawn when the store confirms the outcome. Keep previous rows when submitting again.

For an authorized public release, tag the recorded source commit with an annotated `v<version>` tag once the first store confirms publication. Check any existing tag points to that commit. Never move a tag to a different build.

See the [release checklist](release-checklist.md) for verification and handoff. Only `manifest.json` determines the package version.
