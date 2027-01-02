// The Tests panel against a model of native/tester.blood: selection, results,
// rerunning failures, Android Lint and what happens on a project switch.
const assert = require('node:assert/strict')
const path = require('node:path')
const {browserSuite} = require('./browser.cjs')
const {app} = require('./session.cjs')

async function launch(page, trusted = true) {
  await page.route('http://workspace.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
    return route.fulfill({path:path.join(app,'web',file)})
  })
  await page.addInitScript(() => {
    const files = ['app/src/main/java/fx/Sum.java','app/src/test/java/fx/SumTest.java']
    const project = {name:'First',key:'first',root:'/First',files}
    const t = window.model = {project, calls:[], runs:[], events:[], active:false, modules:[
      {path:':app', android:true, test:[{file:files[1], classes:[{class:'fx.SumTest', line:4, tests:[
        {name:'adds',line:5},{name:'fails',line:6},{name:'each',line:7}]}]}],
       androidTest:[{file:'app/src/androidTest/java/fx/ScreenTest.java', classes:[{class:'fx.ScreenTest', line:3, tests:[{name:'opens',line:4}]}]}]},
      {path:':core', android:false, test:[], androidTest:[]}]}
    t.end = (type,name,status,more = {}) => t.events.push({t:'end',class:type,name,status,ms:'3',message:'',trace:'',...more})
    t.finish = () => { t.active = false }
    window.bloodroid = {platform:'linux', async request(op, args) {
      t.calls.push(op)
      switch (op) {
        case 'info': case 'refresh': return t.project
        case 'open': return t.project = {...project,name:'Other',key:'other',root:'/Other'}
        case 'read': return {text:'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\n',revision:'r'}
        case 'analyze': case 'index': return {tokens:[],diagnostics:[],symbols:[]}
        case 'devices': return {devices:window.phone ? [{serial:'phone',state:'device',model:'Pixel'}] : [],avds:[],errors:[],virtual:{state:'stopped'}}
        case 'model': return {state:'native',projects:[],native:0,summary:''}
        case 'testList': return {ok:true,modules:t.modules}
        case 'testRun':
          if (window.refuse) throw Error(window.refuse)
          t.runs.push(args); t.events = []; t.active = true; return {ok:true}
        case 'testStop': t.events.push({t:'stopped'}); t.active = false; return {ok:true}
        case 'testState': {
          const events = t.events.slice(args.from)
          return {events,next:t.events.length,active:t.active,more:false}
        }
        default: return {ok:true}
      }
    }}
  })
  await page.goto('http://workspace.test/index.html')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ready')
  await page.click('[data-tool=Tests]')
  await page.waitForSelector('.tp-test')
  if (!trusted) return
  await page.click('text=Run all')
  await page.click('#submit')
  await page.waitForFunction(() => model.runs.length === 1)
}
const text = (page, selector) => page.$$eval(selector, all => all.map(e => e.querySelector('.tp-name')?.textContent ?? e.textContent))
const marks = page => page.$$eval('.tp-row', all => Object.fromEntries(all.map(e => [e.querySelector('.tp-name').textContent, e.className.match(/tp-(passed|failed|skipped|running)/)?.[1] || ''])))
async function results(page) {
  await page.evaluate(() => {
    model.end('fx.SumTest','adds','passed')
    model.end('fx.SumTest','fails','failed',{message:'expected 4',trace:'java.lang.AssertionError: expected 4\n\tat app//org.junit.Assert.fail(Assert.java:89)\n\tat fx.SumTest.fails(SumTest.java:6)'})
    model.end('fx.SumTest','each[1]','passed')
    model.end('fx.SumTest','each[2]','failed',{message:'boom'})
    model.finish()
  })
  await page.waitForFunction(() => /failed/.test(document.querySelector('.tp-state').textContent) && !document.querySelector('.tp-bar .primary').disabled)
}

