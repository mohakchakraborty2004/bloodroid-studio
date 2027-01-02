const assert = require('node:assert/strict')
const {browserSuite} = require('./browser.cjs')
const {app} = require('./session.cjs')
const path = require('node:path')

browserSuite('project editor', test => {
  test('completion replies follow the caret, diagnostics survive a syntax refresh', async page => {
    await page.evaluate(async () => {
      const {createEditor} = await import('/editor.js')
      window.ed = createEditor(document.querySelector('main'))
      window.actions = []
      ed.setAssistant({
        action:name => actions.push(name),
        complete:() => new Promise(resolve => { window.reply = resolve }),
        accept:item => actions.push(item.name)
      })
      ed.setText('😀 Con','View.kt')
      ed.goTo(1,7)
      ed.setDiagnostics([{line:1,column:4,start:3,end:6,severity:'warning',message:'Import?',fixes:[{}]}])
      ed.setAnalysis({tokens:[{start:3,end:6,kind:'type'}]})
    })
    assert.equal(await page.locator('.bs-warning.bs-error').textContent(),'Con')
    await page.keyboard.press('Control+Space')
    await page.keyboard.press('Home')
    await page.evaluate("reply([{name:'Old'}])")
    assert.equal(await page.getByRole('option').count(),0)
    await page.keyboard.press('End')
    await page.keyboard.press('Control+Space')
    await page.evaluate("reply([{name:'Context',kind:'class',detail:'android.content'}])")
    await page.getByRole('option',{name:'Context'}).click()
    await page.locator('.bs-num.bs-fix').click()
    for (const key of ['F12','Shift+F12','Shift+F6','Alt+Enter','Shift+F10']) await page.keyboard.press(key)
    assert.deepEqual(await page.evaluate('actions'),['Context','fix','definition','references','rename','fix','actions'])
  })
  test('tab history and group undo reject divergent and closed buffers', async page => {
    await page.evaluate(async () => {
      const {createEditor} = await import('/editor.js')
      window.a = {path:'a.kt',text:'first'}
      window.b = {path:'b.kt',text:'second'}
      window.tabs = new Map([[a.path,a]])
      window.errors = []
      window.active = a
      window.ed = createEditor(document.querySelector('main'), {onChange: text => active.text = text})
      ed.setText(a.text,a.path)
      ed.goTo(1,6)
      window.show = file => {
        active.view = ed.getViewState()
        active = file
        ed.setText(file.text,file.path,file.view)
        ed.focus()
      }
      window.stage = () => ed.stage([a,b].map(file => ({
        file,before:file.text,after:'new '+file.text,caret:4
      })),{tabs,getCurrent:()=>active,updated(){},warn:m=>errors.push(m)})
    })
    const press = key => page.keyboard.press(key)
    const state = () => page.evaluate('[a.text,b.text,errors.length]')
    await press('X')
    await page.evaluate('stage(); show(b)')
    await press('Y')
    await page.evaluate('show(a)')
    await press('Control+z')
    assert.deepEqual(await state(),['new firstX','new Ysecond',1])
    await page.evaluate('show(b)')
    await press('Control+z')
    await press('Control+z')
    assert.deepEqual(await state(),['firstX','second',1])
    await page.evaluate('show(a)')
    await press('Control+y')
    assert.deepEqual(await state(),['new firstX','new second',1])
    await press('Control+z')
    await press('Control+z')
    assert.deepEqual(await state(),['first','second',1])
    await press('Control+y')
    await press('Control+y')
    await page.evaluate('tabs.delete(b.path)')
    await press('Control+z')
    assert.deepEqual(await state(),['new firstX','new second',2])
    await page.evaluate("ed.setText('external',a.path,ed.getViewState())")
    await press('Control+z')
    assert.equal(await page.evaluate('ed.getText()'),'external')
  })
})

