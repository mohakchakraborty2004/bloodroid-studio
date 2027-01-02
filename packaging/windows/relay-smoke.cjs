const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {setTimeout:delay} = require('node:timers/promises')

async function check(root, resize) {
  const session = fs.mkdtempSync(path.join(root, 'pty-'))
  const key = 'a'.repeat(32)
  const env = {...process.env, BS_SESSION:session}
  fs.writeFileSync(path.join(session, 'project.json'), JSON.stringify({key, root:fs.realpathSync(root)}))
  const child = spawn(path.join(root, 'build', 'terminal.exe'), [], {
    cwd:root, env, windowsHide:true, stdio:['pipe','pipe','pipe']
  })
  const done = new Promise(resolve => child.on('close', code => resolve(code)))
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.on('data', data => console.log('worker', resize, String(data)))
  child.stdin.on('error', console.error)
  child.stdin.write(JSON.stringify({key, trust:true}) + '\n')
  for (let i=0; i<100 && !output.includes('Studio probe>'); i++) await delay(20)
  if (resize) child.stdin.write(Buffer.from([0,0,130,0,30]))
  for (const line of ['echo %CD%\r','set /a 481*7\r','echo done\r']) {
    child.stdin.write(Buffer.concat([Buffer.from([line.length]),Buffer.from(line)]))
    await delay(200)
  }
  await delay(300)
  child.stdin.end()
  const timer = setTimeout(() => child.kill(), 1000)
  const status = await done
  clearTimeout(timer)
  console.log('relay', resize, status, JSON.stringify(output.slice(-700)))
}
check(process.argv[2],false).then(() => check(process.argv[2],true)).catch(console.error)
