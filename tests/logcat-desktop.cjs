// Explicit live run of the Logcat panel: Electron, the native worker and a
// real device or emulator. Not part of npm test.
//
//   BS_LOGCAT_SERIAL=emulator-5554 BS_SCREENSHOTS=/tmp/shots node --test tests/logcat-desktop.cjs
//
// adb must reach the device (ANDROID_ADB_SERVER_PORT is honoured). On
// headless Linux run it under xvfb-run and set BLOODROID_TEST_NO_SANDBOX=1.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {test} = require('node:test')
const {spawn, spawnSync} = require('node:child_process')
const {once} = require('node:events')
const {setTimeout:delay} = require('node:timers/promises')
const {app, session} = require('./session.cjs')

const serial = process.env.BS_LOGCAT_SERIAL
const shots = process.env.BS_SCREENSHOTS
const adbPath = process.env.BS_LOGCAT_ADB || 'adb'

function adb(...args) {
  const r = spawnSync(adbPath, ['-s', serial, ...args], {encoding:'utf8', timeout:30000})
  assert.equal(r.status, 0, 'adb ' + args.join(' ') + ': ' + r.stderr)
  return r.stdout
}
const running = pattern => spawnSync('pgrep', ['-af', pattern], {encoding:'utf8'}).stdout.split('\n').filter(Boolean)
function usage(pid) {
  const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8').split(') ')[1].split(' ')
  const rss = /VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8'))
  return {ticks:Number(stat[11]) + Number(stat[12]), rssKiB:Number(rss[1])}
}

