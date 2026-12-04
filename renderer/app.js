// The window. It draws whatever state the backend sends and turns clicks
// into commands. It holds no room data of its own and never touches the
// network.
//
//   backend.js   the line to the backend process
//   room.js      drafts, notes, people
//   player.js    the frame, the transport row, the timeline
//   frames.js    still frames for thumbnails and the filmstrip

import { el } from './dom.js'
import * as backend from './backend.js'
import * as room from './room.js'
import * as player from './player.js'

let state = { status: 'starting' }

// --- Screens ----------------------------------------------------------------

function onState(latest) {
  state = latest

  el('starting').hidden = true
  el('unavailable').hidden = state.status !== 'unavailable'
  el('unavailable-reason').textContent = state.reason || ''
  el('no-room').hidden = state.status !== 'no-room'
  el('joining').hidden = state.status !== 'joining'
  el('in-room').hidden = state.status !== 'in-room'
  if (state.status !== 'in-room') return

  room.draw(state)
  drawInvite()
}

let errorTimer = null

function showError(message) {
  clearTimeout(errorTimer)
  el('error').hidden = false
  el('error').textContent = message
  errorTimer = setTimeout(() => (el('error').hidden = true), 8000)

  // A failed command leaves the room as it was; redraw to clear busy states.
  if (state.status === 'in-room') room.draw(state)
}

// --- Entering a room --------------------------------------------------------

el('create-room').onclick = () => backend.send({ type: 'create-room' })

el('join-form').onsubmit = (event) => {
  event.preventDefault()
  backend.send({ type: 'join-room', invite: el('invite-input').value })
}

// --- Inviting ---------------------------------------------------------------

// The dialog opens when the person asks for it and shows the code as soon as
// the backend has one. It closes by itself once a guest has used the code.
let wantsInvite = false

el('invite-button').onclick = () => {
  wantsInvite = true
  if (state.invite === null) backend.send({ type: 'create-invite' })
  drawInvite()
}

function drawInvite() {
  const dialog = el('invite-dialog')
  const shouldShow = wantsInvite && state.invite !== null

  if (shouldShow && !dialog.open) {
    el('invite-code').value = state.invite
    el('copy-invite').textContent = 'Copy code'
    dialog.showModal()
  }
  if (!shouldShow && dialog.open) dialog.close()
}

el('invite-dialog').onclose = () => (wantsInvite = false)
el('close-invite').onclick = () => el('invite-dialog').close()

el('copy-invite').onclick = async () => {
  await navigator.clipboard.writeText(el('invite-code').value)
  el('copy-invite').textContent = 'Copied'
}

// --- Dropping a video file onto the window ------------------------------------

const isHostInRoom = () => state.status === 'in-room' && state.role === 'host'

window.addEventListener('dragover', (event) => {
  event.preventDefault() // without this the window would open the file itself
  if (isHostInRoom()) el('drop-overlay').hidden = false
})

window.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null) el('drop-overlay').hidden = true
})

window.addEventListener('drop', (event) => {
  event.preventDefault()
  el('drop-overlay').hidden = true
  room.addVideos(event.dataTransfer.files)
})

// --- Updates (from the template) ----------------------------------------------

function onUpdaterEvent(name) {
  if (name === 'updating') el('version').textContent = 'Downloading an update…'
  if (name === 'updated') offerRestart()
}

// The backend process ends in two ways: it crashed, or the app closed it on
// purpose just before restarting into an update. Only the first is an error.
let isRestarting = false

function onBackendExit(code) {
  if (isRestarting) return
  showError('The backend stopped (code ' + code + ')')
}

function offerRestart() {
  const button = el('update-button')
  el('version').textContent = 'Update ready'
  button.hidden = false
  button.onclick = async () => {
    button.disabled = true
    try {
      await backend.applyUpdate()
      isRestarting = true
      el('version').textContent = 'Restarting…'
      await backend.restartAfterUpdate()
    } catch (err) {
      isRestarting = false
      showError('Update failed: ' + err.message)
      button.hidden = true
    }
  }
}

// --- What is new ----------------------------------------------------------------

// One sentence about this version, shown once in the first window opened after
// an update. The version seen last is remembered in this window's own storage.
const WHATS_NEW = 'The restart after an update no longer flashes a false error.'

function announceUpdate() {
  const current = backend.version()
  const previous = localStorage.getItem('dailies:version')
  localStorage.setItem('dailies:version', current)
  if (previous === null || previous === current) return

  el('notice').textContent = 'Updated to ' + current + '. ' + WHATS_NEW
  el('notice').hidden = false
  el('notice').onclick = () => (el('notice').hidden = true)
  setTimeout(() => (el('notice').hidden = true), 12000)
}

// --- Start --------------------------------------------------------------------

el('version').textContent = 'v' + backend.version()
announceUpdate()
player.listen({ onMoment: room.showMoment, onProblem: showError })
backend.start({ onState, onError: showError, onUpdaterEvent, onExit: onBackendExit })
