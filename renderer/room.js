// Draws the room from the state the backend sends: drafts on the left,
// notes on the right, who is here. The frame itself belongs to player.js.

import { el, create } from './dom.js'
import { timecode, megabytes, clockTime, capitalized } from './format.js'
import { frames, copyOf } from './frames.js'
import * as backend from './backend.js'
import * as player from './player.js'

// Which draft this window is looking at. It is a choice made here, not a
// fact about the room, so it lives in the window and not in the backend.
let selectedId = null
let state = null

export function draw(latest) {
  state = latest
  keepSelectionValid()

  drawPresence()
  drawDrafts()
  drawMembers()
  drawViewer()
  drawNotes()
  drawVerdict()

  const isHost = state.role === 'host'
  el('add-video').hidden = !isHost
  el('add-video').disabled = false
  el('add-video').textContent = 'Drop a video here, or click to choose'
  el('invite-button').hidden = !isHost
}

// --- Drafts -----------------------------------------------------------------

// A new room opens its first draft by itself, paused, so nobody is met by
// an empty frame. After that the choice belongs to the person.
function keepSelectionValid() {
  const stillThere = state.videos.some((video) => video.id === selectedId)
  if (!stillThere) selectedId = state.videos.length > 0 ? state.videos.at(-1).id : null
}

const selectedVideo = () => state.videos.find((video) => video.id === selectedId) || null
const notesOf = (videoId) => state.notes.filter((note) => note.videoId === videoId)

function drawDrafts() {
  const rows = state.videos.map((video) => {
    const row = create('li', video.id === selectedId ? 'draft current' : 'draft')
    const thumb = create('div', 'thumb')
    const about = create('div', 'about')
    about.append(
      create('div', 'name', video.name),
      create('div', 'meta', megabytes(video.size) + ', ' + clockTime(video.addedAt))
    )
    if (video.verdict) {
      about.append(create('div', 'verdict ' + video.verdict.status, verdictLabel(video.verdict)))
    }
    row.append(thumb, about)

    const count = notesOf(video.id).length
    if (count > 0) row.append(create('span', 'count', String(count)))

    frames(video.link, 1).then(([frame]) => frame && thumb.replaceChildren(copyOf(frame)))

    row.onclick = () => select(video.id, { autoplay: true })
    return row
  })

  el('videos').replaceChildren(...rows)
  el('no-videos').hidden = state.videos.length > 0
  el('no-videos').textContent =
    state.role === 'host' ? 'No drafts yet.' : 'The host has not added a draft yet.'
}

function select(videoId, { autoplay }) {
  selectedId = videoId
  drawDrafts()
  drawViewer({ autoplay })
  drawNotes()
  drawVerdict()
}

function drawViewer({ autoplay = false } = {}) {
  const video = selectedVideo()

  if (video) {
    player.open(video, { autoplay })
    player.setNotes(notesOf(video.id))
  } else {
    player.close(
      state.role === 'host'
        ? 'Drop your first draft here. MP4 or MOV, H.264 or HEVC.'
        : 'Nothing to review yet. The host has not added a draft.'
    )
    player.setNotes([])
  }

  el('source').textContent = !video
    ? ''
    : state.role === 'host'
      ? 'Playing from this laptop'
      : "Streaming from the host's laptop"
}

// --- Verdict ----------------------------------------------------------------

const verdictLabel = (verdict) => (verdict.status === 'approved' ? 'Approved' : 'Changes requested')

function drawVerdict() {
  const video = selectedVideo()
  const isReviewer = state.role === 'reviewer'
  const verdict = video ? video.verdict : null

  el('verdict').hidden = !video
  el('verdict').className = verdict ? verdict.status : ''
  el('verdict-buttons').hidden = !isReviewer
  el('verdict-changes').classList.toggle('chosen', verdict !== null && verdict.status === 'changes')
  el('verdict-approved').classList.toggle(
    'chosen',
    verdict !== null && verdict.status === 'approved'
  )

  el('verdict-text').textContent = verdict
    ? verdictLabel(verdict) + ', ' + clockTime(verdict.at)
    : isReviewer
      ? 'Your verdict on this draft'
      : 'No verdict from the reviewer yet'
}