test('Logcat panel on a device', {skip:serial ? false : 'Set BS_LOGCAT_SERIAL to a connected device'}, async t => {
  const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
  // The project claims the Settings app, so "package:mine" has a real process to follow.
  const f = session(t)
  f.create({package:'com.android.settings'})
  const source = 'app/src/main/java/com/android/settings/MainActivity.java'
  assert.ok(f.read(source).split('\n').length >= 12)
  const args = ['--remote-debugging-port=0', '--user-data-dir=' + path.join(f.dir, 'profile')]
  if (process.env.BLOODROID_TEST_NO_SANDBOX === '1') args.push('--no-sandbox')
  args.push(app, '--project', f.project)
  const env = {...process.env, ...f.env, PATH:path.dirname(path.resolve(adbPath)) + path.delimiter + f.env.PATH}
  for (const key of ['BS_APP', 'BS_BIN', 'BS_DATA', 'BS_SESSION', 'BS_PROJECT', 'BS_KEY', 'ELECTRON_RUN_AS_NODE']) delete env[key]
  const child = spawn(process.env.BLOODROID_ELECTRON || require('electron'), args, {cwd:f.dir, env, stdio:['ignore', 'ignore', 'pipe']})
  const closed = once(child, 'close')
  let log = ''
  child.stderr.on('data', data => { log = (log + data).slice(-16384) })
  let browser
  t.after(async () => {
    await browser?.close().catch(() => {})
    child.kill()
    await closed
  })
  let endpoint
  for (let i = 0; i < 400 && child.exitCode == null && !endpoint; i++) {
    endpoint = log.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1]
    await delay(50)
  }
  assert.ok(endpoint, 'Missing Electron debugging endpoint\n' + log)
  browser = await chromium.connectOverCDP(endpoint, {timeout:15000})
  const context = browser.contexts()[0]
  const page = context.pages()[0] || await context.waitForEvent('page', {timeout:15000})
  page.setDefaultTimeout(20000)
  // Keep the crash header and its frames in view on headless displays.
  await page.setViewportSize({width:1500, height:1200})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const shot = async name => { if (shots) await page.screenshot({path:path.join(shots, name + '.png'), animations:'disabled'}) }
  const state = () => page.textContent('.lc-state')
  const rows = () => page.$$eval('.lc-row:not([hidden])', list => list.map(r => [...r.children].map(c => c.textContent)))
  const filter = async query => {
    await page.fill('.lc-bar input[type=search]', query)
    await page.press('.lc-bar input[type=search]', 'Enter')
  }
  const worker = () => running('[b]uild/logcat stream ' + serial).map(line => Number(line.split(' ')[0]))
  try {
    await page.waitForURL('app://studio/index.html')
    await page.waitForFunction(serial => [...document.querySelectorAll('#device option')].some(o => o.value === serial), serial)
    await page.selectOption('#device', serial)
    // Nothing reads the device before the panel is opened.
    assert.deepEqual(worker(), [])
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => /logcat/.test(r.name))), false)
    await page.click('[data-tool=Logcat]')
    await page.waitForSelector('.lc-row:not([hidden])')
    await page.waitForFunction(() => /\d+ entries/.test(document.querySelector('.lc-state').textContent))
    assert.equal(worker().length, 1)
    await shot('logcat-1-live')

    adb('shell', 'log -p w -t Orbit "slow frame: 48 ms"')
    adb('shell', 'log -p e -t Orbit "$(printf \'java.lang.IllegalStateException: boom\\n\\tat com.android.settings.MainActivity.onCreate(MainActivity.java:12)\\n\\tat android.app.Activity.performCreate(Activity.java:7136)\')"')
    await filter('tag:Orbit')
    await page.waitForFunction(() => document.querySelectorAll('.lc-row:not([hidden])').length === 4)
    const orbit = await rows()
    assert.deepEqual(orbit.map(r => r[5]), ['slow frame: 48 ms', 'java.lang.IllegalStateException: boom',
      '\tat com.android.settings.MainActivity.onCreate(MainActivity.java:12)', '\tat android.app.Activity.performCreate(Activity.java:7136)'])
    assert.deepEqual([orbit[0][2], orbit[0][4], orbit[1][4]], ['Orbit', 'W', 'E'])
    assert.match(await state(), /^2 of \d+ entries/)
    await shot('logcat-2-filter')
    await filter('tag:Orbit level:error')
    await page.waitForFunction(() => document.querySelectorAll('.lc-row:not([hidden])').length === 3)
    // Only the frame in this project is a link, and it opens the editor there.
    // Recycled rows can still contain a link from the previous filter.
    const frames = page.locator('.lc-row:not([hidden]) .lc-frame')
    assert.deepEqual(await frames.allTextContents(), ['MainActivity.java:12'])
    await frames.click()
    await page.waitForSelector('#tabs :text("MainActivity.java")')
    await shot('logcat-3-stack-frame-opened')

    // A real crash, then the app again under a new PID.
    adb('shell', 'am start -W -a android.settings.SETTINGS')
    const first = adb('shell', 'pidof com.android.settings').trim()
    adb('shell', 'log -t Orbit "settings pid ' + first + '"')
    adb('shell', 'am crash com.android.settings')
    await filter('is:crash')
    await page.waitForFunction(() => [...document.querySelectorAll('.lc-row.lc-crash:not([hidden])')]
      .some(row => row.textContent.includes('FATAL EXCEPTION')), null, {timeout:20_000})
    assert.match(await state(), /crash/)
    assert.ok((await rows()).some(r => /FATAL EXCEPTION/.test(r[5])))
    await page.getByRole('button', {name:'↑ Crash'}).click()
    await page.waitForSelector('.lc-row.lc-crash.lc-selected')
    await page.click('.lc-row.lc-crash.lc-selected .lc-time')
    await page.waitForSelector('.lc-detail:not([hidden])')
    assert.match(await page.textContent('.lc-detail-text'), /FATAL EXCEPTION[\s\S]*\n\tat /)
    await shot('logcat-4-crash')
    await page.getByRole('button', {name:'Close', exact:true}).click()
    await delay(1500)
    adb('shell', 'am start -W -a android.settings.SETTINGS')
    let second = ''
    for (let i = 0; i < 40 && (!second || second === first); i++) { await delay(250); second = spawnSync(adbPath, ['-s', serial, 'shell', 'pidof com.android.settings'], {encoding:'utf8'}).stdout.trim() }
    assert.ok(second && second !== first, 'Settings did not restart')
    await filter('package:mine')
    await page.waitForFunction(() => /mine = com\.android\.settings/.test(document.querySelector('.lc-state').textContent))
    // Rows of both processes of the app, and of no other.
    await page.$eval('.lc-view', view => { view.scrollTop = 0 })
    await page.waitForFunction(first => [...document.querySelectorAll('.lc-row:not([hidden]) .lc-ids')].some(el => el.textContent.startsWith(first + '-')), first)
    const top = await rows()
    await page.getByRole('button', {name:'Follow'}).click()
    await page.waitForFunction(second => [...document.querySelectorAll('.lc-row:not([hidden]) .lc-ids')].some(el => el.textContent.startsWith(second + '-')), second)
    const bottom = await rows()
    for (const r of [...top, ...bottom]) if (r[1]) assert.ok(r[1].startsWith(first + '-') || r[1].startsWith(second + '-'), r.join(' | '))
    assert.ok([...top, ...bottom].filter(r => r[3]).every(r => r[3].startsWith('com.android.settings')))
    await shot('logcat-5-package-mine')

    // The whole log again: one screen of elements whatever its length.
    await filter('')
    await page.waitForFunction(() => /^\d+ entries/.test(document.querySelector('.lc-state').textContent))
    const total = Number((await state()).match(/^(\d+) entries/)[1])
    const drawn = await page.$$eval('.lc-row', list => list.length)
    assert.ok(total > 200 && drawn < 60, total + ' entries, ' + drawn + ' rows')
    const [pid] = worker()
    const busy = usage(pid)
    t.diagnostic('entries ' + total + ', row elements ' + drawn + ', worker RSS ' + busy.rssKiB + ' KiB')

    // Paused: adb is gone and the worker does nothing.
    const reading = () => running('[l]ogcat -v long').filter(line => line.includes(serial))
    assert.equal(reading().length, 1)
    await page.getByRole('button', {name:'Pause'}).click()
    await page.getByRole('button', {name:'Resume'}).waitFor()
    await delay(300)
    assert.deepEqual(reading(), [])
    const before = usage(pid).ticks
    await delay(3000)
    const idle = usage(pid)
    assert.equal(idle.ticks, before)
    t.diagnostic('paused for 3 s: 0 CPU ticks, worker RSS ' + idle.rssKiB + ' KiB')
    await shot('logcat-6-paused')
    adb('shell', 'log -t Orbit "written while paused"')
    await page.getByRole('button', {name:'Resume'}).click()
    await filter('tag:Orbit message:paused')
    await page.waitForFunction(() => document.querySelectorAll('.lc-row:not([hidden])').length === 1)
    assert.equal((await rows())[0][5], 'written while paused')

    // Another tool: the stream and its adb are gone.
    await page.click('[data-tool=Devices]')
    for (let i = 0; i < 40 && (worker().length || reading().length); i++) await delay(50)
    assert.deepEqual([worker(), reading()], [[], []])
    await page.click('[data-tool=Logcat]')
    await page.waitForSelector('.lc-row:not([hidden])')
    assert.equal(worker().length, 1)
    assert.equal(await page.inputValue('.lc-bar input[type=search]'), 'tag:Orbit message:paused')
    await shot('logcat-7-reopened')
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('logcat-failure').catch(() => {})
    console.error(log.slice(-1500))
    throw error
  }
})
