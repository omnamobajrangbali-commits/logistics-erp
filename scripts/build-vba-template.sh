#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOL_DIR="$ROOT_DIR/tools/vba-template"
GO_VERSION="1.27.5"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) GO_ARCH="amd64" ;;
  aarch64|arm64) GO_ARCH="arm64" ;;
  *) echo "Unsupported CPU architecture for VBA template builder: $ARCH" >&2; exit 1 ;;
esac
case "$ARCH" in
  x86_64|amd64) GO_ARCH="amd64" ;;
  aarch64|arm64) GO_ARCH="arm64" ;;
  *) echo "Unsupported CPU architecture for VBA template builder: $ARCH" >&2; exit 1 ;;
esac
mkdir -p /tmp/raja-go
curl --fail --location --silent --show-error "https://go.dev/dl/go${GO_VERSION}.linux-${GO_ARCH}.tar.gz" | tar -xz -C /tmp/raja-go --strip-components=1
  export PATH="/tmp/raja-go/bin:$PATH"
export PATH="/tmp/raja-go/bin:$PATH"
echo "RAJA VBA TEMPLATE: Go toolchain ready"
export GOTOOLCHAIN=auto
export GOPATH="/tmp/raja-vba-gopath"
export GOMODCACHE="$GOPATH/pkg/mod"
export GOPROXY=direct
export GOSUMDB=off
mkdir -p "$TOOL_DIR" "$GOPATH"
echo "RAJA VBA TEMPLATE: fetching VBA project container"
curl --fail --location --silent --show-error "https://raw.githubusercontent.com/jmcnamara/XlsxWriter/main/examples/vbaProject.bin" --output "$TOOL_DIR/vbaProject.bin"
cd "$TOOL_DIR"
if [ ! -f go.mod ]; then go mod init raja-logistics-vba-template; fi
go get github.com/kay-ws/ovba-writer/vbaproject@main
go run ./build.go ./vbaProject.bin ./vbaProject.bin
VENV="/tmp/raja-vba-python"
if [ ! -x "$VENV/bin/python" ]; then python3 -m venv "$VENV"; fi
"$VENV/bin/python" -m pip install --disable-pip-version-check --quiet XlsxWriter==3.2.9
"$VENV/bin/python" "$TOOL_DIR/build_template.py"
test -s "$ROOT_DIR/public/templates/RAJA_ERP_Lead_Import_Template.xlsm"
echo "RAJA VBA XLSM TEMPLATE READY"

