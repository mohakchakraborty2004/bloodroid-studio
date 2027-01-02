// Simulate a pending Electron IPC reply while editing or switching projects.
const assert = require('node:assert/strict')
const path = require('node:path')
const {browserSuite} = require('./browser.cjs')
const {app} = require('./session.cjs')

async function launch(page, files = ['a.java','b.java']) {
  await page.route('http://workspace.test/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
    return route.fulfill({path:path.join(app,'web',file)})
  })
  await page.addInitScript(files => {
    let project = {name:'First',key:'first',root:'/First',files}
    window.writes = []
    window.modelReads = 0
    window.bloodroid = {platform:'linux', async request(op, args) {
      switch (op) {
        case 'open':
          project = {...project,name:'Other',key:'other',root:'/Other'}
          return project
        case 'info':
        case 'refresh': return project
        case 'read': return {text:'original\r\n',revision:'initial'}
        case 'analyze':
        case 'index': return {tokens:[],diagnostics:[],symbols:[]}
        case 'devices': return {devices:[],avds:[],errors:[],virtual:{state:'stopped'}}
        case 'model':
          window.modelReads++
          return {ok:true,state:'native',summary:'Read natively',native:1,projects:[]}
        case 'save':
          writes.push(args)
          if (writes.length === 1) await new Promise(resolve => { window.releaseSave = resolve })
          return {revision:String(writes.length)}
        default: throw Error('Unexpected request '+op)
      }
    }}
  }, files)
  await page.goto('http://workspace.test/index.html')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ready')
}

