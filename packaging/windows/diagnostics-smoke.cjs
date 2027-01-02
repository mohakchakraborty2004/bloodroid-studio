// Check isolated buffers against real compilers, including a second invocation
// in the same session to verify cleanup of compiler scratch files.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const installed = path.resolve(process.env.STUDIO_SMOKE_APP)
const {startHost} = require(path.join(installed, 'electron/host.cjs'))

async function test(root) {
  for (const [folder, file, compiler, bad, fixed] of [
    ['Orbit Project', 'MainActivity.java', 'javac', 'class MainActivity { int value = 1 }', 'class MainActivity { int value = 1; }'],
    ['Comet Project', 'MainActivity.kt', 'kotlinc', 'class MainActivity { val now = Missing() }', 'class MainActivity { val now = 1 }']
  ]) {
    const project = path.join(root, folder)
    const host = startHost(installed, project)
    try {
      const {key, files} = await host.request('info')
      const source = files.find(name => name.endsWith(file))
      assert.ok(source, file)
      const disk = path.join(project, source)
      const before = fs.readFileSync(disk)
      await assert.rejects(host.request('profileSample', {key,serial:'bad serial'}), /Select a connected device/)
      if (compiler === 'javac') {
        const qr = {key, action:'qr', service:'studio-A123456789', secret:'1234abcdefgh'}
        await assert.rejects(host.request('wireless', qr), /confirmation/)
        await assert.rejects(host.request('wireless', {key,trust:true,action:'pair',endpoint:'invalid'}), /private IPv4/)
        const reply = await host.request('wireless', {...qr,trust:true})
        if (reply.ok) assert.ok(reply.rows.length > 20)
        else assert.equal(reply.reason, 'discovery')
        console.log('Wireless request guards passed. ADB mDNS check', reply.ok ? 'QR ready' : 'discovery unavailable')
      }
      const request = {key, path:source, text:bad, revision:17}
      await assert.rejects(host.request('diagnostics', request), /confirmation/)
      const errors = await host.request('diagnostics', {...request, trust:true})
      assert.equal(errors.compiler, compiler)
      assert.equal(errors.revision, 17)
      assert.equal(errors.diagnostics[0]?.severity, 'error')
      assert.equal(errors.diagnostics[0].line, 1)
      const clean = await host.request('diagnostics', {...request, trust:true, text:fixed, revision:18})
      assert.deepEqual(clean.diagnostics, [])
      assert.equal(clean.revision, 18)
      assert.deepEqual(fs.readFileSync(disk), before)
      console.log('Trusted editor diagnostics and unsaved repair passed', compiler)
    } finally {
      await host.stop()
    }
  }
}
test(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1 })