async function project(page) {
  await page.route('http://studio.test/intelligence.js', route => route.fulfill({
    path:path.join(app,'web','intelligence.js'),contentType:'text/javascript'
  }))
  await page.evaluate(async () => {
    const {createEditor} = await import('/editor.js')
    const {createIntelligence,prepareChanges} = await import('/intelligence.js')
    const files = {'Model.kt':'class Model','Users.kt':'val item = Model()\n'}
    const calls = [], errors = [], opened = [], statuses = []
    const current = {path:'Model.kt',text:'class Model',saved:'class Model',revision:'1',eol:'\n'}
    const tabs = new Map([[current.path,current]])
    const info = {files:Object.keys(files),key:'1'}
    const symbol = {path:'Model.kt',name:'Model',line:1,column:7,length:5,kind:'class'}
    const editor = createEditor(document.querySelector('main'),{onChange:text => {
      current.text = text
      ai.changed(current)
    }})
    editor.setText(current.text,current.path)
    editor.goTo(1,9)
    const api = async (op,args) => {
      calls.push({op,...args})
      if (op === 'read') return {text:files[args.path].replaceAll('\n','\r\n'),revision:'1'}
      if (op === 'diagnostics') return new Promise(resolve => { window.answered = resolve })
      if (op === 'cancelDiagnostics') return {}
      if (op !== 'code') throw Error('Unexpected '+op)
      if (args.action === 'references') return {locations:[symbol,{...symbol,path:'Users.kt',column:12}]}
      if (args.action === 'definition') return {locations:[symbol]}
      if (args.action === 'diagnostics') return {diagnostics:window.issues || []}
      if (args.action === 'complete') return {items:[{
        name:'Bitmap',kind:'class',insertText:'Bitmap',qualified:'android.graphics.Bitmap',
        start:6,end:11,importEdit:{path:'Model.kt',start:0,end:0,text:'import android.graphics.Bitmap\n',before:''}
      }]}
      if (args.action === 'rename') {
        const sources = {...files,...args.edits}
        const targets = window.onlyUsers ? {'Users.kt':sources['Users.kt']} : sources
        return {sources,changes:Object.entries(targets).map(([path,value]) => {
          const start = value.indexOf('Model')
          return {path,start,end:start+5,before:'Model',text:args.newName}
        })}
      }
      throw Error(args.action)
    }
    const ai = createIntelligence({
      api,tabs,editor,getProject:()=>info,getCurrent:()=>current,lint:path=>window.lint?.[path] || [],
      openFile:(...args) => opened.push(args),status:m=>statuses.push(m),warn:m=>errors.push(String(m)),
      drawTabs(){},analyze(){},preview(){},problems(){},isTrusted:()=>!!window.trust,
      requestTrust:fn => { window.approve = () => { window.trust = true; fn() } }
    })
    Object.assign(window,{ai,files,current,tabs,calls,editor,errors,opened,statuses,prepareChanges})
    ai.changed(current)
  })
}

async function rename(page) {
  await page.keyboard.press('F2')
  await page.getByLabel('New name').fill('Entry')
  await page.getByRole('button',{name:'Preview changes'}).click()
  await page.getByRole('button',{name:'Apply to tabs'}).waitFor()
}

