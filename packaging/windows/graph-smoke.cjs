// Exercise the shared graph fixture's app + JVM edge. Android library
// manifests need the merger, which is not in the Windows worker set yet.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const installed = path.resolve(process.env.STUDIO_SMOKE_APP)
const {startHost} = require(path.join(installed, 'electron/host.cjs'))
const {files} = require('../../tests/graph-fixture.cjs')

async function test(root, sdkTools) {
  const project = path.join(root, 'Module Project')
  const lib = 'util/src/main/java/com/example/util/Words.kt'
  for (const [name, source] of Object.entries(files)) {
    if (/^(feature|core)\//.test(name)) continue
    const file = path.join(project, name)
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, source
      .replace("':feature', ':core', ", '')
      .replace("project(':feature')", "project(':util')")
      .replace('import com.example.feature.Greeter', '')
      .replace(/title = .*/, 'title = Words.shout("Native")'))
  }
  const host = startHost(installed, project)
  try {
    const {key} = await host.request('info')
    const model = await host.request('model', {key})
    console.log('Windows project model', model)
    assert.equal(model.state, 'native')
    const build = async label => {
      const start = performance.now()
      const result = await host.request('execute', {key, trust:true, action:'build'})
      assert.ok(result.ok, result.log)
      assert.equal(result.package, 'com.example.multi')
      assert.doesNotMatch(result.log, /Gradle/)
      const apk = fs.readFileSync(result.apk)
      assert.equal(result.sha256, createHash('sha256').update(apk).digest('hex'))
      console.log(label, {ms:Math.round(performance.now()-start), bytes:apk.length}, result.log)
      return result
    }
    const first = await build('Native Kotlin module graph')
    assert.match(first.log, /Module graph of 2 modules/)
    const cached = await build('Unchanged graph')
    assert.equal(first.sha256, cached.sha256)
    assert.match(cached.log, /APK cache hit/)
    fs.writeFileSync(path.join(project, lib), files[lib].replace('"!"', '"changed-library"'))
    const changed = await build('Edited library')
    assert.notEqual(first.sha256, changed.sha256)
    const apk = changed.apk
    execFileSync(path.join(sdkTools,'zipalign.exe'), ['-c','4',apk])
    execFileSync(path.join(process.env.JAVA_HOME,'bin/java.exe'), ['-jar',path.join(sdkTools,'lib/apksigner.jar'),'verify',apk])
    const cwd = fs.mkdtempSync(path.join(root,'dex-'))
    const dex = ['classes.dex','classes2.dex','classes3.dex']
    execFileSync(path.join(process.env.JAVA_HOME,'bin/jar.exe'), ['xf', apk, ...dex, 'assets/note.txt'], {cwd})
    const bytes = Buffer.concat(dex.map(name => fs.readFileSync(path.join(cwd,name))))
    for (const item of ['Lcom/example/multi/MainActivity;', 'Lcom/example/util/Words;', 'changed-library', 'Lkotlin/Unit;']) {
      assert.ok(bytes.includes(item), item)
    }
    assert.equal(fs.readFileSync(path.join(cwd, 'assets/note.txt'), 'utf8').trim(), 'app')
    console.log('Verified module graph signature, alignment, assets, merged DEX and edited library')
  } finally {
    await host.stop()
  }
}
test(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1 })
