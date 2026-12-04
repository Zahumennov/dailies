// Where the bytes of the videos live, and how a player gets to them.
//
// A video is far too big for a room record, so it goes into its own log:
//   Hyperblobs    cuts a file into blocks and appends them to one Hypercore
//   Encryption    every block is encrypted with a key made on this machine;
//                 the key reaches other members only inside the room
//   Blob server   a web server that listens only on this machine (127.0.0.1)
//                 and serves any part of a blob over plain HTTP
//
// The player is an ordinary <video> element. It asks the blob server for the
// bytes it needs next, and the server fetches exactly those blocks from other
// peers. That is why playback can start before the download has finished.

const b4a = require('b4a')
const crypto = require('hypercore-crypto')
const fs = require('fs')
const path = require('path')
const Hyperblobs = require('hyperblobs')
const BlobServer = require('hypercore-blob-server')
const ReadyResource = require('ready-resource')

class VideoFiles extends ReadyResource {
  constructor(store) {
    super()

    // The log this machine writes its own videos to.
    this.core = store.get({ name: 'video-files' })
    this.blobs = new Hyperblobs(this.core)
    this.encryptionKey = null

    // Encryption keys of the logs we may serve, by log key. The server asks
    // this map before every request, so it serves room videos and nothing else.
    this.knownKeys = new Map()

    // The server reads logs through the store, so it can also serve videos
    // that other members wrote. Every link carries a random token created
    // here, so other programs on this machine cannot guess a working address.
    this.server = new BlobServer(store.session(), {
      resolve: (blobKey) => this._encryptionOf(blobKey)
    })
  }

  async _open() {
    await this.core.ready()
    this.encryptionKey = await this._loadOrCreateEncryptionKey()
    await this.core.setEncryptionKey(this.encryptionKey)

    await this.blobs.ready()
    await this.server.listen()
  }

  async _close() {
    await this.server.close()
    await this.blobs.close()
  }

  // Copies a file from disk into the log and returns the room record for it,
  // without the id.
  async import(filePath) {
    const name = path.basename(filePath)
    const type = BlobServer.getMimeType(name)
    if (!type || !type.startsWith('video/')) throw new Error('Not a video file: ' + name)

    const location = await this._copyIntoLog(filePath)
    return {
      name,
      type,
      blobKey: this.core.key,
      encryptionKey: this.encryptionKey,
      ...location
    }
  }

  // The address a <video> element on this machine can play the video from.
  link(video) {
    this.knownKeys.set(b4a.toString(video.blobKey, 'hex'), video.encryptionKey)

    const { blockOffset, blockLength, byteOffset, byteLength } = video
    return this.server.getLink(video.blobKey, {
      blob: { blockOffset, blockLength, byteOffset, byteLength },
      type: video.type
    })
  }

  _encryptionOf(blobKey) {
    const encryptionKey = this.knownKeys.get(b4a.toString(blobKey, 'hex'))
    return encryptionKey ? { key: blobKey, encryptionKey } : null
  }

  // The key has to survive restarts, or old videos could not be read again.
  // A Hypercore has a small local key-value store ("user data") that is kept
  // on disk and never sent to other peers, which is the right place for it.
  async _loadOrCreateEncryptionKey() {
    const saved = await this.core.getUserData('dailies/encryption-key')
    if (saved) return saved

    const created = crypto.randomBytes(32)
    await this.core.setUserData('dailies/encryption-key', created)
    return created
  }

  _copyIntoLog(filePath) {
    return new Promise((resolve, reject) => {
      const file = fs.createReadStream(filePath)
      const blob = this.blobs.createWriteStream()

      file.on('error', reject)
      blob.on('error', reject)
      // `blob.id` holds where the blob starts in the log and how long it is.
      blob.on('close', () => resolve(blob.id))

      file.pipe(blob)
    })
  }
}

module.exports = VideoFiles
