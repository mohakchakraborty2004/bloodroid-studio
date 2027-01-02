// Compare Chromium's graphics status with what actually reaches the editor
// surface. Keep screenshots in memory and inspect only the synthetic Java edit.
const assert = require('node:assert/strict')

async function graphics(endpoint) {
  const {webSocketDebuggerUrl} = await (await fetch(endpoint + '/json/version')).json()
  const ws = new WebSocket(webSocketDebuggerUrl)
  try {
    const gpu = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No graphics status')), 10000)
      ws.onerror = () => { clearTimeout(timer); reject(new Error('Browser socket unavailable')) }
      ws.onopen = () => ws.send(JSON.stringify({id:1, method:'SystemInfo.getInfo'}))
      ws.onmessage = ({data}) => {
        const reply = JSON.parse(data)
        if (reply.id !== 1) return
        clearTimeout(timer)
        if (reply.error) reject(new Error(reply.error.message))
        else resolve(reply.result.gpu)
      }
    })
    const {glRenderer, glVendor, glVersion, displayType} = gpu.auxAttributes || {}
    console.log('Chromium graphics', JSON.stringify({devices:gpu.devices, glRenderer, glVendor,
      glVersion, displayType, features:gpu.featureStatus}))
  } finally { ws.close() }
}

async function verifyRender(endpoint, evaluate, send, waitFor) {
  await graphics(endpoint).catch(error => console.warn('Graphics diagnostics unavailable', error.message))
  // Wait for syntax highlighting. The native textarea is transparent, so a
  // successful input event or a DOM check alone would miss a blank editor.
  const clip = await waitFor(() => evaluate(`(() => {
    const token = [...document.querySelectorAll('.bs-mirror .tok-string')]
      .find(span => span.textContent.includes('Studio edit verified'))
    if (!token) return
    const area = token.closest('.bs-editor').getBoundingClientRect()
    const {left, top, right, bottom} = token.getBoundingClientRect()
    const x = Math.ceil(Math.max(area.left, left, 0))
    const y = Math.ceil(Math.max(area.top, top, 0))
    const width = Math.floor(Math.min(right, area.right, innerWidth)) - x
    const height = Math.floor(Math.min(bottom, area.bottom, innerHeight)) - y
    if (width < 60 || height < 10) {
      token.scrollIntoView({block:'center', inline:'center'})
      return
    }
    return {x,y,width,height,scale:1}
  })()`))
  const {data} = await send('Page.captureScreenshot', {format:'png', fromSurface:true, clip})
  const {result} = await send('Runtime.evaluate', {awaitPromise:true, returnByValue:true,
    expression:`(async () => {
      const png = Uint8Array.from(atob('${data}'), ch => ch.charCodeAt(0))
      const image = await createImageBitmap(new Blob([png], {type:'image/png'}))
      const {width,height} = image
      const ctx = new OffscreenCanvas(width, height).getContext('2d')
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, width, height).data
      let ink = 0, background = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2]
        if (g > 90 && g > r + 18 && g > b + 15) ink++
        if (Math.max(r, g, b) < 75 && pixels[i+3] === 255) background++
      }
      return {width, height, ink, background}
    })()`})
  const {width, height, ink, background} = result.value
  console.log('Edited Java string screenshot', JSON.stringify(result.value))
  assert.ok(ink >= 20 && background > width * height / 4, 'Expected green glyphs on a dark editor background')
}

module.exports = {verifyRender}
