// What the terminal client prints. Every function here takes the backend's
// state and returns text; nothing reads the keyboard or touches the network,
// which keeps this file easy to test.

function timecode(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function megabytes(bytes) {
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

function author(note) {
  return note.isMine ? 'You' : note.authorRole.charAt(0).toUpperCase() + note.authorRole.slice(1)
}

function noteLine(note) {
  return '  ' + timecode(note.time).padEnd(6) + author(note).padEnd(10) + note.text
}

function verdictNote(video) {
  if (!video.verdict) return ''
  return video.verdict.status === 'approved' ? '   approved' : '   changes requested'
}

function presence(state) {
  if (state.peersOnline === 0) return 'Nobody else is online.'
  if (state.peersOnline === 1) return '1 other person online.'
  return state.peersOnline + ' others online.'
}

// The whole room, printed once on start and again on `drafts`.
function describeRoom(state) {
  if (state.status === 'no-room') return 'Not in a room. Start with `create` or `join <code>`.'
  if (state.status === 'joining') return 'Connecting to the host...'

  const lines = ['In the room as ' + state.role + '. ' + presence(state), '']

  if (state.videos.length === 0) lines.push('No drafts yet.')

  state.videos.forEach((video, index) => {
    const notes = state.notes.filter((note) => note.videoId === video.id)
    lines.push(index + 1 + '. ' + video.name + '   ' + megabytes(video.size) + verdictNote(video))
    lines.push(...notes.map(noteLine))
    if (notes.length === 0) lines.push('  no notes yet')
    lines.push('')
  })

  return lines.join('\n').trimEnd()
}

// What became different between two states, as lines to print. This is how
// a note written in the desktop app shows up here while you watch.
function describeChanges(before, after) {
  if (after.status !== 'in-room') return []
  if (before.status !== 'in-room') return [describeRoom(after)]

  const lines = []
  const known = (list, item) => list.some((other) => other.id === item.id)

  for (const video of after.videos) {
    if (!known(before.videos, video)) lines.push('New draft: ' + video.name)
  }

  for (const note of after.notes) {
    // Your own note was already confirmed when you typed it.
    if (known(before.notes, note) || note.isMine) continue
    const video = after.videos.find((candidate) => candidate.id === note.videoId)
    lines.push('New note on ' + video.name + ':', noteLine(note))
  }

  for (const video of after.videos) {
    const earlier = before.videos.find((candidate) => candidate.id === video.id)
    const changed =
      earlier && video.verdict && (!earlier.verdict || earlier.verdict.at !== video.verdict.at)
    if (changed) lines.push('Verdict on ' + video.name + ':' + verdictNote(video).trimEnd())
  }

  if (before.peersOnline !== after.peersOnline) lines.push(presence(after))
  if (before.invite !== null && after.invite === null) lines.push('The invite was used.')

  return lines
}

module.exports = { describeRoom, describeChanges, timecode }
