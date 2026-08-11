# Version from the manifest and package reproducibly

`manifest.json` is the only release-version source. The packaging script projects it into Firefox and Chrome manifests, stages an exact allowlist of runtime files, normalizes timestamps and archive order, and produces byte-reproducible ZIPs; `package.json` intentionally uses a private sentinel version so it cannot drift into a second release-version source.
