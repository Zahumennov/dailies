// Renders design/icon.svg to a transparent 1024 x 1024 PNG.
// Run through `npm run icon`, which then builds build/icon.icns from it.

const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

const SIZE = 1024
const source = path.join(__dirname, 'icon.svg')
const target = process.argv[2]

// Keeps this helper's browser data out of the app's own storage.
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'dailies-icon-')))

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    enableLargerThanScreen: true,
    webPreferences: { offscreen: true }
  })
  window.webContents.setZoomFactor(1)
  await window.loadFile(source)

  const image = await window.webContents.capturePage()
  fs.writeFileSync(target, image.resize({ width: SIZE, height: SIZE }).toPNG())
  app.quit()
})
