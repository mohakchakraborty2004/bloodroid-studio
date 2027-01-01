// No phone, SDK, network, or configured ADB server needed.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync, spawn} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')

const bin = process.env.BS_BIN || path.resolve(__dirname, '../build')
const device = path.join(bin, 'device')
const image = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), Buffer.from(Array.from({length:256}, (_, i) => i))])

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'device test '))
  const join = name => path.join(root, name)
  const env = {
    BS_BIN:bin, BS_SESSION:root, BS_DATA:root, HOME:root, PATH:root, BS_PROJECT:root,
    BS_ADB:join('adb'), BS_EMULATOR:join('emulator'), RECORD:join('events'),
    PHONES:'phone device model:Pixel_6\nother device model:Pixel_6', IMAGE:image.toString('base64')
  }
  const apk = join('Test ü.apk')
  fs.writeFileSync(apk, '')
  const sha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(apk)).digest('hex')
  fs.writeFileSync(join('artifact.json'), JSON.stringify({ok:true, apk, sha256, package:'org.example', activity:'.MainActivity'}))
  const executable = (name, code) => fs.writeFileSync(join(name), '#!'+process.execPath+'\n'+code, {mode:0o700})
  executable('emulator', "if (process.argv[2]==='-list-avds') console.log('Phone_API_35\\n-invalid\\nINFO | skip this'); else process.exit(2)")
  executable('adb', `
    const env = process.env, args = process.argv.slice(2)
    require('node:fs').appendFileSync(env.RECORD, JSON.stringify({args, socket:env.ADB_SERVER_SOCKET, cwd:process.cwd()})+'\\n')
    if (args.join(' ')==='devices -l') {
      if (env.FAIL) { console.error(env.FAIL); process.exit(1) }
      console.error('* daemon started successfully')
      console.log('List of devices attached\\r\\n'+env.PHONES)
      process.exitCode=0
    } else {
      if (args[0]!=='-s') process.exit(2)
      const cmd=args.slice(2).join(' ')
      if (cmd==='exec-out screencap -p') process.stdout.write(Buffer.from(env.IMAGE,'base64'))
      else if (cmd.startsWith('install -r ')) console.log(env.INSTALL || 'Success')
      else if (cmd.startsWith('shell am start ')) console.log(env.LAUNCH || 'Status: ok')
      else if (cmd.startsWith('shell pidof ')) console.log(env.PIDS ?? '123')
      else if (cmd.startsWith('logcat ')) console.log('filtered output')
      else if (cmd==='jdwp') {
        console.log(env.JDWP || '123')
        if (env.STREAM) setTimeout(()=>{},15000)
      } else if (cmd==='forward --list') {
        if (env.EXISTING || require('node:fs').existsSync(env.MAPPING))
          console.log(args[1]+' tcp:'+env.PORT+' jdwp:'+(require('node:fs').existsSync(env.MAPPING+'.rebound')?'456':'123'))
      } else if (cmd==='forward --no-rebind tcp:0 jdwp:123') {
        require('node:fs').writeFileSync(env.MAPPING,'owned')
        console.log(env.PORT)
      } else if (cmd==='forward --remove tcp:'+env.PORT) {
        require('node:fs').unlinkSync(env.MAPPING)
      }
      else if (cmd.startsWith('shell am force-stop ')) process.exitCode=0
      else if (!cmd.startsWith('shell input ')) process.exit(3)
    }
  `)
  function call(op, req={}) {
    const r = spawnSync(device, [op], {env, input:JSON.stringify(req), timeout:12000, encoding:'utf8', maxBuffer:32*1024*1024})
    assert.ifError(r.error)
    assert.equal(r.status,0, r.stderr || r.signal)
    return JSON.parse(r.stdout)
  }
  const events = () => fs.existsSync(env.RECORD) ? fs.readFileSync(env.RECORD,'utf8').trim().split('\n').map(JSON.parse) : []
  const actions = () => events().filter(e=>e.args[0]!=='devices').map(e=>e.args)
  t.after(()=>fs.rmSync(root, {recursive:true,force:true}))
  return {join, env, call, events, actions, apk, executable}
}