function sendVerdict(status) {
  if (selectedId === null) return
  backend.send({ type: 'set-verdict', videoId: selectedId, status })
}

el('verdict-changes').onclick = () => sendVerdict('changes')
el('verdict-approved').onclick = () => sendVerdict('approved')

// --- People -----------------------------------------------------------------

function drawPresence() {
  const others = state.peersOnline
  el('presence').hidden = false
  el('presence').classList.toggle('online', others > 0)
  el('presence-text').textContent =
    others === 0
      ? 'Nobody else is online'
      : others === 1
        ? '1 other person online'
        : others + ' others online'
}

function drawMembers() {
  const rows = state.members.map((member) => {
    const isMe = member.key === state.myKey
    const row = create('li', 'person')
    row.append(
      create('span', isMe ? 'avatar mine' : 'avatar', member.role.charAt(0).toUpperCase()),
      create('span', '', isMe ? 'You' : capitalized(member.role)),
      create('span', 'role', member.role)
    )
    return row
  })
  el('members').replaceChildren(...rows)
}

// --- Notes ------------------------------------------------------------------

function drawNotes() {
  const video = selectedVideo()
  const notes = video ? notesOf(video.id) : []

  el('notes-title').textContent = video ? 'Notes on ' + video.name : 'Notes'
  el('notes-count').textContent = notes.length > 0 ? String(notes.length) : ''
  el('note-form').hidden = !video

  el('no-notes').hidden = notes.length > 0
  el('no-notes').textContent = video
    ? 'No notes yet. Pause on a moment and write the first one.'
    : 'Notes appear here once there is a draft.'

  const rows = notes.map((note) => {
    const row = create('li', 'note')
    row.dataset.id = note.id

    const header = create('header')
    header.append(
      create('span', 'time', timecode(note.time)),
      create('b', '', note.isMine ? 'You' : capitalized(note.authorRole)),
      create('time', '', clockTime(note.createdAt))
    )
    row.append(header, create('p', '', note.text))

    row.onclick = () => player.seek(note.time)
    return row
  })
  el('notes').replaceChildren(...rows)
}

// Called by the player as the video moves.
export function showMoment(time, currentNote) {
  el('note-time').textContent = timecode(time)

  for (const row of el('notes').children) {
    row.classList.toggle('current', currentNote !== null && row.dataset.id === currentNote.id)
  }
}

// --- Things the person does -------------------------------------------------

function addNote() {
  const text = el('note-input').value.trim()
  if (text === '' || selectedId === null) return

  backend.send({ type: 'add-note', videoId: selectedId, time: player.time(), text })
  el('note-input').value = ''
}

el('note-form').onsubmit = (event) => {
  event.preventDefault()
  addNote()
}

// Enter sends the note, Shift+Enter starts a new line.
el('note-input').onkeydown = (event) => {
  if (event.key !== 'Enter' || event.shiftKey) return
  event.preventDefault()
  addNote()
}

// The video stops when you start typing, so the note stays pinned to the
// moment you reacted to.
el('note-input').oninput = () => player.pause()

export function addVideos(files) {
  if (state === null || state.role !== 'host') return

  for (const file of files) {
    backend.send({ type: 'add-video', filePath: backend.pathOfFile(file) })
  }
  // Copying a large file takes a while; say so until the next state arrives.
  el('add-video').disabled = true
  el('add-video').textContent = 'Adding the draft…'
}

el('add-video').onclick = () => el('video-file').click()
el('video-file').onchange = () => {
  addVideos(el('video-file').files)
  el('video-file').value = ''
}
