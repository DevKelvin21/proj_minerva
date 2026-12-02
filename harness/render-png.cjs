// npx electron render-png.cjs <in.html> <out.png> [width]
// Renders a local HTML file offscreen in Electron and writes a full-page PNG.
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const [input, output, widthArg] = process.argv.slice(-3)
app.whenReady().then(async () => {
  const width = Number(widthArg) || 1100
  const win = new BrowserWindow({ width, height: 800, show: false, webPreferences: { offscreen: true } })
  await win.loadFile(input)
  const height = await win.webContents.executeJavaScript('document.documentElement.scrollHeight')
  win.setContentSize(width, height)
  await new Promise((r) => setTimeout(r, 400))
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height })
  writeFileSync(output, image.toPNG())
  app.quit()
})
