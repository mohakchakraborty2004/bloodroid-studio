// Exercise the production Electron host with the freshly built Windows workers.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { startHost } = require('../../electron/host.cjs')

async function test(root) {
  const host = startHost(root, null)
  try {
    const started = performance.now()
    const info = await host.request('info')
    console.log('First native info (ms)', Math.round(performance.now() - started))
    assert.equal(info.root, null)
    assert.match(info.key, /^[0-9a-f]{32}$/)
    assert.ok(path.isAbsolute(info.projects))
    assert.equal(path.basename(info.projects), 'BloodroidProjects')
    const batch = await Promise.all(Array.from({length: 8}, () => host.request('info')))
    for (const result of batch) assert.deepEqual(result, info)
    await assert.rejects(host.request('open', {key:'stale', root}), /Project changed/)
    for (const invalid of ['C:relative', 'C:\\', '\\rooted', 'relative']) {
      await assert.rejects(host.request('open', {key:info.key, root:invalid}), /absolute project folder/)
    }
    const tools = await host.request('tools')
    assert.equal(tools.java, true, tools.details)
    assert.match(tools.details, /Experimental Windows/)
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
    if (sdk && fs.existsSync(path.join(sdk, 'platform-tools', 'adb.exe'))) {
      assert.ok(tools.details.includes(path.join(sdk, 'platform-tools', 'adb.exe')))
    }
    console.log(tools.details)
    assert.deepEqual(await host.request('progress'), {active:false})
    await assert.rejects(host.request('install', {component:'java'}), /unavailable on Windows/)
  } finally {
    await host.stop()
  }
  console.log('Native Windows session and SDK discovery passed')
}

test(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1 })
