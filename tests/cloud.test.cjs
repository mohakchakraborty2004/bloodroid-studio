// The cloud phone worker against scripted curl, ssh and adb. No account,
// network, SSH server or ADB server is used.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {session} = require('./session.cjs')

const apiKey = 'ibk_secret0123456789abcdef'
const phone = 'm_phone1'

// State lives in files so that each one-shot tool sees the last one's work.
const shared = `
const fs = require('node:fs'), path = require('node:path'), dir = process.env.CLOUD_TEST
const get = name => { try { return fs.readFileSync(path.join(dir, name), 'utf8') } catch { return '' } }
const put = (name, text) => fs.writeFileSync(path.join(dir, name), text)
const log = (tool, data) => fs.appendFileSync(path.join(dir, 'log'), JSON.stringify({tool, args:process.argv.slice(2), ...data}) + '\\n')
`
const curl = shared + `
const config = fs.readFileSync(0, 'utf8').split('\\n').filter(Boolean).map(l => l.match(/^([a-z-]+) = (".*")$/)).map(m => [m[1], JSON.parse(m[2])])
const one = name => config.find(c => c[0] === name)?.[1]
const headers = config.filter(c => c[0] === 'header').map(c => c[1]), url = one('url').replace('https://api.instabox.sh/v1/', ''), method = one('request')
log('curl', {method, url, headers, body:one('data-raw')})
if (get('offline')) process.exit(6)
const reply = (status, body) => { process.stdout.write((body === undefined ? '' : JSON.stringify(body)) + '\\n' + status); process.exit(0) }
const refuse = JSON.parse(get('refuse') || 'null')
if (refuse && (method + ' ' + url).startsWith(refuse.on)) reply(refuse.status, {error:{code:refuse.code, message:refuse.message || 'No.\\nReally'}})
const state = get('machine')
if (method === 'GET' && url === 'machines') reply(200, {machines:[{id:'m_other', name:'work', state:'running'}, ...(state ? [{id:'${phone}', name:'bloodroid-phone', state}] : [])]})
if (method === 'POST' && url === 'machines') { put('machine', 'creating'); reply(202, {id:'op_1', machineId:'${phone}', type:'create', state:'queued', error:null}) }
if (!state) reply(404, {error:{code:'not_found', message:'No such machine'}})
if (method === 'GET' && url === 'machines/${phone}') { if (/ing$/.test(state) && state !== 'running') put('machine', 'running'); reply(200, {id:'${phone}', state}) }
if (url.endsWith('/resume')) { put('machine', 'resuming'); reply(202, {}) }
if (url.endsWith('/suspend')) { put('machine', 'suspended'); reply(202, {}) }
if (url.endsWith('/connections')) reply(201, {id:'cn_1', host:get('host') || 'gate.example.test', port:2222, username:'box', certificate:'ssh-ed25519-cert-v01@openssh.com AAAA', hostTrust:{publicKey:'ssh-ed25519 BBBB'}})
if (method === 'DELETE') { put('machine', ''); reply(202, {}) }
reply(500)
`
const keygen = shared + `
const at = process.argv[process.argv.indexOf('-f') + 1]
fs.writeFileSync(at, 'private', {mode:0o600}); fs.writeFileSync(at + '.pub', 'ssh-ed25519 CCCC studio\\n')
`
const ssh = shared + `
const args = process.argv.slice(2), socket = args[args.indexOf('-S') + 1], net = require('node:net')
if (args.includes('-O')) {
  log('ssh', {control:args[args.indexOf('-O') + 1]})
  const c = net.connect(socket, () => c.end(args[args.indexOf('-O') + 1]))
  c.on('error', () => process.exit(255)); c.on('close', () => process.exit(0))
} else {
  const known = args.find(a => a.startsWith('UserKnownHostsFile=')).slice(19)
  log('ssh', {known:fs.readFileSync(known, 'utf8'), key:fs.statSync(args[args.indexOf('-i') + 1]).mode & 0o777})
  if (get('unreachable')) { console.error('Connection refused'); process.exit(255) }
  const server = net.createServer(c => c.on('data', d => { c.end(); if (String(d) === 'exit') { server.close(); process.exit(0) } }).on('error', () => {})).listen(socket)
  setTimeout(() => process.exit(0), 60000).unref()
}
`
const adb = shared + `
const args = process.argv.slice(2), cmd = args.join(' ')
if (args[0] === 'connect') { log('adb', {}); put('adb', args[1]); console.log('connected to ' + args[1]) }
else if (args[0] === 'disconnect') { log('adb', {}); put('adb', ''); console.log('disconnected ' + args[1]) }
else if (cmd === 'devices -l') console.log('List of devices attached\\n' + (get('adb') ? get('adb') + ' device model:redroid14' : ''))
else if (cmd.endsWith('shell getprop sys.boot_completed')) { const slow = Number(get('slow')); if (slow) { put('slow', String(slow - 1)); process.exit(1) } console.log('1') }
else process.exit(3)
`

