// Lets a screen talk to the backend over any text channel: the Electron
// worker pipe today, a terminal or a mobile bridge tomorrow.
//
// The whole protocol:
//   screen -> backend   {"type": "create-room"}
//                       {"type": "join-room", "invite": "<code>"}
//                       {"type": "create-invite"}
//                       {"type": "add-video", "filePath": "/path/to/file.mp4"}
//                       {"type": "add-note", "videoId": "...", "time": 7300, "text": "..."}
//                       {"type": "set-verdict", "videoId": "...", "status": "approved"}
//                       {"type": "get-state"}
//   backend -> screen   {"type": "state", "state": {...}}   after every change
//                       {"type": "error", "message": "..."}  when a command fails
//
// The backend always sends its whole state, never a diff, so a screen only
// has to draw what it was last told.

const commands = {
  'create-room': (backend) => backend.createRoom(),
  'join-room': (backend, message) => backend.joinRoom(String(message.invite || '')),
  'create-invite': (backend) => backend.createInvite(),
  'add-video': (backend, message) => backend.addVideo(String(message.filePath || '')),
  'add-note': (backend, message) =>
    backend.addNote({
      videoId: String(message.videoId || ''),
      time: Number(message.time) || 0,
      text: String(message.text || '')
    }),
  'set-verdict': (backend, message) =>
    backend.setVerdict({
      videoId: String(message.videoId || ''),
      status: String(message.status || '')
    }),
  'get-state': () => {}
}

// `send` is a function that delivers one string to the screen.
// Returns the function to call with each string received from the screen.
function connect(backend, send) {
  const sendState = async () => {
    send(JSON.stringify({ type: 'state', state: await backend.state() }))
  }
  const sendError = (err) => {
    send(JSON.stringify({ type: 'error', message: err.message }))
  }

  backend.on('change', () => sendState().catch(sendError))

  return async (text) => {
    try {
      const message = JSON.parse(text)
      if (!Object.hasOwn(commands, message.type)) {
        throw new Error('Unknown command: ' + message.type)
      }
      await backend.ready()
      await commands[message.type](backend, message)
      await sendState()
    } catch (err) {
      sendError(err)
    }
  }
}

module.exports = { connect }