test('inventory preserves physical states, errors and separate emulator discovery', t=>{
  const {call, env} = fixture(t)
  env.PHONES='ph\tdevice product:test model:Pixel_λ\nabc unauthorized\n192.0.2.1:5555 offline\n???? no permissions (udev)'
  const inv=call('devices')
  assert.deepEqual(inv.devices,[
    {serial:'ph',state:'device',model:'Pixel_λ'},
    {serial:'abc',state:'unauthorized',model:''},
    {serial:'192.0.2.1:5555',state:'offline',model:''},
    {serial:'????',state:'no permissions',model:''}
  ])
  assert.equal(inv.adbPath, env.BS_ADB)
  assert.deepEqual(inv.errors,[])
  assert.deepEqual(inv.avds,['Phone_API_35'])
  env.PHONES=''
  assert.deepEqual(call('devices').devices,[])
  env.FAIL='daemon failed'
  assert.match(call('devices').adbError,/daemon failed/)
  fs.unlinkSync(env.BS_ADB)
  const missing=call('devices')
  assert.equal(missing.adbPath,null)
  assert.match(missing.adbError,/Install Platform Tools/)
})

test('binary PNG captures and bounded input always use one selected serial', t=>{
  const {call, env, actions} = fixture(t)
  const screen = (action, fields={})=>call('screen',{serial:'phone',action,...fields})
  for (const size of [8,9,10,image.length]) {
    env.IMAGE=image.subarray(0,size).toString('base64')
    assert.equal(screen('capture').image,env.IMAGE)
  }
  env.IMAGE='YWJj'
  assert.match(screen('capture').error,/screenshot/)
  assert.deepEqual(screen('tap',{x:0,y:32767}),{})
  assert.deepEqual(screen('back'),{})
  assert.deepEqual(actions().slice(-2),[
    ['-s','phone','shell','input','tap','0','32767'],
    ['-s','phone','shell','input','keyevent','KEYCODE_BACK']
  ])
  const count=actions().length
  for (const x of [-1,32768,true,'9','9; exit',1.5,null]) assert.ok(screen('tap',{x,y:3}).error)
  for (const serial of ['',false,'ph;one','phone\n','--help','missing','@studio']) assert.ok(screen('home',{serial}).error)
  for (const rows of ['phone offline','phone unauthorized','phone device\nphone device']) {
    env.PHONES=rows
    assert.ok(screen('wakeup').error)
  }
  assert.equal(actions().length,count)
})

test('the private guest requires its own socket and never falls back to a phone',async t=>{
  const {call, join, env, events} = fixture(t)
  const request={serial:'@studio',action:'capture'}
  assert.ok(call('screen',request).error)
  assert.equal(events().length,0)
  fs.mkdirSync(join('guest'))
  const sock = net.createServer()
  sock.listen(join('guest/guest-adb.sock'))
  await once(sock,'listening')
  t.after(()=>sock.close())
  env.PHONES='127.0.0.1:15555 device'
  assert.equal(call('screen',request).image,env.IMAGE)
  assert.equal(events()[1].args[1],'127.0.0.1:15555')
  for (const e of events()) {
    assert.equal(e.socket,'localfilesystem:./guest-adb.sock')
    assert.equal(e.cwd,fs.realpathSync(join('guest')))
  }
})

test('deploy trusts only the build artifact, stops the selected package and checks both confirmations',t=>{
  const {call,env,actions,apk,join}=fixture(t)
  const run=()=>call('execute',{action:'run',serial:'phone',apk:'/evil.apk',package:'other.pkg'})
  assert.equal(run().ok,true)
  assert.deepEqual(actions().filter(a=>!a[3].startsWith('u=$(')),[
    ['-s','phone','install','-r',apk],
    ['-s','phone','shell','am','start','-W','-n','org.example/.MainActivity']
  ])
  assert.equal(call('execute',{action:'stop',serial:'phone'}).ok,true)
  assert.deepEqual(actions().at(-1),['-s','phone','shell','am','force-stop','--user','current','org.example'])
  env.LAUNCH='Error: Activity not found'
  const failed=run()
  assert.equal(failed.ok,false)
  assert.match(failed.log,/Success[\s\S]*Activity not found/)
  env.INSTALL='Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]'
  assert.equal(run().ok,false)
  assert.equal(actions().at(-1)[2],'install')
  const count=actions().length
  for(const bad of [{activity:'a; input tap 1 1'}, {package:'org.x; echo'}, {apk:'relative.apk'}]){
    fs.writeFileSync(join('artifact.json'), JSON.stringify({ok:true,apk,package:'org.example',activity:'Main',...bad}))
    assert.equal(run().ok,false)
  }
  assert.equal(actions().length,count)
})

