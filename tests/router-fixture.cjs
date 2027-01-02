// Test-only router in a temporary directory. Windows has no shebang support:
// run each operation as a script using the same Node runtime as the tests.
const fs = require('node:fs')
const path = require('node:path')

function routerFixture(root, script, operations) {
  const file = path.join(root, 'build', process.platform === 'win32' ? 'router.exe' : 'router')
  if (process.platform !== 'win32') {
    fs.writeFileSync(file, script, { mode: 0o755 })
  } else {
    const node = process.versions.electron ? process.env.TEST_NODE_EXE : process.execPath
    try { fs.linkSync(node, file) } catch { fs.copyFileSync(node, file) }
    for (const op of operations) {
      fs.writeFileSync(path.join(root, op), "process.argv.splice(2, 0, " + JSON.stringify(op) + ")\n" +
        script.slice(script.indexOf('\n') + 1))
    }
  }
  return file
}

module.exports = { routerFixture }
