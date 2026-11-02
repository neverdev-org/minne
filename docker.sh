#!/bin/bash
# Build and push the Minne image locally (CI does the same on a GitHub release).
# Usage: ./docker.sh [build] [push] [amd64|arm64]
# The arch argument wins; otherwise $ARCH (amd64|arm64); otherwise the machine's own.
set -o errexit -o nounset -o pipefail

usage() {
  echo "Usage: $0 [build] [push] [arch]"
  echo "  Actions: any combination of build, push (in order)"
  echo "  [arch]: optional, amd64 or arm64 (default: \$ARCH, else machine arch)"
  exit 1
}
[ $# -lt 1 ] && usage

get_machine_arch() {
  case "$(uname -m)" in
    x86_64) echo amd64 ;;
    arm64 | aarch64) echo arm64 ;;
    *) echo "❌ Unsupported machine architecture: $(uname -m)" >&2; exit 1 ;;
  esac
}

last_arg="${!#}"
if [[ "$last_arg" =~ ^(amd64|arm64)$ ]]; then
  arch="$last_arg"; set -- "${@:1:$(($# - 1))}"
elif [[ "${ARCH:-}" =~ ^(amd64|arm64)$ ]]; then
  arch="$ARCH"
else
  arch="$(get_machine_arch)"
fi

imageName="minne"
version=$(awk -F'"' '/"version": ".+"/{ print $4; exit; }' package.json)

for action in "$@"; do
  case "$action" in
    build)
      echo "🛠️ Building linux/$arch, version $version"
      docker build -t "$imageName:$version" --build-arg "APP_VERSION=$version" --platform "linux/$arch" .
      ;;
    push)
      [ -z "${REGISTRY_HOST:-}" ] && { echo "❌ \$REGISTRY_HOST is not set"; exit 1; }
      echo "📦 Tagging and pushing to $REGISTRY_HOST/$imageName:$version"
      docker tag "$imageName:$version" "$REGISTRY_HOST/$imageName:$version"
      docker push "$REGISTRY_HOST/$imageName:$version"
      ;;
    *) echo "❌ Unknown action: $action"; usage ;;
  esac
done
