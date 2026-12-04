// The frame, the transport row under it and the timeline.
// Knows about one open video and its notes; knows nothing about the room.

import { el, create } from './dom.js'
import { timecode } from './format.js'
import { frames, copyOf } from './frames.js'

const FILMSTRIP_FRAMES = 12
const RULER_LABELS = 7
const PIN_STAYS_FOR = 4000 // milliseconds a note stays over the frame
const SPEEDS = [1, 1.5, 2] // the speed button steps through these

const player = el('player')

let openId = null
let notes = []
let onMoment = () => {}
let onProblem = () => {}

// --- What the rest of the window may call -----------------------------------

// `onMoment(time, note)` runs as the video moves: the time in milliseconds
// and the note that belongs to that moment, if any.
export function listen(handlers) {
  onMoment = handlers.onMoment
  onProblem = handlers.onProblem
}

export function open(video, { autoplay }) {
  // Clicking the draft that is already open just starts it.
  if (video.id === openId) {
    if (autoplay) player.play()
    return
  }
  openId = video.id

  player.hidden = false
  el('viewer-empty').hidden = true
  el('stage').classList.remove('empty')
  player.src = video.link
  if (autoplay) player.play()

  el('filmstrip').replaceChildren()
  frames(video.link, FILMSTRIP_FRAMES).then((canvases) => {
    if (openId === video.id) el('filmstrip').replaceChildren(...canvases.map(copyOf))
  })
}

export function close(emptyText) {
  openId = null
  player.pause()
  player.removeAttribute('src')
  player.load()
  player.hidden = true

  el('viewer-empty').hidden = false
  el('stage').classList.add('empty')
  el('viewer-empty-text').textContent = emptyText
  el('filmstrip').replaceChildren()
  drawMoment()
}

export function setNotes(latest) {
  notes = latest
  drawMarkers()
  drawMoment()
}

export function seek(milliseconds) {
  if (openId === null || length() === 0) return
  player.currentTime = Math.max(0, Math.min(milliseconds, length())) / 1000
}

export function pause() {
  player.pause()
}

export const time = () => player.currentTime * 1000
export const isOpen = () => openId !== null

// --- Drawing ----------------------------------------------------------------

// In milliseconds; 0 until the player has read the video's header.
function length() {
  return (player.duration || 0) * 1000
}

const share = (milliseconds) => (length() === 0 ? 0 : (milliseconds / length()) * 100) + '%'

// Everything that follows the current moment: clock, playhead, pinned note.
function drawMoment() {
  const now = time()
  const note = noteAt(now)

  el('clock-now').textContent = timecode(now)
  el('playhead').style.left = share(now)

  el('pin').hidden = !note
  if (note) {
    el('pin-time').textContent = timecode(note.time)
    el('pin-text').textContent = note.text
  }

  onMoment(now, note)
}

// The latest note that started within the last few seconds.
function noteAt(now) {
  const recent = notes.filter((note) => note.time <= now && now < note.time + PIN_STAYS_FOR)
  return recent.at(-1) || null
}

function drawLength() {
  el('clock-total').textContent = ' / ' + timecode(length())

  const labels = []
  for (let index = 0; index < RULER_LABELS; index++) {
    labels.push(create('span', '', timecode((length() * index) / (RULER_LABELS - 1))))
  }
  el('ruler').replaceChildren(...labels)
}

// One flag on the timeline for every note, placed by its timecode.
function drawMarkers() {
  const markers = notes.map((note) => {
    const marker = create('div', note.isMine ? 'marker mine' : 'marker')
    marker.style.left = share(note.time)
    marker.dataset.who = note.authorRole.charAt(0).toUpperCase()
    marker.title = timecode(note.time) + ' ' + note.text
    marker.onclick = () => seek(note.time) // exactly the note's moment
    return marker
  })
  el('timeline-markers').replaceChildren(...markers)
}

// The parts of the video the player already holds.
function drawBuffer() {
  const parts = []
  for (let index = 0; index < player.buffered.length; index++) {
    const part = create('i')
    const start = player.buffered.start(index) * 1000
    const end = player.buffered.end(index) * 1000
    part.style.left = share(start)
    part.style.width = share(end - start)
    parts.push(part)
  }
  el('buffer').replaceChildren(...parts)
}

// --- Reacting to the video and to the person --------------------------------

player.onloadedmetadata = () => {
  drawLength()
  drawMarkers() // the length is known now, so flags can be placed
  drawMoment()

  // Chromium plays H.264 and HEVC. For a codec it does not know, such as
  // ProRes, it plays the sound and reports a picture zero pixels wide.
  if (player.videoWidth === 0) {
    onProblem('This draft has no picture here. Export it as H.264 or HEVC and add it again.')
  }
}

player.onerror = () => {
  if (openId !== null) onProblem('This file cannot be played.')
}

player.ontimeupdate = drawMoment
player.onseeked = drawMoment
player.onprogress = drawBuffer
player.onplay = () => el('play').classList.add('playing')
player.onpause = () => el('play').classList.remove('playing')

function togglePlay() {
  if (openId === null) return
  if (player.paused) player.play()
  else player.pause()
}

// Reviewers often watch a long draft faster. The chosen speed is kept when
// another draft is opened: `defaultPlaybackRate` is what a new file starts at.
let speed = 1

function setSpeed(next) {
  speed = next
  player.playbackRate = speed
  player.defaultPlaybackRate = speed
  el('speed').textContent = speed + '×'
  el('speed').classList.toggle('faster', speed !== 1)
}

el('speed').onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])

player.onclick = togglePlay
el('play').onclick = togglePlay

document.addEventListener('keydown', (event) => {
  const isTyping = ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
  if (event.code !== 'Space' || isTyping) return
  event.preventDefault()
  togglePlay()
})

// Click or drag anywhere on the timeline to move through the video.
function seekToPointer(event) {
  const bar = el('timeline').getBoundingClientRect()
  seek(((event.clientX - bar.left) / bar.width) * length())
}

el('timeline').onpointerdown = (event) => {
  el('timeline').setPointerCapture(event.pointerId)
  seekToPointer(event)
}

el('timeline').onpointermove = (event) => {
  if (event.buttons === 1) seekToPointer(event)
}
