# Version from the manifest and package reproducibly

`manifest.json` is the Firefox manifest and the only release-version source. Keeping it ready for Firefox lets Mozilla reviewers read the complete source directly in the extension ZIP. Only Chrome packaging generates a manifest. Both packages use an exact allowlist, normalized timestamps and stable archive order for byte-reproducible ZIPs. `package.json` uses a private sentinel version so it cannot drift into a second release-version source.
