const mac = window.bloodroid?.platform==='darwin'
const windows = window.bloodroid?.platform==='win32'
const components = {
  java: ['J', 'Java & XML', 'Direct APK builds', 'Build Java apps locally. Studio reuses your installed JDK and Android tools.'],
  kotlin: ['K', 'Kotlin & XML', 'Direct APK builds', 'Build Kotlin apps locally. Studio shares the Java tools and adds the Kotlin compiler and runtime.'],
  processors: ['P', 'Annotation processing', 'Optional · KSP and kapt', 'For projects that use Room, Hilt, Moshi or other annotation processors. Adds KSP and kapt for the Kotlin compiler Studio installs.'],
  native: ['C', 'Native code', 'Optional · NDK and CMake', 'For projects with C or C++ code. Installs the exact NDK and CMake versions the open project asks for. The NDK needs about 3 GB of disk space once unpacked.'],
  guest: ['9', 'Virtual device', 'Android 9 · x86_64', 'Download the 966 MB Android-x86 9.0-r2 image from SourceForge. Allow 4 GiB of free disk space and 4 GiB of RAM. Start it from Devices after setup. Use this older Android version only for isolated tests. All device changes are discarded on stop.'],
  adb: ['›_', 'Android Platform Tools', 'USB debugging · ADB', 'Review Google’s terms to download Platform Tools 37.0.3 (about 10–17 MB). Studio verifies the archive and tests ADB before installing it for your account. No JDK or Gradle required.']
}

if (mac) delete components.guest
if (windows) {
  for (const key of Object.keys(components)) {
    if (!['java','kotlin','adb'].includes(key)) delete components[key]
  }
  components.adb[3] = 'Choose your trusted Android platform-tools folder. Studio runs adb.exe version before saving the folder. No JDK or build tools required.'
  components.java[3] = 'Choose your trusted JDK 17 folder, then your Android SDK folder with platform 35 and stable Build Tools. Studio saves these locations for your account.'
  components.kotlin[3] = 'Install the Kotlin compiler and runtime. Set up the JDK and Android SDK first.'
}

const localFolder = key => windows && (key==='java' || key==='adb')