browserSuite('Tests panel', browserTest => {
  browserTest('nothing runs before the project is trusted, and nothing loads before the panel opens', async page => {
    await launch(page, false)
    assert.deepEqual(await text(page,'.tp-row'), ['app/src/test/java/fx/SumTest.java','SumTest','adds','fails','each'])
    await page.click('text=Run all')
    await page.waitForSelector('#dialog[open]')
    assert.equal(await page.evaluate(() => model.runs.length), 0)
    await page.click('#cancel')
    assert.equal(await page.evaluate(() => model.runs.length), 0)
    // No timer asks for news while nothing runs.
    await page.waitForTimeout(900)
    assert.deepEqual(await page.evaluate(() => model.calls.filter(c => c.startsWith('test'))), ['testList'])
  })

  browserTest('results land on their tests, and a failure opens its source line', async page => {
    await launch(page)
    assert.deepEqual(await page.evaluate(() => model.runs[0]), {key:'first',set:'test',module:':app',serial:'',trust:true,classes:[],methods:[]})
    await results(page)
    assert.deepEqual(await marks(page), {'app/src/test/java/fx/SumTest.java':'',SumTest:'failed',adds:'passed',fails:'failed',each:'passed','↳ each[1]':'passed','↳ each[2]':'failed'})
    assert.match(await page.textContent('.tp-state'), /^2 failed · 2 passed/)
    assert.match(await page.textContent('.tp-detail'), /expected 4/)
    // Only frames of the project are links.
    assert.deepEqual(await page.$$eval('.tp-frame',links => links.map(a => a.textContent)),['SumTest.java:6'])
    await page.click('.tp-frame:has-text("SumTest.java:6")')
    await page.waitForFunction(() => document.querySelector('#position').textContent.startsWith('6 :'))
  })

  browserTest('a class, a method or only the failures run again and other results stay', async page => {
    await launch(page)
    await results(page)
    await page.click('text=Rerun failed')
    await page.waitForFunction(() => model.runs.length === 2)
    assert.deepEqual(await page.evaluate(() => [model.runs[1].classes,model.runs[1].methods]), [[],['fx.SumTest#fails','fx.SumTest#each']])
    await page.evaluate(() => { model.end('fx.SumTest','fails','passed'); model.finish() })
    await page.waitForFunction(() => document.querySelector('.tp-state').textContent.startsWith('2 passed'))
    assert.equal((await marks(page)).adds, 'passed')
    const play = async name => { await page.hover(`.tp-row:has(.tp-name:text-is("${name}"))`); await page.click(`.tp-row:has(.tp-name:text-is("${name}")) button`) }
    await play('adds')
    await page.waitForFunction(() => model.runs.length === 3)
    assert.deepEqual(await page.evaluate(() => model.runs[2].methods), ['fx.SumTest#adds'])
    await page.evaluate(() => model.finish())
    await page.waitForFunction(() => !document.querySelector('.tp-bar .primary').disabled)
    await play('SumTest')
    await page.waitForFunction(() => model.runs.length === 4)
    assert.deepEqual(await page.evaluate(() => [model.runs[3].classes,model.runs[3].methods]), [['fx.SumTest'],[]])
  })

  browserTest('stop ends the run, and a test cut off by a crash counts as failed', async page => {
    await launch(page)
    await page.evaluate(() => model.events.push({t:'start',class:'fx.SumTest',name:'adds'}))
    await page.waitForSelector('.tp-running')
    await page.click('.tp-bar >> text=Stop')
    await page.waitForFunction(() => /stopped/.test(document.querySelector('.tp-state').textContent))
    assert.equal((await marks(page)).adds, '')
    await page.click('text=Run all')
    await page.waitForFunction(() => model.runs.length === 2)
    await page.evaluate(() => { model.events.push({t:'start',class:'fx.SumTest',name:'adds'},{t:'error',text:'The test JVM was killed'}); model.finish() })
    await page.waitForFunction(() => /broke off/.test(document.querySelector('.tp-state').textContent))
    assert.equal((await marks(page)).adds, 'failed')
  })

  browserTest('device tests need a device, and a refused run can be tried again', async page => {
    await launch(page)
    await results(page)
    await page.selectOption('[aria-label="Kind of tests"]','androidTest')
    await page.waitForFunction(() => document.querySelector('.tp-test .tp-name')?.textContent === 'opens')
    await page.click('text=Run all')
    await page.waitForFunction(() => !document.querySelector('#toast').hidden)
    assert.equal(await page.evaluate(() => model.runs.length), 1)
    await page.evaluate(() => { window.phone = true; window.refuse = 'Wait for setup to finish' })
    await page.click('[data-tool=Devices]')
    await page.waitForFunction(() => document.querySelector('#device').value === 'phone')
    await page.click('[data-tool=Tests]')
    await page.waitForSelector('.tp-test')
    await page.click('text=Run all')
    await page.waitForFunction(() => /Wait for setup/.test(document.querySelector('#toast').textContent))
    await page.evaluate(() => { window.refuse = '' })
    await page.click('text=Run all')
    await page.waitForFunction(() => model.runs.length === 2)
    assert.deepEqual(await page.evaluate(() => [model.runs[1].set,model.runs[1].serial]), ['androidTest','phone'])
  })

  browserTest('Android Lint marks the editor and the Problems list until the file changes', async page => {
    await launch(page)
    await results(page)
    await page.click('text=Run Android Lint')
    await page.waitForFunction(() => model.runs.length === 2)
    assert.equal(await page.evaluate(() => model.runs[1].set), 'lint')
    await page.evaluate(() => {
      model.events.push({t:'issue',id:'NewApi',severity:'Error',message:'Needs API 34',file:'app/src/main/java/fx/Sum.java',line:2,column:1})
      model.finish()
    })
    await page.waitForFunction(() => /1 lint problem/.test(document.querySelector('.tp-state').textContent))
    // An incomplete analysis must leave the last successful report in place.
    await page.click('text=Run Android Lint')
    await page.waitForFunction(() => model.runs.length === 3)
    await page.evaluate(() => {
      model.events.push({t:'error',text:'Android Lint could not finish analysis.'})
      model.finish()
    })
    await page.waitForFunction(() => /Lint could not run/.test(document.querySelector('.tp-state').textContent))
    await page.click('[data-tool=Problems]')
    assert.match(await page.textContent('#output'), /Needs API 34 \[NewApi\]/)
    await page.click('#output .hit')
    await page.waitForFunction(() => document.querySelector('#crumbs').textContent.includes('Sum.java'))
    await page.waitForFunction(() => document.querySelector('.bs-error'))
    await page.keyboard.type('x')
    await page.waitForFunction(() => !document.querySelector('#output').textContent.includes('NewApi'))
    await page.waitForFunction(() => !document.querySelector('.bs-error'))
  })

  browserTest('another project starts with an empty panel', async page => {
    await launch(page)
    await page.click('#project')
    await page.click('#openProject')
    await page.fill('#fields input','/Other')
    await page.click('#submit')
    await page.waitForFunction(() => document.querySelector('#projectName').textContent === 'Other')
    const calls = await page.evaluate(() => model.calls.length)
    await page.waitForTimeout(700)
    assert.equal(await page.evaluate(from => model.calls.slice(from).filter(c => c === 'testState').length, calls), 0)
    await page.click('[data-tool=Tests]')
    await page.waitForSelector('.tp-test')
    assert.equal(await page.textContent('.tp-state'), '')
  })
})