test('a debug launch does not wait for the app to draw and still reports a refused start',t=>{
  const {call,env,actions}=fixture(t)
  const debug=()=>call('execute',{action:'debug',serial:'phone'})
  const starts=()=>actions().filter(a=>a[4]==='start')
  env.LAUNCH='Starting: Intent { cmp=org.example/.MainActivity }'
  const result=debug()
  assert.equal(result.ok,true,result.log)
  assert.deepEqual(starts(),[['-s','phone','shell','am','start','-n','org.example/.MainActivity']])
  for(const more of ['Error type 3\nError: Activity class {org.example/.MainActivity} does not exist.','java.lang.SecurityException: Permission Denial']) {
    env.LAUNCH='Starting: Intent { cmp=org.example/.MainActivity }\n'+more
    assert.equal(debug().ok,false)
  }
  env.LAUNCH=''
  assert.equal(debug().ok,false)
  // Run still needs Android's own confirmation.
  env.LAUNCH='Starting: Intent { cmp=org.example/.MainActivity }'
  assert.equal(call('execute',{action:'run',serial:'phone'}).ok,false)
  assert.equal(starts().at(-1)[5],'-W')
})

test('logcat requires exactly one positive app PID and never falls back to device logs',t=>{
  const {call,env,actions}=fixture(t)
  const read=()=>call('execute',{action:'logcat',serial:'phone'})
  for(const pids of ['','1 2','99999999999','-1']) {
    env.PIDS=pids
    assert.equal(read().ok,false)
  }
  assert.ok(actions().every(a=>a[3]==='pidof'))
  env.PIDS='357'
  assert.equal(read().log,'filtered output')
  assert.deepEqual(actions().at(-1),['-s','phone','logcat','-d','-t','300','-v','threadtime','--pid=357'])
})

test('only named, installed virtual devices may launch and immediate failures are reported',t=>{
  const {call}=fixture(t)
  const start=avd=>call('execute',{action:'emulator',avd})
  assert.match(start('-wipe-data').log,/Invalid AVD/)
  assert.match(start('Unknown').log,/Unknown Android/)
  assert.match(start('Phone_API_35').log,/exited/)
})

test('router refresh finds newly added standalone Mac ADB and an emulator in another SDK',t=>{
  if (!['router','guest','tools'].every(name=>fs.existsSync(path.join(bin,name))))return t.skip('Additional integration workers required')
  const {join,env,events}=fixture(t)
  env.BS_OS='mac'
  env.BS_ARCH='arm64'
  env.BS_APP=path.resolve(__dirname,'..')
  env.BS_DATA=join('Library/Application Support/bloodroid-studio')
  env.PATH=join('Finder')
  fs.mkdirSync(env.BS_DATA,{recursive:true})
  fs.mkdirSync(env.PATH)
  delete env.BS_ADB
  delete env.BS_EMULATOR
  function inventory(){
    const r=spawnSync(path.join(bin,'router'),['devices'],{env,input:'{}',encoding:'utf8',timeout:10000})
    assert.ifError(r.error)
    assert.equal(r.status,0,r.stderr)
    const data=JSON.parse(r.stdout)
    assert.ifError(data.error)
    return data
  }
  // Some Macs already have globally installed Homebrew Platform Tools.
  // Inspect the resolver without invoking any pre-existing ADB installation.
  const tools=spawnSync(path.join(bin,'tools'),['env'],{env,input:'{}',encoding:'utf8',timeout:5000})
  assert.equal(tools.status,0,tools.stderr)
  if (!JSON.parse(tools.stdout).BS_ADB) assert.equal(inventory().adbPath,null)
  assert.equal(events().length,0)
  const installed=path.join(env.BS_DATA,'platform-tools/adb')
  const emulator=join('Library/Android/sdk/emulator/emulator')
  fs.mkdirSync(path.dirname(installed))
  fs.mkdirSync(path.dirname(emulator),{recursive:true})
  fs.renameSync(join('adb'),installed)
  fs.renameSync(join('emulator'),emulator)
  for (const state of ['unauthorized','device','offline']){
    env.PHONES='ABC '+state+' usb:120 model:Test_Phone transport_id:4'
    const current=inventory()
    assert.equal(current.adbPath,installed)
    assert.deepEqual(current.avds,['Phone_API_35'])
    assert.deepEqual(current.devices,[{serial:'ABC',state,model:'Test_Phone'}])
    assert.deepEqual(current.errors,[])
  }
  assert.ok(events().every(row=>row.args.join(' ')==='devices -l'))
})
