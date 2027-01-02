// Exercise stream boundaries independently of Electron's one-key-at-a-time IPC.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {setTimeout:delay} = require('node:timers/promises')

async function check(root, resize) {
  const session = fs.mkdtempSync(path.join(root, 'pty-'))
  const key = 'a'.repeat(32)
  const env = {...process.env, BS_SESSION:session}
  const state = path.join(session, 'project.json')
  fs.writeFileSync(state, JSON.stringify({key, root:fs.realpathSync(root)}))
  const child = spawn(path.join(root, 'build', 'terminal.exe'), [], {
    cwd:root, env, windowsHide:true, stdio:['pipe','pipe','ignore']
  })
  const done = new Promise((resolve, reject) => {
    child.once('close', resolve)
    child.once('error', reject)
  })
  const timer = setTimeout(() => child.kill(), 15000)
  let output = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output = (output + chunk).slice(-8192) })
  child.stdin.on('error', () => {})
  async function expect(marker) {
    for (let i=0; i<200 && !output.includes(marker) && child.exitCode === null; i++) await delay(25)
    assert.ok(output.includes(marker), 'Missing ' + marker + ', worker status ' + child.exitCode)
  }
  try {
    child.stdin.write(JSON.stringify({key, trust:true}) + '\n')
    await expect('Studio probe>')
    const line = 'set /a 481*7\r'
    const data = Buffer.concat([Buffer.from([line.length]), Buffer.from(line)])
    if (resize) {
      child.stdin.write(Buffer.concat([Buffer.from([0,0,130,0,30]), data]))
    } else {
      child.stdin.write(data.subarray(0, 3))
      await delay(60)
      child.stdin.write(data.subarray(3))
    }
    await expect('3367')
    if (resize) fs.writeFileSync(state, JSON.stringify({key:'b'.repeat(32), root}))
    else child.stdin.end()
    assert.equal(await done, 0)
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null) child.kill()
  }
}

check(process.argv[2],false).then(() => check(process.argv[2],true)).then(() => {
  console.log('ConPTY split and combined frames, EOF and changed-session shutdown passed')
}).catch(error => { console.error(error); process.exitCode = 1 })
