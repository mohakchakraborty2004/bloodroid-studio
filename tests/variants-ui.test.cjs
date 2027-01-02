// The build variant picker: what it offers, what it sends and what it keeps.
const assert = require('node:assert/strict')
const path = require('node:path')
const {browserSuite} = require('./browser.cjs')
const {app} = require('./session.cjs')

const list = [['freePlayDebug','debug',true,false],['freePlayRelease','release',false,true],['paidPlayRelease','release',false,true]]
  .map(([name,buildType,debuggable,minified]) => ({name,buildType,flavors:'',debuggable,minified}))

async function launch(page, variants) {
  await page.route('http://workspace.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
    return route.fulfill({path:path.join(app,'web',file)})
  })
  await page.addInitScript(variants => {
    window.executed = []
    window.bloodroid = {platform:'linux', async request(op, args) {
      switch (op) {
        case 'info':
        case 'refresh': return {name:'First',key:'first',root:'/First',files:['a.java']}
        case 'read': return {text:'original\n',revision:'initial'}
        case 'analyze':
        case 'index': return {tokens:[],diagnostics:[],symbols:[]}
        case 'devices': return {devices:[{serial:'phone',state:'device',name:'Phone'}],avds:[],errors:[],virtual:{state:'stopped'}}
        case 'model': return {ok:true,state:'native',projects:[],variants}
        case 'execute': executed.push(args); return {ok:true,log:'done',apk:'/out.apk'}
        default: throw Error('Unexpected request '+op)
      }
    }}
  }, variants)
  await page.goto('http://workspace.test/index.html')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ready')
}
const trust = async page => { await page.click('#submit'); await page.waitForFunction(() => executed.length > 0) }

browserSuite('Build variants', browserTest => {
  browserTest('the chosen variant is built, bundled and remembered', async page => {
    await launch(page, {module:':app',default:'freePlayDebug',list})
    await page.waitForSelector('#variantBox:not([hidden])')
    assert.deepEqual(await page.locator('#variant option').allTextContents(), list.map(v => v.name))
    assert.equal(await page.inputValue('#variant'), 'freePlayDebug')
    // The default variant sends nothing, so plain builds stay what they were.
    await page.click('button[data-action=build]')
    await trust(page)
    assert.equal(await page.evaluate(() => 'variant' in executed[0] || 'bundle' in executed[0]), false)
    await page.selectOption('#variant', 'paidPlayRelease')
    await page.click('button[data-action=build]')
    await page.waitForFunction(() => executed.length === 2)
    await page.getByRole('button',{name:'Build App Bundle'}).click()
    await page.waitForFunction(() => executed.length === 3)
    assert.deepEqual(await page.evaluate(() => executed.slice(1).map(e => [e.action,e.variant,e.bundle])),
      [['build','paidPlayRelease',undefined],['build','paidPlayRelease',true]].map(row => row.map(v => v)))
    await page.reload()
    await page.waitForSelector('#variantBox:not([hidden])')
    assert.equal(await page.inputValue('#variant'), 'paidPlayRelease')
  })

  browserTest('a project with one variant shows no picker', async page => {
    await launch(page, {module:':app',default:'debug',list:list.slice(0,1)})
    await page.waitForFunction(() => document.querySelector('#variant').options.length === 1)
    assert.equal(await page.locator('#variantBox').isVisible(), false)
  })

  browserTest('a release variant is not debugged', async page => {
    await launch(page, {module:':app',default:'freePlayDebug',list})
    await page.waitForSelector('#variantBox:not([hidden])')
    await page.selectOption('#variant', 'freePlayRelease')
    await page.evaluate(() => document.querySelector('[data-action=debug]').click())
    await page.waitForFunction(() => document.body.innerText.includes('freePlayRelease cannot be debugged'))
    assert.equal(await page.evaluate(() => executed.length), 0)
  })
})
