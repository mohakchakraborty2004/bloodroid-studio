// Exercise the compiled worker with an isolated, stateful ADB double. The
// router's real signing and rebuild checks live in native-deploy.test.cjs.
// The double runs the worker's device script in a real POSIX shell, so its
// quoting and command chain are executed. Only Android's commands are stand-ins.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const bin = process.env.BS_BIN || path.resolve(__dirname, '../build')
const android = [
  'am() { [ "$*" = get-current-user ] && echo "$USER_ID"; }',
  'pm() { [ "$1 $2 $3" = "path --user $USER_ID" ] && [ -n "$4" ] && printf "package:%s\\n" "$LOCATION"; }',
  'cat() { [ "$1" = /proc/sys/kernel/random/boot_id ] && echo "$BOOT"; }',
  // A real checksum tool cannot open a name that spans two lines.
  'sha256sum() { [ -z "$NO_HASH" ] && [ -f "$STORE" ] || return 1; case "$1" in *"\n"*) return 1;; esac; echo "$(/bin/cat "$STORE")  $1"; }',
  'pidof() { [ -z "$STOPPED" ] && echo "${PIDS:-113}"; }',
  'id() { echo ran > "$INJECTED"; }', ''
].join('\n')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy test '))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  const local = name => path.join(dir,name)
  const apk = local('project & app.apk')
  const env = {BS_BIN:bin, BS_SESSION:dir, BS_DATA:dir, BS_PROJECT:dir, HOME:dir, PATH:dir,
    BS_ADB:local('adb'), TRACE:local('calls'), STORE:local('installed'),
    BOOT:'01234567-1234-1234-1234-0123456789ab', USER_ID:'0', API:'29', ANDROID:android,
    INJECTED:local('injected'), PHONES:'A device\nB device',
    LOCATION:'/data/app/~~abc123==/org.example-a+b==/base.apk'}
  fs.writeFileSync(env.BS_ADB,'#!'+process.execPath+'\n'+String.raw`
    const fs=require('node:fs'), e=process.env
    const a=process.argv.slice(2)
    fs.appendFileSync(e.TRACE, JSON.stringify(a)+'\n')
    const cmd=a.slice(2).join(' ')
    if(a[0]==='devices') console.log('List of devices attached\n'+e.PHONES)
    else if(a[0]!=='-s') process.exit(7)
    else if(a[2]==='install') {
      if(e.ADB_INSTALL_DEFAULT_INCREMENTAL!=='false') process.exit(8)
      if(e.FAIL) console.log('Failure [INSTALL_FAILED_TEST]')
      else {
        const file = a.at(-1)
        fs.writeFileSync(e.STORE, e.WRONG || require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'))
        if(e.RACE) fs.appendFileSync(file,'replaced')
        console.log('Success')
      }
    } else if(a[2]==='shell' && a.length===4) {
      const r=require('node:child_process').spawnSync('/bin/sh',['-c',e.ANDROID+a[3]],{env:e,encoding:'utf8'})
      // Old devices merge stderr into stdout and end lines with CRLF.
      let out=(e.NOISE ? e.NOISE+'\n' : '')+r.stdout
      if(e.CRLF) out=out.replace(/\n/g,'\r\n')
      process.stdout.write(out)
      process.stderr.write(r.stderr)
      process.exitCode=r.status
    } else if(cmd.startsWith('shell am start ')) console.log(e.BAD_START?'Status: timeout':'Status: ok')
    else process.exit(3)
  `,{mode:0o700})
  function build(data='original',extra={}) {
    fs.writeFileSync(apk,data)
    fs.writeFileSync(path.join(env.BS_SESSION,'artifact.json'), JSON.stringify({ok:true,apk,package:'org.example',
      activity:'.Main',sha256:digest(data),...extra}))
  }
  build()
  function execute(action='apply', serial='A', target=serial) {
    fs.writeFileSync(env.TRACE,'')
    const result=JSON.parse(execFileSync(path.join(bin,'device'), ['execute'], {env,
      input:JSON.stringify({action,serial,apk:'/wrong.apk',sha256:'bad',package:'other.app'}),timeout:20000}))
    const calls=fs.readFileSync(env.TRACE,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
    for(const a of calls) if(a[0]==='-s') assert.equal(a[1],target)
    return {...result,calls,installs:calls.filter(a=>a[2]==='install').map(a=>a.slice(2,-1)),
      starts:calls.filter(a=>a[4]==='start'),probes:calls.filter(a=>a[2]==='shell' && a.length===4)}
  }
  const record = (serial='A',pkg='org.example') => path.join(dir,'deploy',serial+'~'+pkg+'.json')
  // Quit and reopen Studio: a new private session, the same user data.
  function restart() {
    const next=fs.mkdtempSync(path.join(dir,'session '))
    fs.copyFileSync(path.join(env.BS_SESSION,'artifact.json'),path.join(next,'artifact.json'))
    env.BS_SESSION=next
  }
  return {build,execute,env,apk,local,record,restart,dir}
}

