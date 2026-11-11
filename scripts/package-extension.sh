#!/usr/bin/env bash
set -euo pipefail

target="${1:-all}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(node -e "console.log(require('${root}/manifest.json').version)")"
stamp="$(date -u +%Y%m%d%H%M%S)"
build_root="${PLEX_LYRICS_BUILD_ROOT:-${root}/build/marketplace/${stamp}}"
export LC_ALL=C
export TZ=UTC

case "${target}" in
  all|chrome|firefox) ;;
  *)
    echo "Usage: scripts/package-extension.sh [all|chrome|firefox]" >&2
    exit 2
    ;;
esac

build_target() {
  local browser="$1"
  local out_dir="${build_root}/${browser}"
  local zip_path="${build_root}/plex-lyrics-pip-${version}-${browser}.zip"

  mkdir -p "${out_dir}/icons"
  cp "${root}/lyrics-status.js" "${out_dir}/"
  cp "${root}/pip-core.js" "${out_dir}/"
  cp "${root}/plex-adapter.js" "${out_dir}/"
  cp "${root}/pip-dj-content.js" "${out_dir}/"
  cp "${root}/pip-speech.js" "${out_dir}/"
  cp "${root}/pip-dj.js" "${out_dir}/"
  cp "${root}/pip-view.js" "${out_dir}/"
  cp "${root}/pip-controller.js" "${out_dir}/"
  cp "${root}/pip-page.js" "${out_dir}/"
  cp "${root}/README.md" "${out_dir}/"
  cp "${root}/LICENSE" "${out_dir}/"
  cp "${root}/icons/icon-16.png" "${out_dir}/icons/"
  cp "${root}/icons/icon-48.png" "${out_dir}/icons/"
  cp "${root}/icons/icon-128.png" "${out_dir}/icons/"

  node --input-type=module - "${root}" "${out_dir}" <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, target] = process.argv.slice(2);
const { SPEECH_FILES } = await import(pathToFileURL(path.join(root, 'scripts/speech-files.mjs')));
for (const file of SPEECH_FILES) {
  fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(target, file));
}
NODE

  node - "${root}/manifest.json" "${out_dir}/manifest.json" "${browser}" <<'NODE'
const fs = require('node:fs');

const [inputPath, outputPath, browser] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(inputPath, 'utf8'));

if (browser === 'chrome') {
  delete manifest.browser_specific_settings;
  manifest.minimum_chrome_version = manifest.minimum_chrome_version || '116';
} else if (browser === 'firefox') {
  delete manifest.minimum_chrome_version;
  const gecko = manifest.browser_specific_settings?.gecko || {};
  manifest.browser_specific_settings = manifest.browser_specific_settings || {};
  manifest.browser_specific_settings.gecko = {
    ...gecko,
    id: gecko.id || '{bb57550a-75f8-4fed-8d36-568f2c74d4d9}',
    strict_min_version: '151.0',
    data_collection_permissions: {
      required: ['none'],
    },
  };
}

fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
NODE

  find "${out_dir}" -exec touch -t 200001010000 {} +
  (cd "${out_dir}" && find . -type f -print | sort | zip -X -q "${zip_path}" -@)
  echo "${zip_path}"
}

if [[ -e "${build_root}" ]]; then
  echo "Build directory already exists: ${build_root}" >&2
  exit 1
fi
mkdir -p "${build_root}"

if [[ "${target}" == "all" || "${target}" == "chrome" ]]; then
  build_target chrome
fi

if [[ "${target}" == "all" || "${target}" == "firefox" ]]; then
  build_target firefox
fi
