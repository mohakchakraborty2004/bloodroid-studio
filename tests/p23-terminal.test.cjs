const assert = require('node:assert/strict')
const {test} = require('node:test')
const {spawn, spawnSync} = require('node:child_process')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')
const fs = require('node:fs')
const path = require('node:path')
const {fixture, app} = require('./session.cjs')
const {browserSuite} = require('./browser.cjs')

const key = '0123456789abcdef0123456789abcdef'
const worker = path.join(app, 'build/terminal')
const handshake = JSON.stringify({key, trust:true}) + '\n'
function project(t) {
  const f = fixture(t)
  fs.mkdirSync(f.project)
  const identity = f.write('project.json', JSON.stringify({key, root:f.project}), f.env.BS_SESSION)
  return {...f, identity}
}

test('terminal rejects missing consent, stale keys, launch arguments and noncanonical projects', t => {
  const f = project(t)
  const reject = (input, args=[]) => {
    const result = spawnSync(worker, args, {env:f.env, input, timeout:3000, encoding:'utf8'})
    if (result.error?.code !== 'EPIPE') assert.ifError(result.error)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
  }
  for (const fields of [{key}, {key,trust:'true'}, {key,trust:false}, {key:'old',trust:true},
    {key,trust:true,root:'/'}, {key,trust:true,command:'pwd'}]) reject(JSON.stringify(fields)+'\n')
  reject(handshake.trim())
  reject(' '.repeat(256)+handshake)
  reject(handshake, ['pwd'])
  reject('{"key":"'+key+'","trust":false,"trust":true}\n')
  fs.symlinkSync(f.project, path.join(f.dir,'Link'))
  for (const root of ['', '/', './', path.join(f.dir,'Link'), path.join(f.dir,'missing')]) {
    fs.writeFileSync(f.identity, JSON.stringify({key,root}))
    reject(handshake)
  }
})

function terminal(t, f) {
  const child = spawn(worker, [], {env:f.env, timeout:15000})
  const exited = once(child,'close')
  t.after(async () => { child.stdin.end(); await exited })
  child.stdin.on('error', error => { if (error.code !== 'EPIPE') throw error })
  let text = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { text = (text + chunk).slice(-65536) })
  async function wait(pattern) {
    for (let i=0; i<300; i++) {
      const match = text.match(pattern)
      if (match) {
        text = text.slice(match.index + match[0].length)
        return match
      }
      if (child.exitCode !== null) break
      await delay(10)
    }
    assert.fail(JSON.stringify({pattern:String(pattern), text, code:child.exitCode}))
  }
  function type(data) {
    for (const ch of data) child.stdin.write(Buffer.concat([Buffer.of(Buffer.byteLength(ch)),Buffer.from(ch)]))
  }
  child.stdin.write(handshake)
  return {child, wait, type, exited}
}

test('real PTY runs only typed commands, resizes, edits, interrupts, exits and hides Studio state', async t => {
  const f = project(t)
  const rc = f.write('.bashrc', 'touch STARTUP\n', f.env.HOME)
  f.write('.bash_profile', 'touch PROFILE\n', f.env.HOME)
  Object.assign(f.env, {ENV:rc,BASH_ENV:rc,PROMPT_COMMAND:'touch PROMPT',BS_KEY:key})
  const {child, wait, type, exited} = terminal(t,f)
  await wait(/\$ /)
  assert.deepEqual(fs.readdirSync(f.project), [])
  child.stdin.write(Buffer.of(0,0))
  await delay(20)
  child.stdin.write(Buffer.of(111,0,33))
  type('stty size\r')
  await wait(/\r\n33 111\r\n/)
  type('pwd\r')
  assert.equal((await wait(/\r\n(\/[^\r\n]+)\r\n/))[1], f.project)
  type('test -t 0 && test -t 1 && test -t 2 && echo "pty:$BS_KEY:$BS_SESSION"\r')
  await wait(/\r\npty::\r\n/)
  type('echo oX\x7fk\r')
  await wait(/\r\nok\r\n/)
  type('sleep 20\r')
  await wait(/sleep 20\r\n/)
  await delay(80)
  type('\x03')
  await wait(/\$ /)
  type('echo interrupted\r')
  await wait(/\r\ninterrupted\r\n/)
  type('exit\r')
  assert.deepEqual(await exited, [0,null])
})

test('terminal fails closed on malformed and partial frames', async t => {
  const f = project(t)
  for (const bytes of [[33], [0,0,0,0,20], [0,0,80,1,0], [4,65]]) {
    const {child,wait,exited} = terminal(t,f)
    await wait(/\$ /)
    child.stdin.end(Buffer.from(bytes))
    assert.deepEqual(await exited,[1,null])
  }
})