// One install, one launch. The device is asked about the installation after
// the install, and before it only when a record for these bytes exists.
function full(result,recorded=false) {
  assert.equal(result.ok,true,result.log)
  assert.deepEqual(result.installs,[['install','-r']])
  assert.equal(result.starts.length,1)
  assert.deepEqual(result.calls.map(a=>a[0]==='-s'?a[2]:a[0]),
    recorded ? ['devices','shell','install','shell','shell'] : ['devices','install','shell','shell'])
  assert.equal(/Recorded installation is not on the device/.test(result.log),recorded)
}

test('verified unchanged apply leaves a running app alone, run brings it forward, stopped apps launch', t=>{
  const {execute,env}=fixture(t)
  full(execute('run'))
  const same=execute()
  assert.equal(same.ok,true,same.log)
  assert.deepEqual(same.installs,[])
  assert.deepEqual(same.starts,[])
  assert.match(same.log,/running app untouched/)
  // Device list, then one round trip for identity, digest and PID.
  assert.deepEqual(same.calls.map(a=>a[0]==='-s'?a[2]:a[0]),['devices','shell'])
  const run=execute('run')
  assert.deepEqual(run.installs,[])
  assert.ok(run.starts[0].includes('--activity-single-top'))
  assert.deepEqual(run.calls.map(a=>a[0]==='-s'?a[2]:a[0]),['devices','shell','shell'])
  env.PIDS='113 114'
  const two=execute()
  assert.deepEqual(two.installs,[])
  assert.ok(two.starts[0].includes('--activity-single-top'))
  delete env.PIDS
  env.STOPPED='1'
  const start=execute()
  assert.equal(start.starts.length,1)
  assert.deepEqual(start.installs,[])
})

test('a verified record survives a Studio restart and is checked on the device again',t=>{
  const {execute,restart,record,env,build}=fixture(t)
  full(execute('run'))
  const saved=fs.readFileSync(record(),'utf8')
  assert.equal(JSON.parse(saved).sha256,digest('original'))
  assert.equal(fs.existsSync(path.join(env.BS_SESSION,'deploy.json')),false)
  restart()
  const same=execute()
  assert.equal(same.ok,true,same.log)
  assert.deepEqual(same.installs,[])
  assert.deepEqual(same.starts,[])
  restart()
  const run=execute('run')
  assert.deepEqual(run.installs,[])
  assert.ok(run.starts[0].includes('--activity-single-top'))
  assert.equal(fs.readFileSync(record(),'utf8'),saved)
  // The record alone proves nothing. Another tool replaced the app meanwhile.
  restart()
  fs.writeFileSync(env.STORE,digest('sideloaded'))
  full(execute(),true)
  // A record written for other bytes, or damaged, never skips an install.
  for(const forged of ['{', '[]', saved.replace(digest('original'),digest('other')),
    saved.replace('"sha256"','"sha256":"'+digest('other')+'","x"')]) {
    restart()
    fs.writeFileSync(record(),forged)
    full(execute())
  }
  // The right bytes recorded for another boot, user or path: the device decides.
  const now=fs.readFileSync(record(),'utf8')
  for(const forged of [now.replace(env.BOOT,env.BOOT.replace(/0/g,'f')), now.replace('/0//data','/10//data'),
    now.replace('org.example-a+b==','org.example-other==')]) {
    assert.notEqual(forged,now)
    restart()
    fs.writeFileSync(record(),forged)
    full(execute(),true)
  }
  // Uninstalled on the device after the restart.
  restart()
  fs.unlinkSync(env.STORE)
  full(execute(),true)
  build('next')
  restart()
  full(execute())
})

test('serial, project, package, boot, Android user and installed bytes invalidate reuse', t=>{
  const {execute,build,env}=fixture(t)
  full(execute())
  const next=recorded=>full(execute('run','B'),recorded)
  // Another serial, project or package has no matching record to check.
  next(false)
  env.BS_PROJECT += '/other'
  next(false)
  build('original',{package:'another.example'})
  next(false)
  assert.deepEqual(execute('run','B').installs,[])
  // The record matches. The device no longer does.
  env.BOOT='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  next(true)
  env.USER_ID='10'
  next(true)
  fs.writeFileSync(env.STORE,digest('external change'))
  next(true)
  fs.unlinkSync(env.STORE)
  next(true)
})

