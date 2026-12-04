// Two backends on a private test network: a host and a guest in one room.
// Nothing here touches the public network.

const test = require('brittle')
const b4a = require('b4a')
const crypto = require('hypercore-crypto')
const fs = require('fs')
const http = require('http')
const path = require('path')
const createTestnet = require('hyperdht/testnet')

const dispatch = require('../backend/spec/dispatch')
const { startBackend, stateWhen, roomWithVideo } = require('./helpers')

test('a new room has one member, the host', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)

  await host.createRoom()
  const state = await host.state()

  t.is(state.status, 'in-room')
  t.is(state.role, 'host')
  t.alike(roles(state), ['host'])
  t.is(state.invite, null)
})

test('a guest joins with an invite code and both see two members', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  const guest = await startBackend(t, bootstrap)

  await host.createRoom()
  await host.createInvite()
  const { invite } = await host.state()
  t.is(typeof invite, 'string')

  await guest.joinRoom(invite)

  const hostState = await stateWhen(host, (state) => state.members.length === 2)
  const guestState = await stateWhen(guest, (state) => state.members.length === 2)

  t.alike(roles(hostState), ['host', 'reviewer'])
  t.alike(hostState.members, guestState.members, 'both machines built the same member list')
  t.is(guestState.role, 'reviewer')
  t.is(hostState.invite, null, 'the invite is gone after one use')
  t.is(host.room.base.system.indexers.length, 1, 'the host stays the only indexer')
  t.is(hostState.peersOnline, 1, 'the host sees one person online')
  t.is(guestState.peersOnline, 1, 'so does the guest')
})

test('an operation only the host may send is ignored when a reviewer sends it', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  const guest = await startBackend(t, bootstrap)

  await host.createRoom()
  await host.createInvite()
  await guest.joinRoom((await host.state()).invite)
  await stateWhen(host, (state) => state.members.length === 2)

  // The guest skips our own checks and writes straight into their log.
  // Every machine runs the same apply function, so the guest's own copy of
  // the room already shows what all the others will decide.
  const stranger = { key: b4a.alloc(32, 1), role: 'reviewer' }
  await guest.room.base.append(dispatch.encode('@dailies/add-member', stranger))

  t.is((await guest.state()).members.length, 2)
})

test('a reviewer cannot invite', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  const guest = await startBackend(t, bootstrap)

  await host.createRoom()
  await host.createInvite()
  await guest.joinRoom((await host.state()).invite)

  await t.exception(guest.createInvite(), /Only the host can invite/)
})

test('the room is still there after a restart', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const dir = await t.tmp()

  const first = await startBackend(t, bootstrap, dir)
  await first.createRoom()
  await first.stop()

  const second = await startBackend(t, bootstrap, dir)
  const state = await second.state()

  t.is(state.status, 'in-room')
  t.is(state.role, 'host')
})

test('a guest can play the video the host added', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  const guest = await startBackend(t, bootstrap)

  await host.createRoom()
  await host.createInvite()
  await guest.joinRoom((await host.state()).invite)

  const original = crypto.randomBytes(300 * 1024)
  const filePath = path.join(await t.tmp(), 'draft.mp4')
  fs.writeFileSync(filePath, original)
  await host.addVideo(filePath)

  const { videos } = await stateWhen(guest, (state) => state.videos.length === 1)
  t.is(videos[0].name, 'draft.mp4')
  t.is(videos[0].size, original.byteLength)

  // The guest's link points at the guest's own machine, and the bytes behind
  // it arrive from the host on demand.
  const received = await download(videos[0].link)
  t.ok(b4a.equals(received, original), 'the guest got the same bytes')
})

test('the video log is unreadable without the key kept in the room', async (t) => {
  const { host, guest } = await roomWithVideo(t)
  const [video] = await guest.room.videos()

  // Somebody who learned the log's key but is not in the room: they can
  // download the blocks, and that is all they get.
  const log = guest.store.get({ key: video.blobKey })
  const stored = await log.get(0, { decrypt: false })
  await log.close()

  const plain = fs.readFileSync(host.lastImportedFile)
  t.absent(
    b4a.equals(stored.subarray(0, 64), plain.subarray(0, 64)),
    'stored block is not the file'
  )
  t.is(video.encryptionKey.byteLength, 32)
})

