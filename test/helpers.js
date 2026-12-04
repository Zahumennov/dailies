// Shared by the test files: real backends on a private test network.

const Corestore = require('corestore')
const Hyperswarm = require('hyperswarm')
const crypto = require('hypercore-crypto')
const fs = require('fs')
const path = require('path')
const createTestnet = require('hyperdht/testnet')

const Backend = require('../backend')

async function startBackend(t, bootstrap, dir) {
  const store = new Corestore(dir || (await t.tmp()))
  const swarm = new Hyperswarm({ bootstrap })
  swarm.on('connection', (connection) => store.replicate(connection))

  const backend = new Backend(store, swarm)
  await backend.ready()

  backend.isStopped = false
  backend.stop = async () => {
    if (backend.isStopped) return
    backend.isStopped = true
    await backend.close()
    await swarm.destroy()
    await store.close()
  }
  t.teardown(backend.stop)

  return backend
}

// A host and a guest in one room that already holds one small video.
async function roomWithVideo(t) {
  const { bootstrap } = await createTestnet(3, t.teardown)
  const host = await startBackend(t, bootstrap)
  const guest = await startBackend(t, bootstrap)

  await host.createRoom()
  await host.createInvite()
  await guest.joinRoom((await host.state()).invite)

  const filePath = path.join(await t.tmp(), 'draft.mp4')
  fs.writeFileSync(filePath, crypto.randomBytes(1024))
  await host.addVideo(filePath)
  host.lastImportedFile = filePath

  const { videos } = await stateWhen(guest, (state) => state.videos.length === 1)
  return { host, guest, videoId: videos[0].id }
}

// Resolves with the first state that satisfies `isWanted`.
function stateWhen(backend, isWanted) {
  return new Promise((resolve) => {
    const check = async () => {
      const state = await stateOrNull(backend)
      if (state === null || !isWanted(state)) return
      backend.removeListener('change', check)
      resolve(state)
    }
    backend.on('change', check)
    check()
  })
}

// Several changes can start several checks at once. One of them finishes the
// test, and the others are still reading when the backend closes. Their
// answer is no longer wanted, so that one error is dropped.
async function stateOrNull(backend) {
  try {
    return await backend.state()
  } catch (error) {
    if (backend.isStopped) return null
    throw error
  }
}

module.exports = { startBackend, stateWhen, roomWithVideo }
