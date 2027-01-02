// Exercise the production Electron host with the freshly built Windows workers.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { startHost } = require('../../electron/host.cjs')

function rejectUntrustedShell(root) {
  const session = fs.mkdtempSync(path.join(root, 'terminal-'))
  const key = 'a'.repeat(32)
  const env = {...process.env, BS_SESSION:session}
  fs.writeFileSync(path.join(session, 'project.json'), JSON.stringify({key, root:fs.realpathSync(root)}))
  for (const payload of [{key}, {key,trust:false}, {key,trust:'true'},
    {key:'b'.repeat(32),trust:true}, {key,trust:true,command:'echo forbidden'}]) {
    const result = require('node:child_process').spawnSync(path.join(root, 'build', 'terminal.exe'), [], {
      env, input:JSON.stringify(payload) + '\n', timeout:3000, encoding:'utf8'
    })
    assert.ifError(result.error)
    assert.equal(result.status, payload.key === key ? 4 : 6)
    assert.equal(result.stdout, '')
  }
  console.log('ConPTY rejected missing consent, stale project and injected command')
}

async function test(root) {
  rejectUntrustedShell(root)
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
    assert.equal(tools.adb, true, tools.details)
    const devices = await host.request('devices')
    assert.equal(devices.adbPath, path.join(sdk, 'platform-tools', 'adb.exe'))
    assert.equal(devices.adbError, undefined)
    assert.ok(Array.isArray(devices.devices) && Array.isArray(devices.avds))
    console.log('Installed ADB inventory passed', devices.devices.length)
    console.log(tools.details)
    assert.deepEqual(await host.request('progress'), {active:false})
    for (const [jdk, sdk, why] of [['C:fake',root,/local JDK/], [root,root,/javac/], [process.env.JAVA_HOME,root,/platform 35/]]) {
      await assert.rejects(host.request('install', {component:'java',jdk,sdk}), why)
    }
    for (const folder of [root, 'C:relative', path.join(sdk,'platform-tools')+';bad']) {
      await assert.rejects(host.request('install', {component:'adb',folder}), /Platform Tools/)
    }
    assert.equal((await host.request('tools')).java, true)
  } finally {
    await host.stop()
  }
  console.log('Native Windows session and SDK discovery passed')
}

test(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1 })
