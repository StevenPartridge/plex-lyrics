#!/usr/bin/env bash
set -euo pipefail

target="${1:-all}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(node -p 'require(process.argv[1]).version' "${root}/manifest.json")"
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
  node "${root}/scripts/stage-runtime.mjs" "${browser}" "${out_dir}"
  cp "${root}/docs/installed.md" "${out_dir}/README.md"
  cp "${root}/LICENSE" "${out_dir}/"
  cp "${root}/icons/icon-16.png" "${out_dir}/icons/"
  cp "${root}/icons/icon-48.png" "${out_dir}/icons/"
  cp "${root}/icons/icon-128.png" "${out_dir}/icons/"

  # zip -X still records each file's Unix mode, even when omitting extra fields.
  find "${out_dir}" -type f -exec chmod 0644 {} +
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
