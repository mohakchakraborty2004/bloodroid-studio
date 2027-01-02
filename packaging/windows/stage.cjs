// Disposable x64 staging from the five freshly built, tested workers.
// Never substitute host binaries, package the compiler, or publish output.
const fs = require('node:fs')
const path = require('node:path')
const {stageApp, projectNotices, bloodNotices} = require('../../electron/package-app.cjs')

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Requires Windows x64')
const [bin, toolchain, dest] = process.argv.slice(2)
const root = path.resolve(__dirname, '../..')
const runtime = path.dirname(require('electron'))
const notices = path.join(dest, 'licenses')
fs.mkdirSync(dest)
fs.cpSync(runtime, dest, {recursive:true, filter: file => path.basename(file) !== 'default_app.asar'})
fs.renameSync(path.join(dest, 'electron.exe'), path.join(dest, 'Bloodroid Studio.exe'))
stageApp(root, path.join(dest, 'resources', 'app'), bin, 'win32')
projectNotices(root, notices)
bloodNotices(toolchain, notices)