test('closing stdin and replacing the active project both stop shell and foreground process', async t => {
  const f = project(t)
  for (const change of [false,true]) {
    const {child, wait, type, exited} = terminal(t,f)
    await wait(/\$ /)
    type('echo shell=$$; sh -c \'echo job=$$; exec sleep 30\'\r')
    const [,shell,job] = await wait(/\r\nshell=(\d+)\r\njob=(\d+)\r\n/)
    if (change) fs.writeFileSync(f.identity, JSON.stringify({key:'other',root:f.project}))
    else child.stdin.end()
    assert.deepEqual(await exited,[0,null])
    for (const id of [shell, job]) {
      assert.throws(() => process.kill(Number(id), 0), {code:'ESRCH'})
    }
  }
})

async function dock(page) {
  await page.route('http://studio.test/terminal.js', route =>
    route.fulfill({contentType:'text/javascript',path:path.join(app, 'web/terminal.js')}))
  await page.addStyleTag({path:path.join(app, 'web/terminal.css')})
  await page.evaluate(async () => {
    const {createTerminal} = await import('/terminal.js')
    const node = (tag,text='',cls='') => {
      const element = document.createElement(tag)
      element.textContent = text
      element.className = cls
      return element
    }
    const button = (text,fn) => Object.assign(node('button',text), {onclick:fn})
    const project = {key:window.projectKey || 'one', root:'/Project'}
    window.calls = []
    window.readers = {}
    window.bloodroid = {
      platform:window.platform || 'linux',
      async terminalStart(args) {
        calls.push(['start',args])
        if (window.defer) return new Promise(resolve => { window.resume = resolve })
        return calls.length
      },
      async terminalResize(...args) { calls.push(['size',...args]) },
      async terminalRead(id) { return new Promise(resolve => { readers[id] = resolve }) },
      async terminalWrite(...args) { calls.push(['key',...args]) },
      async terminalStop(id) { calls.push(['stop',id]) }
    }
    window.dock = createTerminal({node,button,warn:err=>{throw err},getProject:()=>project})
    dock.mount(document.querySelector('#root'))
    window.change = () => { project.key = 'two'; dock.reset() }
  })
}

