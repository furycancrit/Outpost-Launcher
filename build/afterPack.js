// AppImages cannot install the setuid sandbox helper, and Chromium aborts before our code
// runs if it finds it misconfigured. So for the AppImage only, swap the program for a tiny
// launcher script that starts the real one with --no-sandbox.
const fs = require('node:fs')
const path = require('node:path')
exports.default = async (ctx) => {
  if (ctx.electronPlatformName !== 'linux') return
  if (!ctx.targets.some((t) => t.name === 'appImage')) return
  const exe = ctx.packager.executableName
  const dir = ctx.appOutDir
  fs.renameSync(path.join(dir, exe), path.join(dir, exe + '.bin'))
  fs.writeFileSync(path.join(dir, exe), `#!/bin/sh\nHERE="$(dirname "$(readlink -f "$0")")"\nexec "$HERE/${exe}.bin" --no-sandbox "$@"\n`, { mode: 0o755 })
}