test('videos are listed in the order they were added', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  await host.createRoom()

  const dir = await t.tmp()
  for (const name of ['first.mp4', 'second.mov', 'third.mp4']) {
    fs.writeFileSync(path.join(dir, name), crypto.randomBytes(1024))
    await host.addVideo(path.join(dir, name))
    await new Promise((resolve) => setTimeout(resolve, 5)) // let the clock move
  }

  const names = (await host.state()).videos.map((video) => video.name)
  t.alike(names, ['first.mp4', 'second.mov', 'third.mp4'])
})

test('only video files are accepted', async (t) => {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  await host.createRoom()

  await t.exception(host.addVideo('/tmp/notes.txt'), /Not a video file/)
})

test('notes travel both ways and come back sorted by timecode', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)

  await guest.addNote({ videoId, time: 9000, text: 'Cut this pause' })
  await host.addNote({ videoId, time: 2000, text: 'Logo is too small' })

  const hostState = await stateWhen(host, (state) => state.notes.length === 2)
  const guestState = await stateWhen(guest, (state) => state.notes.length === 2)

  t.alike(
    hostState.notes.map((note) => [note.time, note.text, note.authorRole, note.isMine]),
    [
      [2000, 'Logo is too small', 'host', true],
      [9000, 'Cut this pause', 'reviewer', false]
    ]
  )
  t.alike(
    guestState.notes.map((note) => note.isMine),
    [false, true],
    'each side knows which notes are its own'
  )
})

test('a note cannot replace another note or point at a missing video', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)

  await host.addNote({ videoId, time: 1000, text: 'Original' })
  const [original] = (await stateWhen(guest, (state) => state.notes.length === 1)).notes

  // The guest writes straight into their log, reusing the host's note id.
  const forged = { id: original.id, videoId, time: 1000, text: 'Replaced', createdAt: 1 }
  await guest.room.base.append(dispatch.encode('@dailies/add-note', forged))
  const orphan = { id: 'orphan', videoId: 'no-such-video', time: 0, text: 'Hi', createdAt: 1 }
  await guest.room.base.append(dispatch.encode('@dailies/add-note', orphan))

  const { notes } = await guest.state()
  t.alike(
    notes.map((note) => note.text),
    ['Original']
  )
})

test('a reviewer approves a video and can change their mind', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)
  t.is((await host.state()).videos[0].verdict, null, 'no verdict at first')

  await guest.setVerdict({ videoId, status: 'changes' })
  let seen = await stateWhen(host, (state) => state.videos[0].verdict !== null)
  t.is(seen.videos[0].verdict.status, 'changes')

  await guest.setVerdict({ videoId, status: 'approved' })
  seen = await stateWhen(host, (state) => state.videos[0].verdict.status === 'approved')
  t.pass('the newer verdict replaced the older one')
})

test('the host cannot approve their own video', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)

  await t.exception(host.setVerdict({ videoId, status: 'approved' }), /Only a reviewer/)

  // Even written straight into the host's log, it is ignored by everybody.
  const forged = { videoId, status: 'approved', createdAt: 1 }
  await host.room.base.append(dispatch.encode('@dailies/set-verdict', forged))
  await guest.addNote({ videoId, time: 0, text: 'sync point' })
  const seen = await stateWhen(host, (state) => state.notes.length === 1)

  t.is(seen.videos[0].verdict, null)
})

test('an operation from a newer version is skipped, not fatal', async (t) => {
  const { host, guest, videoId } = await roomWithVideo(t)

  // Operation number 200 does not exist in this version.
  await guest.room.base.append(b4a.from([200, 1, 2, 3]))
  await guest.addNote({ videoId, time: 1000, text: 'Still working' })

  const seen = await stateWhen(host, (state) => state.notes.length === 1)
  t.is(seen.notes[0].text, 'Still working')
})

// --- Helpers ---------------------------------------------------------------

function download(link) {
  return new Promise((resolve, reject) => {
    const request = http.get(link, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => resolve(b4a.concat(chunks)))
    })
    request.on('error', reject)
  })
}

function roles(state) {
  return state.members.map((member) => member.role).sort()
}
