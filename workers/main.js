// The Bare process behind the window. It has two jobs:
//   1. over-the-air updates (the part that came with the template)
//   2. running the Dailies backend and passing messages between it and the window
//
// Started from https://github.com/holepunchto/hello-pear-worker v1.2.0

const PearRuntime = require('pear-runtime') // pear-runtime on desktop; pear-mobile on mobile
const Hyperswarm = require('hyperswarm')
const Corestore = require('corestore')
const goodbye = require('graceful-goodbye')
const FramedStream = require('framed-stream')
const path = require('bare-path')
const dir = require('bare-storage')
const { isBareKit } = require('which-runtime')

const Backend = require('../backend')
const { connect } = require('../backend/channel')

// mobile doesn't have the executable path (argv[0])
// and the worker entry path (argv[1]) in the workers argv‘s
// ... to reuse the same worker in all platforms this logic is needed
const argv = (index) => Bare.argv[index + (isBareKit ? 0 : 2)]

const updaterConfig = {
  updates: argv(0) !== 'false',
  version: argv(1),
  upgrade: argv(2),
  name: argv(3),
  dir: argv(4) || dir.persistent(), // argv[4] is undefined in mobile
  app: argv(5) // argv[5] is undefined in mobile
}

const STORE_RETRY_PAUSE = 500 // milliseconds between attempts to open the storage
const ATTEMPTS_BEFORE_SAYING_SO = 12 // about six seconds of quiet waiting

const pipe = new FramedStream(Bare.IPC)
const send = (text) => pipe.write(text)
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

// A storage folder can be open in one process only. Right after an update
// restart, the worker of the previous app is often still closing and holds
// the lock for a second or two. So opening is tried again until it works,
// and the window is told when the wait becomes long enough to notice.
async function openStore(directory) {
  for (let attempt = 1; ; attempt++) {
    const store = new Corestore(directory)
    try {
      await store.ready()
      return store
    } catch (err) {
      await store.close().catch(() => {})
      if (attempt >= ATTEMPTS_BEFORE_SAYING_SO) sendUnavailable(err.message)
      await sleep(STORE_RETRY_PAUSE)
    }
  }
}

function sendUnavailable(reason) {
  send(JSON.stringify({ type: 'state', state: { status: 'unavailable', reason } }))
}

// Opens the storage, then starts the updater and the backend on top of it.
async function start() {
  const store = await openStore(path.join(updaterConfig.dir, 'pear-runtime', 'corestore'))
  const swarm = new Hyperswarm()

  // delay: 0 makes the updater check as soon as a new version is staged.
  // The default is a random delay of up to one hour, which protects seeders
  // of a big release but makes a demo look broken.
  const pear = new PearRuntime({ ...updaterConfig, swarm, store, delay: 0 })

  // Every connection replicates every log we hold: the app's own update drive
  // and the room. The template did this only when updates were on, which
  // would leave the room without replication in `npm start`.
  swarm.on('connection', (connection) => store.replicate(connection))

  if (updaterConfig.updates !== false) {
    swarm.join(pear.updater.drive.core.discoveryKey, { client: true, server: false })
  }

  pear.updater.on('error', (err) => send('updater-error ' + err.message))
  pear.updater.on('update-scheduled', (delay) => send('update-scheduled ' + delay))
  pear.updater.on('updating', () => send('updating'))
  pear.updater.on('updated', () => send('updated'))
  pear.on('minver-required', () => send('minver-required')) // for mobile store update notification

  const backend = new Backend(store, swarm)
  const sendToBackend = connect(backend, send)

  goodbye(async () => {
    await backend.close()
    await swarm.destroy()
    await pear.close()
    await store.close()
  })

  // Opens the saved room, if there is one, so the window can show it at once.
  backend.ready().catch((err) => {
    send(JSON.stringify({ type: 'error', message: err.message }))
  })

  return { pear, sendToBackend }
}

async function applyUpdate(pear) {
  try {
    await pear.ready()
    await pear.updater.applyUpdate()
    send('pear:updateApplied')
  } catch (err) {
    send('pear:updateFailed ' + err.message)
  }
}

const started = start()

// Two kinds of messages arrive from the window: the template's plain-text
// update command, and JSON commands for the backend (see backend/channel.js).
// A message that arrives while the storage is still opening waits for it.
pipe.on('data', async (data) => {
  const message = data.toString()
  const { pear, sendToBackend } = await started

  if (message === 'pear:applyUpdate') return applyUpdate(pear)
  if (message.startsWith('{')) return sendToBackend(message)

  send('unknown-message ' + message)
})