test('the device script runs as sent: quoting, CRLF and merged output',t=>{
  const {execute,env,record,restart}=fixture(t)
  full(execute('run'))
  const script=execute().probes[0][3]
  assert.ok(script.endsWith('; pidof org.example'))
  assert.equal(script.includes('/data/app'),false)
  // Line endings from old adb shells are tolerated.
  env.CRLF='1'
  const crlf=execute()
  assert.deepEqual(crlf.installs,[])
  assert.match(crlf.log,/running app untouched/)
  delete env.CRLF
  // A warning mixed into the output is not explained away. Install again.
  env.NOISE='WARNING: linker: unsupported flags'
  full(execute(),true)
  assert.equal(fs.existsSync(record()),false)
  delete env.NOISE
  full(execute())
  // A path with shell syntax is data. Nothing in it runs on the device.
  env.LOCATION='/data/app/$(id)/x;id/`id`/base.apk'
  restart()
  full(execute(),true)
  assert.equal(fs.existsSync(env.INJECTED),false)
  assert.equal(fs.existsSync(record()),false)
})

test('a changed app gets one regular install, no fast deploy and no probe before it',t=>{
  const {execute,build,env,record}=fixture(t)
  full(execute())
  for(const api of ['23','29','35']) {
    env.API=api
    build('edit for '+api)
    const changed=execute()
    full(changed)
    assert.match(changed.log,/relaunch/)
    assert.equal(changed.calls.some(a=>a.includes('help') || a.some(x=>/fastdeploy|incremental/.test(x))),false)
    assert.equal(JSON.parse(fs.readFileSync(record(),'utf8')).sha256,digest('edit for '+api))
  }
  // A refused install is reported once. Nothing retries it in another mode.
  build('refused')
  env.FAIL='1'
  const refused=execute()
  assert.equal(refused.ok,false)
  assert.match(refused.log,/INSTALL_FAILED_TEST/)
  assert.equal(refused.installs.length,1)
  assert.deepEqual(refused.starts,[])
  assert.equal(fs.existsSync(record()),false)
})

test('records stay bounded and never leave their directory',t=>{
  const {execute,build,record,dir}=fixture(t)
  full(execute())
  const folder=path.dirname(record())
  assert.equal(fs.statSync(folder).mode & 0o777,0o700)
  assert.equal(fs.statSync(record()).mode & 0o777,0o600)
  for(let i=0;i<70;i++) fs.writeFileSync(path.join(folder,'192.168.1.9:'+(40000+i)+'~org.example.json'),'{}')
  // An interrupted write, and files this worker never names.
  fs.writeFileSync(path.join(folder,'B~org.example.json.Ab12Cd'),'{')
  for(const other of ['notes.txt','settings.json']) fs.writeFileSync(path.join(folder,other),'keep')
  // An unchanged deployment writes its own record and leaves the rest alone.
  assert.deepEqual(execute().installs,[])
  assert.equal(fs.readdirSync(folder).length,74)
  build('grown')
  full(execute())
  assert.deepEqual(fs.readdirSync(folder).sort(),['A~org.example.json','notes.txt','settings.json'])
  assert.deepEqual(fs.readdirSync(dir).filter(name=>name.includes('~')),[])
})

test('an unusable record location costs the shortcut, never the deployment or other files',t=>{
  const {execute,record,env,dir,local}=fixture(t)
  const folder=path.dirname(record())
  // A linked directory is not followed, even past the pruning bound.
  const elsewhere=local('elsewhere')
  fs.mkdirSync(elsewhere)
  for(let i=0;i<70;i++) fs.writeFileSync(path.join(elsewhere,'C'+i+'~org.example.json'),'{}')
  fs.symlinkSync(elsewhere,folder)
  for(let i=0;i<2;i++) {
    const linked=execute()
    full(linked)
    assert.match(linked.log,/Could not record deployment/)
  }
  assert.equal(fs.readdirSync(elsewhere).length,70)
  fs.unlinkSync(folder)
  // A directory where the record belongs.
  fs.mkdirSync(record(),{recursive:true})
  for(let i=0;i<2;i++) {
    const blocked=execute()
    full(blocked)
    assert.match(blocked.log,/Could not record deployment/)
  }
  fs.rmdirSync(record())
  full(execute())
  assert.deepEqual(execute().installs,[])
  // No user data directory at all.
  env.BS_DATA=''
  for(let i=0;i<2;i++) full(execute())
  env.BS_DATA=dir
})

