#!/bin/sh
set -eu

# npm scripts run in a non-interactive shell where nvm may not be loaded.
version=$(cat .nvmrc)
bin="${NVM_DIR:-$HOME/.nvm}/versions/node/v$version/bin"
if [ -x "$bin/node" ]; then
  export PATH="$bin:$PATH"
fi
if ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 19) ? 0 : 1)'; then
  echo "RiskLens requires Node >=22.19.0 (current: $(node -v)). Run: nvm install $version && nvm use $version" >&2
  exit 1
fi
exec "$@"
