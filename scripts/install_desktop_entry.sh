#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

ICON_SRC_DIR="${REPO_ROOT}/src-tauri/icons"
ICON_DST_BASE="${HOME}/.local/share/icons/hicolor"
APPS_DIR="${HOME}/.local/share/applications"
EXEC_BIN="${REPO_ROOT}/target/release/inetview-desktop"

if [[ ! -f "${ICON_SRC_DIR}/icon.png" ]]; then
  echo "Error: ${ICON_SRC_DIR}/icon.png not found" >&2
  exit 1
fi

install -d \
  "${ICON_DST_BASE}/32x32/apps" \
  "${ICON_DST_BASE}/64x64/apps" \
  "${ICON_DST_BASE}/128x128/apps" \
  "${ICON_DST_BASE}/256x256/apps" \
  "${ICON_DST_BASE}/512x512/apps" \
  "${APPS_DIR}"

install -m 644 "${ICON_SRC_DIR}/32x32.png" "${ICON_DST_BASE}/32x32/apps/inetview.png"
install -m 644 "${ICON_SRC_DIR}/64x64.png" "${ICON_DST_BASE}/64x64/apps/inetview.png"
install -m 644 "${ICON_SRC_DIR}/128x128.png" "${ICON_DST_BASE}/128x128/apps/inetview.png"
install -m 644 "${ICON_SRC_DIR}/128x128@2x.png" "${ICON_DST_BASE}/256x256/apps/inetview.png"
install -m 644 "${ICON_SRC_DIR}/icon.png" "${ICON_DST_BASE}/512x512/apps/inetview.png"

DESKTOP_FILE="${APPS_DIR}/inetview-desktop.desktop"
cat > "${DESKTOP_FILE}" <<EOF
[Desktop Entry]
Type=Application
Name=inetview
Comment=Interactive Yosys JSON Netlist Viewer
Exec=${EXEC_BIN} %F
Icon=inetview
Terminal=false
Categories=Development;Electronics;Engineering;
MimeType=application/json;
StartupWMClass=inetview-desktop
EOF
chmod 644 "${DESKTOP_FILE}"

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "${ICON_DST_BASE}" || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APPS_DIR}" || true
fi

echo "Installed desktop entry: ${DESKTOP_FILE}"
echo "Installed hicolor icons under: ${ICON_DST_BASE}/*/apps/inetview.png"