function setup(t) {
  const s = session(t)
  const state = path.join(s.dir, 'cloud-state')
  fs.mkdirSync(state)
  s.env.CLOUD_TEST = state
  const sdk = path.join(s.env.BS_DATA, 'platform-tools')
  for (const [name, code, at] of [['curl', curl, s.tools], ['ssh', ssh, s.tools], ['ssh-keygen', keygen, s.tools], ['adb', adb, sdk]]) {
    fs.chmodSync(s.write(name, '#!' + process.execPath + '\n' + code, at), 0o700)
  }
  const home = path.join(s.env.BS_DATA, 'cloud')
  const set = (name, text) => fs.writeFileSync(path.join(state, name), text)
  const get = name => { try { return fs.readFileSync(path.join(state, name), 'utf8') } catch { return '' } }
  const log = () => get('log').trim().split('\n').filter(Boolean).map(JSON.parse)
  const calls = () => log().filter(e => e.tool === 'curl').map(e => e.method + ' ' + e.url)
  return {...s, home, set, get, log, calls, clear:() => set('log', '')}
}

test('nothing is contacted, started or saved until a cloud phone is started', t => {
  const {call, home, log} = setup(t)
  assert.equal(call('devices').cloud, undefined)
  assert.equal(log().length, 0)
  assert.equal(fs.existsSync(home), false)
})

test('the first start creates one phone, connects through ssh and keeps the key private', t => {
  const {call, home, log, calls, set, get, clear} = setup(t)
  set('slow', '2')
  const started = call('cloud', {action:'start', apiKey})
  assert.equal(started.ok, true, started.log)
  assert.match(started.serial, /^127\.0\.0\.1:\d+$/)
  assert.deepEqual(calls(), ['GET machines', 'POST machines', 'GET machines/' + phone, 'GET machines/' + phone, 'POST machines/' + phone + '/connections'])
  const create = log().find(e => e.method === 'POST' && e.url === 'machines')
  assert.deepEqual(JSON.parse(create.body), {name:'bloodroid-phone', templateId:'android'})
  assert.ok(create.headers.some(h => /^Idempotency-Key: [0-9a-f]{32}$/.test(h)))
  // Arguments are visible to every user of the computer. The key is not in them.
  assert.ok(log().every(e => !JSON.stringify(e.args).includes(apiKey)))
  assert.ok(log().filter(e => e.tool === 'curl').every(e => e.headers.includes('X-API-Key: ' + apiKey)))
  const ssh = log().find(e => e.tool === 'ssh' && !e.control)
  assert.equal(ssh.known, '@cert-authority [gate.example.test]:2222 ssh-ed25519 BBBB\n')
  assert.equal(ssh.key, 0o600)
  for (const wanted of ['StrictHostKeyChecking=yes', 'IdentityAgent=none', started.serial + ':127.0.0.1:5555', 'box@gate.example.test']) assert.ok(ssh.args.includes(wanted), wanted)
  // ssh has read its keys, so none stay on disk. The API key is for this user only.
  assert.deepEqual(fs.readdirSync(home).sort(), ['instabox.key', 'lock', 'phone.json', 'ssh', 'ssh.log'])
  assert.equal(fs.statSync(path.join(home, 'instabox.key')).mode & 0o777, 0o600)
  clear()
  const inventory = call('devices')
  assert.deepEqual(inventory.cloud, {state:'ready', serial:started.serial})
  assert.equal(inventory.devices[0].serial, started.serial)
  assert.deepEqual(calls(), [])

  assert.equal(call('cloud', {action:'stop'}).ok, true)
  assert.deepEqual(calls(), ['POST machines/' + phone + '/suspend'])
  assert.equal(get('machine'), 'suspended')
  assert.deepEqual(call('devices').cloud, {state:'stopped', serial:''})
  assert.equal(fs.existsSync(path.join(home, 'ssh')), false)

  // The next start needs no key and wakes the same phone.
  clear()
  assert.equal(call('cloud', {action:'start'}).ok, true)
  assert.ok(calls().includes('POST machines/' + phone + '/resume'))
  assert.ok(!calls().includes('POST machines'))
  // Closing Studio pauses it.
  clear()
  call('shutdown')
  assert.deepEqual(calls(), ['POST machines/' + phone + '/suspend'])
  assert.equal(fs.existsSync(path.join(home, 'ssh')), false)
})