browserSuite('Terminal dock', browserTest => {
  browserTest('launch and input require trusted actions, text cannot inject navigation or clipboard commands', async page => {
    await dock(page)
    await page.evaluate(() => document.querySelector('button').click())
    assert.deepEqual(await page.evaluate(() => calls),[])
    await page.click('text=Open terminal')
    await page.waitForFunction(() => readers[1] && calls.some(([op])=>op==='size'))
    assert.deepEqual(await page.evaluate(() => calls[0]),['start',{key:'one'}])
    await page.evaluate(() => {
      const view = document.querySelector('pre')
      view.dispatchEvent(new KeyboardEvent('keydown',{key:'x'}))
      for (const type of ['paste','drop']) {
        if (view.dispatchEvent(new Event(type,{bubbles:true,cancelable:true}))) throw Error(type)
      }
      readers[1]('abc\rOK \x1b]52;c;clipboard\x07\x1b]8;;https://example.test/\x1b\\<img src=x>\r\n$ ')
    })
    await page.waitForFunction(() => document.querySelector('pre').textContent.includes('<img'))
    assert.equal(await page.locator('pre a,pre img').count(),0)
    assert.doesNotMatch(await page.textContent('pre'),/clipboard|example/)
    await page.keyboard.press('Control+v')
    await page.keyboard.press('Shift+Insert')
    await page.keyboard.press('Control+c')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key')),
      [['key',1,'\x03'],['key',1,'\x1b[A'],['key',1,'\r']])
    await page.evaluate(() => {
      calls.length = 0
      document.querySelector('#root').style.width = '330px'
    })
    await page.waitForFunction(() => calls.some(([op])=>op==='size'))
    await page.click('text=Close terminal')
    assert.deepEqual(await page.evaluate(() => calls.at(-1)),['stop',1])
  })

  browserTest('POSIX terminal sends Shift+Tab and printable Alt keys, with F6 leaving focus safely', async page => {
    await dock(page)
    await page.click('text=Open terminal')
    await page.waitForFunction(() => readers[1] && calls.some(([op])=>op==='size'))
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Alt+x')
    await page.keyboard.press('Alt+Shift+X')
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'PRE')
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key')),
      [['key',1,'\x1b[Z'],['key',1,'\x1bx'],['key',1,'\x1bX']])
    await page.evaluate(() => {
      document.querySelector('pre').dispatchEvent(new KeyboardEvent('keydown',{key:'F6'}))
    })
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'PRE')
    await page.keyboard.press('Control+v')
    await page.keyboard.press('Shift+Insert')
    await page.keyboard.press('Control+Alt+v')
    await page.keyboard.press('F6')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Close terminal')
    await page.keyboard.press('x')
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key')),
      [['key',1,'\x1b[Z'],['key',1,'\x1bx'],['key',1,'\x1bX']])
    await page.click('pre')
    await page.keyboard.press('Control+c')
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key').at(-1)),['key',1,'\x03'])
    await page.click('text=Close terminal')
    assert.deepEqual(await page.evaluate(() => calls.at(-1)),['stop',1])
  })

  browserTest('Windows retains its prior Shift+Tab focus escape and blocked Alt behavior', async page => {
    await page.evaluate(() => { window.platform = 'win32' })
    await dock(page)
    await page.click('text=Open terminal')
    await page.waitForFunction(() => readers[1] && calls.some(([op])=>op==='size'))
    await page.keyboard.press('Alt+x')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Close terminal')
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key')),[])
    await page.click('text=Close terminal')
  })

  browserTest('stale confirmation and stale output never reach a new project', async page => {
    await dock(page)
    await page.evaluate(() => { window.defer = true })
    await page.click('text=Open terminal')
    await page.evaluate(() => { change(); window.defer = false; resume(88) })
    assert.deepEqual(await page.evaluate(() => calls.at(-1)),['stop',88])
    await page.click('text=Open terminal')
    await page.waitForFunction(() => readers[3])
    await page.evaluate(() => { change(); readers[3]('secret'); calls.length = 0 })
    await page.click('text=Open terminal')
    await page.keyboard.press('a')
    assert.doesNotMatch(await page.textContent('pre'),/secret/)
    assert.deepEqual(await page.evaluate(() => calls.filter(([op])=>op==='key')),[['key',1,'a']])
  })

  browserTest('dock talks to the Electron transport and real shell with isolated session IDs', async (page,t) => {
    const {createTerminal} = require(path.join(app,'electron/terminal.cjs'))
    const f = project(t)
    const host = createTerminal(app,f.env)
    t.after(() => host.stop())
    let active, closed
    await page.exposeFunction('start', async args => active = await host.start(args, async k => k === key))
    await page.exposeFunction('stop', async id => { await host.stop(id); closed = id })
    for (const method of ['read','write','resize']) await page.exposeFunction(method, host[method])
    await page.evaluate(k => { window.projectKey = k }, key)
    await dock(page)
    await page.evaluate(() => Object.assign(window.bloodroid,{
      terminalStart:window.start, terminalRead:window.read, terminalStop:window.stop,
      terminalResize:window.resize, terminalWrite:window.write
    }))
    const view = page.locator('.local-terminal pre')
    await page.click('text=Open terminal')
    await view.getByText('$').first().waitFor()
    const first = active
    // Read the exact key bytes from the real PTY with echo and canonical input off.
    await page.keyboard.type('old=$(stty -g); stty -icanon -echo; printf "\\nKEY_READY\\n"; dd bs=1 count=5 2>/dev/null | od -An -tx1; stty "$old"')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('pre').textContent.includes('\nKEY_READY\n'))
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Alt+x')
    await page.waitForFunction(() => /1b 5b 5a 1b 78/.test(document.querySelector('pre').textContent))
    await page.keyboard.type('echo $((23+19))')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('pre').textContent.includes('\n42\n'))
    await page.keyboard.type('sleep 20')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('pre').textContent.includes('sleep 20\n'))
    await delay(80)
    await page.keyboard.press('Control+c')
    await page.keyboard.type('echo $((99+2))')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('pre').textContent.includes('\n101\n'))
    await page.click('text=Close terminal')
    await page.click('text=Open terminal')
    await view.getByText('$').first().waitFor()
    assert.equal(closed,first)
    assert.notEqual(active,first)
    await assert.rejects(host.write(first,'x'),/disconnected/i)
    await assert.rejects(host.read(first),/disconnected/i)
    await assert.rejects(host.resize(first,80,24),/disconnected/i)
    await page.click('text=Close terminal')
  })
})

test('typing exit cannot leave a background job holding the PTY', async t => {
  const f = project(t)
  const {type,wait,exited} = terminal(t,f)
  await wait(/\$ /)
  type('sleep 30 & echo pid=$!; exit\r')
  const [,pid] = await wait(/\r\npid=(\d+)\r\n/)
  assert.deepEqual(await exited,[0,null])
  for (let i=0; i<100; i++) {
    try { process.kill(+pid, 0) } catch (e) {
      assert.equal(e.code,'ESRCH')
      return
    }
    await delay(10)
  }
  assert.fail('background job survived')
})

test('stdin closure interrupts output even when the reader is stalled', async t => {
  const f = project(t)
  const {child,type,wait,exited} = terminal(t,f)
  await wait(/\$ /)
  child.stdout.pause()
  type('yes\r')
  await delay(150)
  child.stdin.end()
  // Node waits for stdio streams to close, so inspect process exit first.
  for (let i=0; child.exitCode === null && i<150; i++) await delay(10)
  child.stdout.resume()
  assert.equal(child.exitCode,0)
  assert.deepEqual(await exited,[0,null])
})
