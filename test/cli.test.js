// The terminal client drives the same backend as the desktop app.
// These tests type lines into it and look at what the other side receives.

const test = require('brittle')

const { run, parseTimecode } = require('../cli/commands')
const { describeRoom, describeChanges } = require('../cli/screen')
const { stateWhen, roomWithVideo } = require('./helpers')

test('a note typed in the terminal reaches the host', async (t) => {
  const { host, guest } = await roomWithVideo(t)

  const reply = await run('note 1 0:27 Music comes in too loud', guest)
  t.is(reply, 'Added at 0:27.')

  const { notes } = await stateWhen(host, (state) => state.notes.length === 1)
  t.is(notes[0].time, 27000)
  t.is(notes[0].text, 'Music comes in too loud')
  t.is(notes[0].authorRole, 'reviewer')
})

test('the terminal shows a note the moment the host writes it', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)
  const before = await guest.state()

  await host.addNote({ videoId, time: 3000, text: 'Logo is too small' })
  const after = await stateWhen(guest, (state) => state.notes.length === 1)

  t.alike(describeChanges(before, after), [
    'New note on draft.mp4:',
    '  0:03  Host      Logo is too small'
  ])
  t.ok(describeRoom(after).includes('1. draft.mp4'))
})

test('a verdict typed in the terminal reaches the host', async (t) => {
  const { host, guest } = await roomWithVideo(t)

  t.is(await run('approve 1', guest), 'Approved.')
  const seen = await stateWhen(host, (state) => state.videos[0].verdict !== null)

  t.is(seen.videos[0].verdict.status, 'approved')
  t.ok(describeRoom(seen).includes('draft.mp4   0.0 MB   approved'))
  t.is(await run('approve 1', host), 'Only a reviewer can give a verdict')
})

test('mistyped commands get an explanation, not a crash', async (t) => {
  const { guest } = await roomWithVideo(t)

  t.is(
    await run('note 9 0:01 text', guest),
    'No draft with that number. Type `drafts` to see them.'
  )
  t.is(await run('note 1 soon text', guest), 'Write the time as minutes:seconds, for example 0:27.')
  t.is(await run('invite', guest), 'Only the host can invite')
  t.is(await run('dance', guest), 'Unknown command. Type `help`.')
  t.is(await run('quit', guest), null)
})

test('timecodes are read as minutes and seconds', (t) => {
  t.is(parseTimecode('0:27'), 27000)
  t.is(parseTimecode('12:05'), 725000)
  t.is(parseTimecode('1:75'), null)
  t.is(parseTimecode('soon'), null)
})