export function createSetup({$,api,node,button,onChange}) {
  const dialog = $('setup'), review = $('review'), list = $('components')
  let timer, version = 0, job = {}, state = {}
  function error(message = '') {
    $('setupError').hidden = !message
    $('setupError').textContent = message
  }
  function row(key, short) {
    const [mark,name,subtitle] = components[key]
    const item = node('div','','option'), info = node('div','','info')
    info.append(node('strong',name),node('small',subtitle))
    item.append(node('span',mark,'tile '+key),info)
    const ready = state[key] && (key!=='guest' || state.runnerAvailable)
    const current = job.component===key
    if (job.active && current) {
      item.append(node('span','Installing…','state'))
    } else if (localFolder(key)) {
      if (ready) item.append(node('span','Ready','state ready'))
      const label = key==='adb'?'Change folder':'Change folders'
      const choose = button(ready?label:'Set up',()=>short?open(key):confirm(key))
      choose.dataset.setup = key
      item.append(choose)
    } else if (!ready && !(key==='guest' && state.guest)) {
      const install = button(current && job.ok===false?'Retry':'Set up',()=>short?open(key):confirm(key))
      install.setAttribute('aria-label',install.textContent+' '+name)
      if (!short) install.dataset.setup = key
      install.disabled = !!job.active
      item.append(install)
    } else {
      item.append(node('span',ready?'Ready':'Runner missing','state'+(ready?' ready':'')))
    }
    return item
  }
  function draw() {
    const keys = Object.keys(components)
    $('homeList').replaceChildren(...keys.map(k=>row(k,true)))
    const details = node('details')
    details.append(node('summary','Installation details'),node('pre',mac ? state.details : [state.details,state.guestDetails].join('\n')))
    list.replaceChildren(...keys.map(k=>row(k,false)),details)
    if (!mac && state.guest && !state.runnerAvailable) {
      list.append(node('p','Repair the Studio package in Ubuntu to restore the virtual device runner.'))
    }
  }
  function showJob(value) {
    // A previous installation may have recorded a component no longer offered.
    job = Object.hasOwn(components,value.component) ? value : {}
    $('job').hidden = !job.component || !review.hidden
    $('openSetup').classList.toggle('installing',!!job.active)
    $('abort').hidden = $('jobProgress').hidden = !job.active
    if (!job.component) return
    $('jobTitle').textContent = components[job.component][1]+' · '+(job.active?'Installing…':job.ok?'Setup complete':'Setup incomplete')
    const log = $('jobLog')
    log.textContent = job.log || 'Starting…'
    log.scrollTop = log.scrollHeight
  }
  async function poll() {
    clearTimeout(timer)
    try {
      const progress = await api('progress')
      error()
      showJob(progress)
      if (!job.active) {
        state = await api('tools')
        draw()
        onChange()
        return
      }
      timer = setTimeout(poll,750)
    } catch (e) {
      error(e.message)
      if (job.active) timer = setTimeout(poll,2000)
    }
  }
  function back() {
    version++
    error()
    review.hidden = true
    review.replaceChildren()
    list.hidden = false
    showJob(job)
  }
  function confirm(key) {
    const id = ++version
    const [,name,,description] = components[key]
    list.hidden = $('job').hidden = true
    review.hidden = false
    error()
    const actions = node('div','','actions')
    const local = localFolder(key)
    const reviewTerms = !local && (key==='adb' || state[key+'NeedsSDK'])
    const plan = state[key+'Plan'], size = state[key+'MB']
    const next = button(key==='adb'?'Fetch terms':reviewTerms?'Fetch agreements':'Download & install',proceed,'primary')
    actions.append(button('Back',back,'secondary'),next)
    review.replaceChildren(node('h3',name),node('p',description),actions)
    if (plan) actions.before(node('p',plan+(size?' · up to '+size+' MB':''),'download-plan'))
    if (plan) {
      actions.before(node('p','Studio verifies downloads from Google, Maven Central or GitHub and saves them for your account.'))
    }
    if (local) next.textContent = key==='adb'?'Choose folder':'Choose folders'
    const request = local ? {component:key} : {component:key,network:true}
    async function proceed() {
      next.disabled = true
      error()
      try {
        if (reviewTerms && !request.review) {
          const terms = await api('license',{network:true,component:key})
          if (version!==id) return
          if (!terms.review || !terms.text?.trim()) throw new Error('No verified terms returned. Please retry.')
          request.review = terms.review
          const text = node('pre',terms.text,'agreements')
          text.tabIndex = 0
          actions.before(text)
          const checks = key==='adb' ? [['acceptDownload','Android Platform Tools']] :
            [['acceptDownload','Android SDK download'],['acceptSDK','Android SDK packages']]
          for (const [field,name] of checks) {
            const label = node('label'), input = node('input')
            input.type = 'checkbox'
            input.onchange = () => {
              request[field] = input.checked
              next.disabled = !checks.every(([field])=>request[field])
            }
            label.append(input,'I have read and accept the '+name+' agreement.')
            actions.before(label)
          }
          next.textContent = 'Accept and install'
          return
        }
        showJob(await api('install',request))
        back()
        draw()
        poll()
      } catch (e) {
        if (id!==version) return
        if (request.review) confirm(key)
        else next.disabled = false
        error(e.message)
      }
    }
  }
  async function open(key) {
    back()
    const id = version
    clearTimeout(timer)
    if (!dialog.open) dialog.showModal()
    list.replaceChildren(node('p','Checking installed tools…'))
    try {
      const [local,progress] = await Promise.all([api('tools'),api('progress')])
      if (version!==id) return
      state = local
      showJob(progress)
      draw()
      if (job.active) poll()
      else if (Object.hasOwn(components,key) && (key==='adb' || localFolder(key) || !state[key])) confirm(key)
    } catch (e) {
      list.replaceChildren(button('Retry',()=>open(key)))
      error(e.message)
    }
  }
  $('abort').onclick = async () => {
    try { await api('cancel'); poll() } catch (e) { error(e.message) }
  }
  $('closeSetup').onclick = () => dialog.close()
  dialog.onclose = back
  $('startSetup').onclick = $('openSetup').onclick = $('reloadTools').onclick = () => open()
  async function welcome() {
    try { state = await api('tools'); draw() }
    catch (e) { $('homeList').textContent = e.message }
  }
  return {open,welcome}
}
