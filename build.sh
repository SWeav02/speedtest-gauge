#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
METADATA="${SCRIPT_DIR}/metadata.json"

UUID="$(sed -n 's/.*"uuid"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${METADATA}")"
if [[ -z "${UUID}" ]]; then
    echo "Error: could not determine extension UUID from ${METADATA}" >&2
    exit 1
fi

BUILD_DIR="${SCRIPT_DIR}/build"
STAGE_DIR="${BUILD_DIR}/${UUID}"
ZIP_PATH="${BUILD_DIR}/${UUID}.shell-extension.zip"

rm -rf "${BUILD_DIR}"
mkdir -p "${STAGE_DIR}/icons" "${STAGE_DIR}/schemas"

cp "${SCRIPT_DIR}/metadata.json" "${STAGE_DIR}/"
cp "${SCRIPT_DIR}/extension.js" "${STAGE_DIR}/"
cp "${SCRIPT_DIR}/prefs.js" "${STAGE_DIR}/"
cp "${SCRIPT_DIR}/LICENSE" "${STAGE_DIR}/"
cp "${SCRIPT_DIR}"/icons/*.svg "${STAGE_DIR}/icons/"
cp "${SCRIPT_DIR}"/schemas/*.gschema.xml "${STAGE_DIR}/schemas/"

if command -v gnome-extensions >/dev/null 2>&1; then
    SCHEMA_ARGS=()
    for schema in "${STAGE_DIR}"/schemas/*.gschema.xml; do
        SCHEMA_ARGS+=("--schema=${schema}")
    done

    gnome-extensions pack --force \
        --extra-source=icons \
        --extra-source=LICENSE \
        "${SCHEMA_ARGS[@]}" \
        -o "${BUILD_DIR}" \
        "${STAGE_DIR}"
elif command -v zip >/dev/null 2>&1; then
    (cd "${STAGE_DIR}" && zip -rq "${ZIP_PATH}" .)
else
    echo "Error: neither 'gnome-extensions' nor 'zip' is installed" >&2
    exit 1
fi

echo "Built extension directory: ${STAGE_DIR}"
echo "Built extension archive:   ${ZIP_PATH}"
