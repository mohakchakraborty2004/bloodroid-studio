// The cloud phone controls in Devices with simulated replies. No account or network.
const assert = require('node:assert/strict')
const path = require('node:path')
const {browserSuite} = require('./browser.cjs')
const {app} = require('./session.cjs')

async function launch(page, platform = 'linux') {
  await page.route('http://ui.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
    return route.fulfill({path:path.join(app, 'web', file)})
  })
  await page.addInitScript(platform => {
    const info = {root:'/Orbit', name:'Orbit', key:'fixture', projects:'/Projects', files:['app/src/main/res/layout/home.xml']}
    const serial = '127.0.0.1:42387'
    window.calls = []
    window.inventory = {devices:[{serial:'phone', state:'device', model:'USB'}], avds:[], errors:[], virtual:{state:'stopped'}}
    window.replies = []
    window.bloodroid = {platform, async request(op, args) {
      calls.push({op, ...structuredClone(args)})
      switch (op) {
        case 'info': case 'refresh': return info
        case 'tools': case 'progress': return {active:false}
        case 'read': return {text:'<TextView text="Fixture"/>', revision:'1'}
        case 'analyze': return {tokens:[], diagnostics:[], symbols:[]}
        case 'index': return {symbols:[], diagnostics:[]}
        case 'devices': return structuredClone(inventory)
        case 'cloud': {
          await new Promise(done => { window.answer = done })
          const reply = replies.shift() || {ok:true}
          if (reply.ok === false) return reply
          const [usb] = inventory.devices
          if (args.action === 'start') Object.assign(inventory, {cloud:{state:'ready', serial}, devices:[usb, {serial, state:'device', model:'redroid14_x86_64'}]})
          if (args.action === 'stop') Object.assign(inventory, {cloud:{state:'stopped', serial:''}, devices:[usb]})
          if (args.action === 'remove') { delete inventory.cloud; inventory.devices = [usb] }
          return args.action === 'start' ? {ok:true, serial} : reply
        }
        default: throw Error('Unexpected fixture call ' + op)
      }
    }}
  }, platform)
  await page.goto('http://ui.test/index.html')
  await page.waitForSelector('.bp-screen')
  await page.click('#showDevices')
}

browserSuite('Cloud phone', browserTest => {
  for (const platform of ['linux', 'darwin']) browserTest(platform + ': ask for a key once, start, select, stop and remove', async page => {
    await launch(page, platform)
    const button = text => page.locator('#output').getByRole('button', {name:text, exact:true})
    const cloud = () => page.evaluate(() => calls.filter(c => c.op === 'cloud').map(({op, key, ...rest}) => rest))
    const answer = () => page.evaluate(() => answer())
    await button('Start cloud phone').click()
    // Nothing is sent before the user reads what it means and enters a key.
    assert.deepEqual(await cloud(), [])
    assert.match(await page.innerText('#fields'), /InstaBox, a separate company, under your own account/)
    assert.equal(await page.getAttribute('#fields input', 'type'), 'password')
    await page.fill('#fields input', ' ibk_secret0123456789 ')
    await page.evaluate(() => replies.push({ok:false, log:'InstaBox needs a card on your account first.'}))
    await page.click('#submit')
    await page.waitForSelector('#output :text("Starting Android 14")')
    assert.equal(await button('Start cloud phone').count(), 0)
    await answer()
    await page.waitForSelector('#output .red:text("needs a card")')
    await button('Start cloud phone').click()
    assert.equal(await page.inputValue('#fields input'), '')
    await page.fill('#fields input', 'ibk_secret0123456789')
    await page.click('#submit')
    await page.waitForSelector('#output :text("Starting Android 14")')
    await answer()
    await button('Stop cloud phone').waitFor()
    assert.equal(await page.inputValue('#device'), '127.0.0.1:42387')
    assert.equal(await page.locator('#device option:checked').textContent(), 'Android 14 · Cloud')
    assert.equal(await page.locator('#output .red').count(), 0)
    await button('Stop cloud phone').click()
    await page.waitForSelector('#output :text("Pausing")')
    await answer()
    // The key is saved, so the next start does not ask again.
    await button('Start cloud phone').click()
    await page.waitForSelector('#output :text("Starting Android 14")')
    await answer()
    await button('Stop cloud phone').click()
    await page.waitForSelector('#output :text("Pausing")')
    await answer()
    await button('Remove cloud phone').click()
    assert.match(await page.innerText('#fields'), /deletes the phone and its apps/)
    await page.click('#submit')
    await page.waitForSelector('#output :text("Removing")')
    await answer()
    await button('Start cloud phone').waitFor()
    assert.equal(await button('Remove cloud phone').count(), 0)
    const apiKey = 'ibk_secret0123456789'
    assert.deepEqual(await cloud(), [{action:'start', apiKey}, {action:'start', apiKey}, {action:'stop'}, {action:'start'}, {action:'stop'}, {action:'remove', confirm:true}])
  })
})