browserSuite('code actions', test => {
  test('text resets skip empty diagnostics but display initial lint and refresh removals', async page => {
    await project(page)
    assert.deepEqual(await page.evaluate(() => {
      const calls = []
      const set = editor.setDiagnostics
      editor.setDiagnostics = items => { calls.push(items.map(d=>d.message)); set(items) }
      editor.setText(current.text,current.path)
      ai.changed(current)
      editor.replaceText('class New',6)
      window.lint = {'Model.kt':[{line:1,column:1,message:'Lint'}]}
      editor.setText(current.text,current.path)
      ai.changed(current)
      const initial = editor.context().issues.map(d=>d.message)
      lint['Model.kt'] = []
      ai.refresh()
      return [calls,initial,editor.context().issues]
    }),[[['Lint'],[]],['Lint'],[]])
  })

  test('staging changes only in another tab clears the active report', async page => {
    await project(page)
    await page.evaluate(() => {
      window.onlyUsers = true
      window.issues = [{line:1,column:7,message:'Old finding'}]
    })
    await page.waitForFunction("editor.context().issues.some(d=>d.message==='Old finding')")
    await rename(page)
    await page.evaluate('issues=[]')
    await page.getByRole('button',{name:'Apply to tabs'}).click()
    await page.waitForFunction('tabs.size === 2')
    assert.deepEqual(await page.evaluate('[current.text,editor.context().issues]'),['class Model',[]])
  })

  test('completion and import share one undo, keyboard and mouse navigate', async page => {
    await project(page)
    await page.keyboard.press('Control+Space')
    await page.getByRole('option',{name:'Bitmap'}).click()
    assert.equal(await page.evaluate('current.text'),'import android.graphics.Bitmap\nclass Bitmap')
    await page.keyboard.press('Control+z')
    assert.equal(await page.evaluate('current.text'),'class Model')
    await page.keyboard.press('F12')
    await page.waitForFunction('opened.length === 1')
    await page.locator('textarea').click({button:'right'})
    await page.getByRole('button',{name:'Find references'}).click()
    await page.getByRole('button',{name:/Users.kt/}).click()
    assert.deepEqual(await page.evaluate('opened'),[['Model.kt',1,7,5],['Users.kt',1,12,5]])
  })

  test('preview includes dirty tabs, stages closed CRLF files and preserves preexisting edits', async page => {
    await project(page)
    await page.keyboard.press('End')
    await page.keyboard.insertText(' // local')
    await rename(page)
    assert.equal(await page.locator('.ci-file').count(),2)
    assert.equal(await page.evaluate('tabs.size'),1)
    assert.equal(await page.evaluate("calls.find(c=>c.action==='rename').edits['Model.kt']"),'class Model // local')
    await page.getByRole('button',{name:'Apply to tabs'}).click()
    await page.waitForFunction('tabs.size === 2')
    assert.deepEqual(await page.evaluate('[...tabs.values()].map(f=>[f.text,f.eol])'),
      [['class Entry // local','\n'],['val item = Entry()\n','\r\n']])
    await page.keyboard.press('Control+z')
    assert.deepEqual(await page.evaluate('[...tabs.values()].map(f=>f.text)'),
      ['class Model // local','val item = Model()\n'])
    assert.equal(await page.evaluate("calls.some(c=>c.op==='save')"),false)
    assert.deepEqual(await page.evaluate('errors'),[])
  })

  test('cancel and changed files invalidate the entire review', async page => {
    await project(page)
    await rename(page)
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate('tabs.size'),1)
    await rename(page)
    await page.evaluate("files['Users.kt'] += ' // changed'")
    await page.getByRole('button',{name:'Apply to tabs'}).click()
    await page.getByText('No changes applied').waitFor()
    assert.deepEqual(await page.evaluate('[current.text,tabs.size]'),['class Model',1])
    assert.equal(await page.evaluate(`[
      {start:1,end:2,before:'x'}, {start:0,end:1,before:'x'},
      {start:-1,end:0,before:''}, {start:0,end:2,before:'😀'}
    ].every(x=>{
      const change = {path:'x.kt',text:'x',...x}
      try { prepareChanges({text:'😀',path:'x.kt'},[change,change]); return false } catch { return true }
    })`),true)
  })

  test('review a quick fix and discard stale trusted compiler results', async page => {
    await project(page)
    await page.evaluate(() => {
      window.issues = [{path:'Model.kt',line:1,column:7,start:6,end:11,message:'Change class',
          fixes:[{title:'Change to Entry',changes:[{path:'Model.kt',start:6,end:11,before:'Model',text:'Entry'}]}]}]
    })
    await page.keyboard.press('Alt+Enter')
    await page.getByRole('button',{name:/Change to Entry/}).click()
    await page.getByRole('button',{name:'Apply to tabs'}).click()
    await page.waitForFunction("current.text === 'class Entry'")
    await page.evaluate("issues=[]; ai.action('diagnostics')")
    assert.equal(await page.evaluate("calls.some(c=>c.op==='diagnostics')"),false)
    await page.evaluate('approve()')
    await page.keyboard.press('x')
    await page.evaluate(() => {
      const {path,revision} = calls.find(c=>c.op==='diagnostics')
      answered({path,revision,diagnostics:[{path,line:1,column:7,message:'Stale'}]})
    })
    assert.ok(await page.evaluate("calls.some(c=>c.op==='cancelDiagnostics')"))
    assert.deepEqual(await page.evaluate('ai.diagnostics(current.path)'),[])
  })
})
