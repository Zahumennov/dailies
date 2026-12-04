// The window's line to the backend. Commands go out as JSON, the whole
// state comes back as JSON (see backend/channel.js for the protocol).
// The updater shares the same pipe and speaks in plain words.

const bridge = window.bridge
const WORKER = '/workers/main.js'
const decoder = new TextDecoder('utf-8')

export function send(command) {
  bridge.writeWorkerIPC(WORKER, JSON.stringify(command))
}

// Starts the backend process and reports what it says.
export async function start({ onState, onError, onUpdaterEvent, onExit }) {
  bridge.onWorkerIPC(WORKER, (data) => {
    const text = decoder.decode(data)
    if (!text.startsWith('{')) return onUpdaterEvent(text)

    const message = JSON.parse(text)
    if (message.type === 'state') onState(message.state)
    if (message.type === 'error') onError(message.message)
  })

  bridge.onWorkerStdout(WORKER, (data) => console.log('backend:', decoder.decode(data)))
  bridge.onWorkerStderr(WORKER, (data) => console.error('backend:', decoder.decode(data)))
  bridge.onWorkerExit(WORKER, onExit)

  await bridge.startWorker(WORKER)
  send({ type: 'get-state' })
}

export const version = () => bridge.pkg().version
export const pathOfFile = (file) => bridge.pathOfFile(file)
export const applyUpdate = () => bridge.applyUpdate()
export const restartAfterUpdate = () => bridge.appAfterUpdate()