test('the private guest keeps its own record',async t=>{
  const {execute,env,dir}=fixture(t)
  const guest=path.join(dir,'guest')
  fs.mkdirSync(guest)
  const server=require('node:net').createServer().listen(path.join(guest,'guest-adb.sock'))
  await require('node:events').once(server,'listening')
  t.after(()=>server.close())
  env.PHONES='127.0.0.1:15555 device'
  full(execute('run','@studio','127.0.0.1:15555'))
  assert.deepEqual(fs.readdirSync(path.join(dir,'deploy')),['~127.0.0.1:15555~org.example.json'])
  assert.deepEqual(execute('apply','@studio','127.0.0.1:15555').installs,[])
  // The same serial on the host's ADB server is another device.
  fs.renameSync(path.join(dir,'deploy','~127.0.0.1:15555~org.example.json'),path.join(dir,'deploy','127.0.0.1:15555~org.example.json'))
  full(execute('run','127.0.0.1:15555'))
})

test('split, invalid and uncheckable remote paths never become trusted commands or cache hits',t=>{
  const {env,execute,record}=fixture(t)
  for(const location of ['/data/app/x;id/base.apk', '/data/app/../base.apk',
    '/data/app/a/base.apk\npackage:/data/app/b/split.apk']) {
    env.LOCATION=location
    const result=execute()
    full(result)
    // Nothing the device reports is ever sent back to it.
    assert.equal(result.calls.some(a=>a.some(x=>x.includes('/data/app'))),false)
    assert.equal(fs.existsSync(record()),false)
  }
  env.LOCATION='/data/app/x/base.apk'
  env.NO_HASH='1'
  full(execute())
  full(execute())
  assert.equal(fs.existsSync(record()),false)
})

test('failed install or launch and mismatched signed bytes never leave a usable receipt',t=>{
  const {build,execute,apk,record,env}=fixture(t)
  full(execute())
  fs.appendFileSync(apk,'tamper')
  assert.equal(execute().ok,false)
  assert.equal(fs.existsSync(record()),false)
  build('abc',{sha256:undefined})
  assert.equal(execute().ok,false)
  assert.equal(fs.existsSync(record()),false)
  build('real')
  for(const flag of ['FAIL','RACE','WRONG','BAD_START']) {
    env[flag]=digest('wrong')
    const r=execute()
    assert.equal(r.ok,false,r.log)
    if(flag!=='BAD_START') assert.deepEqual(r.starts,[])
    assert.equal(fs.existsSync(record()),false)
    delete env[flag]
    build('real')
  }
  full(execute())
  // A failed launch of an unchanged, verified app also clears the record.
  env.STOPPED='1'
  env.BAD_START='1'
  const stuck=execute()
  assert.equal(stuck.ok,false)
  assert.deepEqual(stuck.installs,[])
  assert.equal(fs.existsSync(record()),false)
})

test('only verified builds issue receipts and cache hits retain the original digest', {
  skip: process.env.BS_APK!=='1'
},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'signed deployment '))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=path.join(dir,'Orbit')
  const env={...process.env,BS_PROJECT:root,BS_DATA:dir,HOME:dir,BS_SESSION:dir,BS_BIN:bin,
    BS_APP:path.resolve(__dirname,'..')}
  const builder=(op,req)=>JSON.parse(execFileSync(path.join(bin,'builder'),[op],{
    env,input:JSON.stringify(req),timeout:120000}))
  assert.equal(builder('create',{root,language:'java',package:'org.example.orbit',name:'Orbit'}).ok,true)
  const build=()=>builder('build',{trust:true})
  const first=build()
  assert.ok(first.ok,first.log)
  const sha=digest(fs.readFileSync(first.apk))
  assert.equal(first.sha256,sha)
  const hit=build()
  assert.match(hit.log,/APK cache hit/)
  assert.equal(hit.sha256,sha)
  // A wrapper cannot vouch for tampered bytes. Require a fresh verified APK.
  fs.writeFileSync(path.join(root,'gradlew'),'touch ran-wrapper\nexit 0\n')
  assert.equal(build().sha256,sha)
  fs.appendFileSync(first.apk,'tampered')
  const repaired=build()
  assert.ok(repaired.ok,repaired.log)
  assert.equal(repaired.sha256,digest(fs.readFileSync(repaired.apk)))
  assert.equal(fs.existsSync(path.join(root,'ran-wrapper')),false)
})
