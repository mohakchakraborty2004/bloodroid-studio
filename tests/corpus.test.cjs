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