browserSuite('Workspace IPC', browserTest => {
  for (const [files, refresh] of [
    [['bloodforge.toml'], true],
    [['product.properties', 'bloodforge.toml'], true],
    [['catalog.json', 'bloodforge.toml'], true],
    [['catalog.json'], false],
  ]) {
    browserTest('model reads after saving ' + files.join(' alongside '), async page => {
      await launch(page, files)
      await page.waitForFunction(() => modelReads > 0)
      const before = await page.evaluate(() => modelReads)
      await page.keyboard.type('edit')
      await page.keyboard.press('Control+s')
      await page.waitForFunction(() => writes.length === 1)
      await page.evaluate(() => releaseSave())
      await page.waitForFunction(() => document.querySelector('#status').textContent === 'Saved')
      assert.equal(await page.evaluate(() => writes[0].path), files[0])
      assert.equal(await page.evaluate(() => modelReads), before + Number(refresh))
    })
  }

  browserTest('newer edits remain dirty and successive saves use the new revision', async page => {
    await launch(page)
    await page.keyboard.type('one')
    await page.keyboard.press('Control+s')
    await page.waitForFunction(() => writes.length === 1)
    await page.keyboard.type('two')
    await page.keyboard.press('Control+s')
    assert.equal(await page.textContent('#status'),'Unsaved changes')
    await page.evaluate(() => releaseSave())
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Saved')
    assert.deepEqual(await page.evaluate(() => writes.map(w => [w.revision,w.text])), [
      ['initial','oneoriginal\r\n'], ['1','onetwooriginal\r\n']
    ])
  })

  browserTest('save all cannot continue in the next project after a late reply', async page => {
    await launch(page)
    await page.keyboard.type('first')
    await page.locator('#list').getByText('b.java',{exact:true}).click()
    await page.waitForFunction(() => document.querySelector('#crumbs').textContent.includes('b.java'))
    await page.keyboard.type('second')
    await page.keyboard.press('Control+Shift+s')
    await page.waitForFunction(() => writes.length === 1)
    await page.click('#project')
    await page.click('#openProject')
    assert.match(await page.innerText('#fields'),/discard unsaved edits/)
    await page.fill('input[name=root]', '/Other')
    await page.click('#submit')
    await page.waitForFunction(() => document.title.startsWith('Other') && !document.querySelector('#dialog').open)
    await page.evaluate(() => releaseSave())
    assert.deepEqual(await page.evaluate(() => writes.map(w => [w.key,w.path])), [['first','a.java']])
    assert.equal(await page.textContent('#status'),'Ready')
  })

  browserTest('preview loads qualified resource directories', async page => {
    await page.route('http://workspace.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
      return route.fulfill({path:path.join(app,'web',file)})
    })
    await page.addInitScript(() => {
      const android = 'xmlns:android="http://schemas.android.com/apk/res/android"'
      const texts = {
        'app/src/main/res/layout/main.xml': `<LinearLayout ${android} android:layout_width="match_parent" android:layout_height="match_parent"><include layout="@layout/panel" /></LinearLayout>`,
        'app/src/main/res/layout-land/panel.xml': `<TextView ${android} android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="@string/title" android:textColor="@color/ink" android:background="@drawable/icon" />`,
        'app/src/main/res/values-night/strings.xml': '<resources><string name="title">Night title</string><color name="ink">#123456</color></resources>',
        'app/src/main/res/drawable-anydpi/icon.xml': `<shape ${android}><solid android:color="#abcdef" /></shape>`,
      }
      const project = {name:'Qualified',key:'qualified',root:'/Qualified',files:Object.keys(texts)}
      window.bloodroid = {platform:'linux', async request(op, args) {
        switch (op) {
          case 'info':
          case 'refresh': return project
          case 'read': return {text:texts[args.path],revision:'initial'}
          case 'analyze':
          case 'index': return {tokens:[],diagnostics:[],symbols:[]}
          case 'devices': return {devices:[],avds:[],errors:[],virtual:{state:'stopped'}}
          default: throw Error('Unexpected request '+op)
        }
      }}
    })
    await page.goto('http://workspace.test/index.html')
    await page.waitForFunction(() => document.querySelector('#preview').textContent.includes('Night title'))
    const view = page.locator('#preview [data-view=TextView]')
    assert.equal(await view.evaluate(el => el.style.color), 'rgb(18, 52, 86)')
    assert.equal(await view.evaluate(el => el.style.backgroundColor), 'rgb(171, 205, 239)')
  })

  browserTest('preview ranks base resources first and skips locale folders', async page => {
    await page.route('http://workspace.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
      return route.fulfill({path:path.join(app,'web',file)})
    })
    await page.addInitScript(() => {
      const android = 'xmlns:android="http://schemas.android.com/apk/res/android"'
      // res/ sits at the project root, as when a module's main folder is opened.
      const texts = {
        'res/layout/main.xml': `<TextView ${android} android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="@string/title" android:textColor="@color/ink" />`,
        'res/values-fr/strings.xml': '<resources><string name="title">Titre</string></resources>',
        'res/values-night/strings.xml': '<resources><string name="title">Night title</string><color name="ink">#123456</color></resources>',
        'res/values/strings.xml': '<resources><string name="title">Base title</string></resources>',
      }
      window.reads = []
      const project = {name:'Rooted',key:'rooted',root:'/Rooted',files:Object.keys(texts)}
      window.bloodroid = {platform:'linux', async request(op, args) {
        switch (op) {
          case 'info':
          case 'refresh': return project
          case 'read': reads.push(args.path); return {text:texts[args.path],revision:'initial'}
          case 'analyze':
          case 'index': return {tokens:[],diagnostics:[],symbols:[]}
          case 'devices': return {devices:[],avds:[],errors:[],virtual:{state:'stopped'}}
          default: throw Error('Unexpected request '+op)
        }
      }}
    })
    await page.goto('http://workspace.test/index.html')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ready')
    const view = page.locator('#preview [data-view=TextView]')
    assert.equal(await view.textContent(), 'Base title')
    assert.equal(await view.evaluate(el => el.style.color), 'rgb(18, 52, 86)')
    assert.ok(!(await page.evaluate(() => reads)).includes('res/values-fr/strings.xml'))
  })

  browserTest('refresh re-reads only resources whose stamp changed', async page => {
    await page.route('http://workspace.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!/^[\w.-]+\.(html|css|js|svg)$/.test(file)) return route.fallback()
      return route.fulfill({path:path.join(app,'web',file)})
    })
    await page.addInitScript(() => {
      const android = 'xmlns:android="http://schemas.android.com/apk/res/android"'
      window.texts = {
        'res/layout/main.xml': `<TextView ${android} android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="@string/title" />`,
        'res/values/strings.xml': '<resources><string name="title">Base</string></resources>',
        'res/values-night/strings.xml': '<resources><string name="night">Night</string></resources>',
      }
      window.stamps = Object.fromEntries(Object.keys(texts).map(p=>[p,'1']))
      window.reads = []
      const project = {name:'Cached',key:'cached',root:'/Cached',files:Object.keys(texts)}
      window.bloodroid = {platform:'linux', async request(op, args) {
        switch (op) {
          case 'info':
          case 'refresh': return project
          case 'stamps': return {stamps:Object.fromEntries(args.paths.map(p=>[p,stamps[p]]))}
          case 'read': reads.push(args.path); return {text:texts[args.path],revision:'initial'}
          case 'analyze':
          case 'index': return {tokens:[],diagnostics:[],symbols:[]}
          case 'devices': return {devices:[],avds:[],errors:[],virtual:{state:'stopped'}}
          default: throw Error('Unexpected request '+op)
        }
      }}
    })
    await page.goto('http://workspace.test/index.html')
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Ready')
    await page.waitForFunction(() => reads.length >= 3)
    const initial = await page.evaluate(() => reads.length)
    await page.click('#refresh')
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => reads.length),initial)
    await page.evaluate(() => { stamps['res/values/strings.xml'] = '2'; texts['res/values/strings.xml'] = '<resources><string name="title">Changed</string></resources>' })
    await page.click('#refresh')
    await page.waitForFunction(() => document.querySelector('#preview').textContent.includes('Changed'))
    assert.deepEqual(await page.evaluate(n => reads.slice(n),initial),['res/values/strings.xml'])
  })
})
