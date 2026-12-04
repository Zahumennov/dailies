// The Dailies backend: everything the app does that is not drawing a window.
//
// It needs only a Corestore and a Hyperswarm, and it knows nothing about
// Electron. That is what makes it shareable: the desktop worker, a terminal
// client and a mobile app can all create it the same way.
//
// For now one installation holds one room.

const b4a = require('b4a')
const crypto = require('hypercore-crypto')
const ReadyResource = require('ready-resource')

const Room = require('./room')
const VideoFiles = require('./video-files')

const NO_ROOM = 'no-room'
const JOINING = 'joining'
const IN_ROOM = 'in-room'

class Backend extends ReadyResource {
  constructor(store, swarm) {
    super()

    // A namespace keeps the room's logs apart from the ones the updater
    // stores in the same Corestore.
    this.store = store.namespace('dailies-room')
    this.swarm = swarm

    this.videoFiles = new VideoFiles(this.store)
    this.room = null
    this.status = NO_ROOM
  }

  async _open() {
    await this.videoFiles.ready()
    if (await Room.exists(this.store)) await this._enterRoom()
  }

  async _close() {
    if (this.room) await this.room.close()
    await this.videoFiles.close()
  }

  // --- Commands ------------------------------------------------------------

  async createRoom() {
    this._assertNoRoom()
    await this._enterRoom()
  }

  async joinRoom(invite) {
    this._assertNoRoom()
    await this._enterRoom({ invite: invite.trim() })
  }

  async createInvite() {
    if (this.status !== IN_ROOM) throw new Error('Create or join a room first')
    await this.room.createInvite()
  }

  // Copies the file into the app's own storage first, then tells the room.
  async addVideo(filePath) {
    if (this.status !== IN_ROOM) throw new Error('Create or join a room first')
    if (!this.room.isHost) throw new Error('Only the host can add videos')

    const video = await this.videoFiles.import(filePath)
    // The id and the time are made here, not while applying: applying must
    // give the same result on every machine, and a random number or a clock
    // would not.
    const id = b4a.toString(crypto.randomBytes(8), 'hex')
    await this.room.addVideo({ id, ...video, addedAt: Date.now() })
  }

  // `time` is the moment in the video the note is about, in milliseconds.
  async addNote({ videoId, time, text }) {
    if (this.status !== IN_ROOM) throw new Error('Create or join a room first')
    if (text.trim() === '') throw new Error('A note needs some text')

    const id = b4a.toString(crypto.randomBytes(8), 'hex')
    await this.room.addNote({ id, videoId, time: Math.round(time), text, createdAt: Date.now() })
  }

  // `status` is 'approved' or 'changes'.
  async setVerdict({ videoId, status }) {
    if (this.status !== IN_ROOM) throw new Error('Create or join a room first')
    await this.room.setVerdict({ videoId, status, createdAt: Date.now() })
  }

  // --- State ---------------------------------------------------------------

  // One plain object that describes everything a screen needs to draw.
  async state() {
    if (this.status !== IN_ROOM) return { status: this.status }

    const isHost = this.room.isHost
    return {
      status: this.status,
      role: isHost ? 'host' : 'reviewer',
      myKey: this.room.myKey,
      members: await this.room.members(),
      peersOnline: this.room.peersOnline,
      videos: await this._videosWithLinks(),
      notes: await this._notesWithAuthors(),
      invite: isHost ? await this.room.openInvite() : null
    }
  }

  // --- Internals -----------------------------------------------------------

  // Adds what a screen wants to show next to a note: who wrote it.
  async _notesWithAuthors() {
    const [notes, members] = await Promise.all([this.room.notes(), this.room.members()])
    const roles = new Map(members.map((member) => [member.key, member.role]))
    const myKey = this.room.myKey

    return notes.map((note) => ({
      id: note.id,
      videoId: note.videoId,
      time: note.time,
      text: note.text,
      createdAt: note.createdAt,
      authorRole: roles.get(note.author) || 'unknown',
      isMine: note.author === myKey
    }))
  }

  async _videosWithLinks() {
    const [videos, verdicts] = await Promise.all([this.room.videos(), this.room.verdicts()])
    const verdictOf = new Map(verdicts.map((verdict) => [verdict.videoId, verdict]))

    return videos.map((video) => ({
      id: video.id,
      name: video.name,
      size: video.byteLength,
      addedAt: video.addedAt,
      link: this.videoFiles.link(video),
      // null until a reviewer has decided
      verdict: verdictOf.has(video.id)
        ? { status: verdictOf.get(video.id).status, at: verdictOf.get(video.id).createdAt }
        : null
    }))
  }

  _assertNoRoom() {
    if (this.status !== NO_ROOM) throw new Error('This app is already in a room')
  }

  async _enterRoom(options) {
    const room = new Room(this.store, this.swarm, options)

    this.status = JOINING
    this._announce()

    try {
      await room.ready()
    } catch (err) {
      await room.close()
      this.status = NO_ROOM
      this._announce()
      throw err
    }

    this.room = room
    this.status = IN_ROOM
    room.on('update', () => this._announce())
    this._announce()
  }

  _announce() {
    this.emit('change')
  }
}

module.exports = Backend