test('a phone whose creation was cut off is found again, and another Studio does not pause it', t => {
  const {call, calls, set, env, clear} = setup(t)
  set('machine', 'running')
  assert.equal(call('cloud', {action:'start', apiKey}).ok, true)
  assert.ok(!calls().includes('POST machines'))
  clear()
  const other = spawnSync(path.join(env.BS_BIN, 'cloud'), ['close'], {env:{...env, BS_SESSION:env.BS_DATA}, encoding:'utf8'})
  assert.equal(JSON.parse(other.stdout).ok, true)
  assert.deepEqual(calls(), [])
  assert.equal(call('devices').cloud.state, 'ready')
})

test('problems are explained and leave nothing half connected', t => {
  const {call, denied, set, get, home, log} = setup(t)
  const start = () => call('cloud', {action:'start', apiKey})
  for (const bad of ['', 'short', '-' + apiKey, apiKey + '\n', apiKey + '" x', 42]) denied('cloud', {action:'start', apiKey:bad})
  denied('cloud', {action:'start'})
  denied('cloud', {action:'pause'})
  denied('cloud', {action:'stop', apiKey})
  denied('cloud', {action:'remove'})
  denied('cloud', {action:'start', apiKey, host:'evil.test'})
  assert.equal(log().length, 0)
  set('offline', '1')
  assert.match(start().log, /Cannot reach InstaBox/)
  set('offline', '')
  set('refuse', JSON.stringify({on:'GET', status:401, code:'unauthorized'}))
  assert.match(start().log, /did not accept the API key/)
  // A key that was refused is not kept.
  assert.equal(fs.existsSync(path.join(home, 'instabox.key')), false)
  for (const [code, text] of [['card_required', /needs a card/], ['quota_exceeded', /no room for another machine/], ['other', /^InstaBox: No\. Really$/]]) {
    set('refuse', JSON.stringify({on:'POST machines', status:402, code}))
    assert.match(start().log, text)
  }
  set('refuse', '')
  // ssh never receives an address that could be read as an option.
  set('host', '-oProxyCommand=id')
  assert.match(start().log, /Unexpected connection details/)
  assert.equal(log().some(e => e.tool === 'ssh' && !e.control), false)
  set('host', '')
  set('unreachable', '1')
  assert.match(start().log, /Cannot connect to the cloud phone\. Connection refused/)
  assert.deepEqual(fs.readdirSync(home).filter(n => /^(id|known|ssh$)/.test(n)), [])
  assert.equal(call('devices').cloud.state, 'stopped')
  assert.equal(get('machine'), 'running')
})

test('removing deletes only the phone Studio made, and keeps it listed when that fails', t => {
  const {call, calls, log, set, get, home, clear} = setup(t)
  assert.equal(call('cloud', {action:'start', apiKey}).ok, true)
  call('cloud', {action:'stop'})
  clear()
  set('refuse', JSON.stringify({on:'DELETE', status:500, code:'internal'}))
  assert.equal(call('cloud', {action:'remove', confirm:true}).ok, false)
  assert.equal(call('devices').cloud.state, 'stopped')
  set('refuse', '')
  clear()
  assert.equal(call('cloud', {action:'remove', confirm:true}).ok, true)
  assert.deepEqual(calls(), ['DELETE machines/' + phone])
  assert.ok(log()[0].headers.includes('X-Confirm-Delete: ' + phone))
  assert.equal(get('machine'), '')
  assert.deepEqual(fs.readdirSync(home), ['lock'])
  assert.equal(call('devices').cloud, undefined)
})
