// Turns one typed line into a call to the backend and returns the text to
// print. The backend is the same object the desktop app uses.

const { describeRoom } = require('./screen')

const HELP = [
  'Commands:',
  '  drafts                      show drafts and their notes',
  '  note <draft> <m:ss> <text>  add a note, for example: note 1 0:27 Too loud here',
  '  approve <draft>             approve a draft (reviewers only)',
  '  changes <draft>             ask for changes to a draft (reviewers only)',
  '  invite                      make an invite code (host only)',
  '  add <path to video>         add a draft (host only)',
  '  quit'
].join('\n')

// "1:23" -> 83000 milliseconds. Returns null for anything else.
function parseTimecode(text) {
  const match = /^(\d+):([0-5]\d)$/.exec(text)
  return match ? (Number(match[1]) * 60 + Number(match[2])) * 1000 : null
}

async function addNote(backend, [draftNumber, timeText, ...words]) {
  const { videos } = await backend.state()
  const video = videos[Number(draftNumber) - 1]
  const time = parseTimecode(timeText || '')

  if (!video) return 'No draft with that number. Type `drafts` to see them.'
  if (time === null) return 'Write the time as minutes:seconds, for example 0:27.'

  await backend.addNote({ videoId: video.id, time, text: words.join(' ') })
  return 'Added at ' + timeText + '.'
}

async function setVerdict(backend, draftNumber, status) {
  const { videos } = await backend.state()
  const video = videos[Number(draftNumber) - 1]
  if (!video) return 'No draft with that number. Type `drafts` to see them.'

  await backend.setVerdict({ videoId: video.id, status })
  return status === 'approved' ? 'Approved.' : 'Changes requested.'
}

async function showInvite(backend) {
  await backend.createInvite()
  const { invite } = await backend.state()
  return 'Send this code to your reviewer. It works once.\n' + invite
}

// Returns the text to print, or null when the person asked to quit.
async function run(line, backend) {
  const [name, ...rest] = line.trim().split(/\s+/)

  try {
    if (name === '') return ''
    if (name === 'quit' || name === 'exit') return null
    if (name === 'help') return HELP
    if (name === 'drafts') return describeRoom(await backend.state())
    if (name === 'note') return await addNote(backend, rest)
    if (name === 'approve') return await setVerdict(backend, rest[0], 'approved')
    if (name === 'changes') return await setVerdict(backend, rest[0], 'changes')
    if (name === 'invite') return await showInvite(backend)
    if (name === 'add') {
      await backend.addVideo(rest.join(' '))
      return 'Added.'
    }
    return 'Unknown command. Type `help`.'
  } catch (err) {
    return err.message
  }
}

module.exports = { run, parseTimecode, HELP }
