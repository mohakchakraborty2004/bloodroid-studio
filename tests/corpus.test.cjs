// Only validate committed data here. Source downloads and APK builds are opt-in.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {createHash} = require('node:crypto')

const read = file => readFileSync(join(__dirname, 'corpus', file))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

test('200 distinct pinned Android projects with ordered results and launch evidence', () => {
  const apps = JSON.parse(read('apps.json'))
  const {run, results} = JSON.parse(read('results.json'))
  assert.equal(run.corpus, sha(read('apps.json')))
  assert.equal(apps.length, 200)
  for (const field of ['id', 'repo', 'sha256']) {
    assert.equal(new Set(apps.map(a => a[field].toLowerCase())).size, apps.length, field)
  }
  assert.deepEqual(results.map(r => r.id), apps.map(a => a.id))
  for (const row of results) {
    assert.match(row.id, /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/)
    if (row.imported === 'native') assert.ok(row.module)
    else assert.ok(row.importReason)
    if (row.build === 'signed') assert.match(row.apkSha256, /^[a-f0-9]{64}$/)
    else {
      assert.ok(row.reason)
      assert.equal(row.runtime, 'untested')
    }
    if (row.runtime === 'launched') {
      assert.equal(row.resumed, true)
      assert.equal(row.crash, false)
      assert.equal(row.screenshotSha256, sha(read('evidence/' + row.id + '.png')))
    }
  }
})

test('follow-ups refer to baseline inputs and preserve original outcomes', () => {
  const {run, results} = JSON.parse(read('results.json'))
  const byId = new Map(results.map(row => [row.id, row]))
  const alarm = JSON.parse(read('alarm.json'))
  assert.equal(byId.get(alarm.id).runtime, 'timeout')
  assert.equal(byId.get(alarm.id).apkSha256, alarm.apkSha256)
  assert.equal(alarm.runtime, 'handoff')
  assert.equal(alarm.screenshotSha256, sha(read('evidence/' + alarm.id + '.png')))
  const retries = JSON.parse(read('retries.json'))
  assert.deepEqual(retries.run, {...run, transport: 'restricted'})
  assert.equal(new Set(retries.results.map(row => row.id)).size, retries.results.length)
  for (const row of retries.results) {
    assert.equal(byId.get(row.id).build, 'offline')
    assert.match(row.requestsSha256, /^[a-f0-9]{64}$/)
    if (row.outcome === 'restricted') assert.ok(row.deniedOrigins.length)
    if (row.outcome !== 'signed') assert.ok(row.reason)
  }
})
