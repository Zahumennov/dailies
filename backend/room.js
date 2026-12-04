// A review room: the shared, encrypted state of one group of people.
//
// Based on the official `pear-video-stream` example (workers/video-room.js).
// What we changed: reviewers are added without the indexer role, invites are
// single-use, and only the host may invite or add members.
//
// How the pieces fit:
//   Autobase      every member writes to their own log; Autobase merges the
//                 logs into one order that is the same on every machine
//   HyperDB       the merged log is turned into collections we can query
//   BlindPairing  lets a guest holding an invite code find the host and
//                 receive the room key and the encryption key

const Autobase = require('autobase')
const b4a = require('b4a')
const BlindPairing = require('blind-pairing')
const HyperDB = require('hyperdb')
const ReadyResource = require('ready-resource')
const z32 = require('z32')

const dispatch = require('./spec/dispatch')
const db = require('./spec/db')

const MEMBERS = '@dailies/members'
const INVITES = '@dailies/invites'
const VIDEOS = '@dailies/videos'
const NOTES = '@dailies/notes'
const NOTES_BY_VIDEO = '@dailies/notes-by-video'
const VERDICTS = '@dailies/verdicts'
const ADD_MEMBER = '@dailies/add-member'
const ADD_INVITE = '@dailies/add-invite'
const ADD_VIDEO = '@dailies/add-video'
const ADD_NOTE = '@dailies/add-note'
const SET_VERDICT = '@dailies/set-verdict'

const MAX_NOTE_LENGTH = 2000
const VERDICT_STATUSES = ['approved', 'changes']

const HOST = 'host'
const REVIEWER = 'reviewer'

class Room extends ReadyResource {
  // Pass `invite` to join somebody's room. Without it we reopen the room
  // already saved in `store`, or create a new one if there is none.
  constructor(store, swarm, { invite = null } = {}) {
    super()

    this.store = store
    this.swarm = swarm
    this.invite = invite

    this.pairing = new BlindPairing(swarm)
    this.inviteListener = null
    this.base = null

    this.router = new dispatch.Router()
    this.router.add(ADD_MEMBER, (request, context) => this._applyAddMember(request, context))
    this.router.add(ADD_INVITE, (invite, context) => this._applyAddInvite(invite, context))
    this.router.add(ADD_VIDEO, (video, context) => this._applyAddVideo(video, context))
    this.router.add(ADD_NOTE, (request, context) => this._applyAddNote(request, context))
    this.router.add(SET_VERDICT, (request, context) => this._applySetVerdict(request, context))
  }

  // True when this store already holds a room. Autobase writes the room key
  // into its local log under 'referrer' the first time a room is opened.
  static async exists(store) {
    const local = Autobase.getLocalCore(store)
    await local.ready()
    const roomKey = await local.getUserData('referrer')
    await local.close()
    return roomKey !== null
  }

  get view() {
    return this.base.view
  }

  get key() {
    return this.base.key
  }

  // This member's own key, in the same text form `members()` returns.
  get myKey() {
    return z32.encode(this.base.local.key)
  }

  // How many other members this machine is connected to right now. Every
  // member replicates the room's view, so its peers are the people online.
  get peersOnline() {
    return this.view.core.peers.length
  }

  // The host is the member whose own log started the room, so the room key
  // and the host's log key are the same value.
  get isHost() {
    return b4a.equals(this.base.local.key, this.base.key)
  }

  async _open() {
    // When joining, this waits until the host answers the invite.
    const keys = this.invite ? await this._redeemInvite() : {}

    this.base = new Autobase(this.store, keys.key, {
      encrypt: true,
      encryptionKey: keys.encryptionKey,
      open: (store) => HyperDB.bee(store.get('view'), db, { extension: false, autoUpdate: true }),
      close: (view) => view.close(),
      apply: (nodes, view, host) => this._apply(nodes, view, host)
    })
    this.base.on('update', () => this.emit('update'))
    await this.base.ready()

    this.view.core.on('peer-add', () => this.emit('update'))
    this.view.core.on('peer-remove', () => this.emit('update'))

    this.swarm.join(this.base.discoveryKey)

    if (this.isHost) {
      await this._registerHost()
      this._listenForGuests()
    } else {
      await this._waitUntilWritable()
    }
  }

  async _close() {
    if (this.inviteListener) await this.inviteListener.close()
    await this.pairing.close()
    if (this.base) await this.base.close()
  }

  // --- Reading -------------------------------------------------------------

  async members() {
    const members = await this.view.find(MEMBERS).toArray()
    return members.map((member) => ({ key: z32.encode(member.key), role: member.role }))
  }

  // Oldest first. The room holds a handful of videos, so sorting them here is
  // simpler than keeping a database index for it.
  async videos() {
    const videos = await this.view.find(VIDEOS).toArray()
    return videos.sort((a, b) => a.addedAt - b.addedAt)
  }

  // Sorted by video, then by timecode: the order of the index.
  async notes() {
    const notes = await this.view.find(NOTES_BY_VIDEO).toArray()
    return notes.map((note) => ({ ...note, author: z32.encode(note.author) }))
  }

  verdicts() {
    return this.view.find(VERDICTS).toArray()
  }

  // --- Writing -------------------------------------------------------------

  async addVideo(video) {
    if (!this.isHost) throw new Error('Only the host can add videos')
    await this.base.append(dispatch.encode(ADD_VIDEO, video))
  }

  // Any member may add a note: this is what reviewers are in the room for.
  async addNote(note) {
    await this.base.append(dispatch.encode(ADD_NOTE, note))
  }

  // The verdict belongs to reviewers: the host does not approve their own work.
  async setVerdict(verdict) {
    if (this.isHost) throw new Error('Only a reviewer can give a verdict')
    await this.base.append(dispatch.encode(SET_VERDICT, verdict))
  }

  // --- Inviting (host side) ------------------------------------------------

  // The invite code waiting for a guest, or null. It becomes null again as
  // soon as a guest has used it.
  async openInvite() {
    const open = await this.view.findOne(INVITES, {})
    return open ? z32.encode(open.invite) : null
  }

  // Makes an invite code to send to a guest. While one is still unused,
  // asking again changes nothing.
  async createInvite() {
    if (!this.isHost) throw new Error('Only the host can invite')
    if (await this.openInvite()) return

    const { id, invite, publicKey, expires } = BlindPairing.createInvite(this.base.key)
    await this.base.append(dispatch.encode(ADD_INVITE, { id, invite, publicKey, expires }))
  }

  _listenForGuests() {
    this.inviteListener = this.pairing.addMember({
      discoveryKey: this.base.discoveryKey,
      onadd: (request) => this._answerGuest(request)
    })
  }

  async _answerGuest(request) {
    const invite = await this.view.get(INVITES, { id: request.inviteId })
    if (!invite) return

    // Throws unless the guest proved they hold the code for this invite.
    const guestKey = request.open(invite.publicKey)

    await this.base.append(
      dispatch.encode(ADD_MEMBER, { key: guestKey, role: REVIEWER, inviteId: invite.id })
    )

    // The two keys travel inside the pairing reply, encrypted for this guest.
    request.confirm({ key: this.base.key, encryptionKey: this.base.encryptionKey })
  }

  async _registerHost() {
    const registered = await this.view.get(MEMBERS, { key: this.base.key })
    if (registered) return
    await this.base.append(dispatch.encode(ADD_MEMBER, { key: this.base.key, role: HOST }))
  }

  // --- Joining (guest side) ------------------------------------------------

  async _redeemInvite() {
    const localKey = await Autobase.getLocalKey(this.store)

    return new Promise((resolve) => {
      this.pairing.addCandidate({
        invite: z32.decode(this.invite),
        userData: localKey, // tells the host which log to accept as a writer
        onadd: resolve
      })
    })
  }

  _waitUntilWritable() {
    if (this.base.writable) return Promise.resolve()

    return new Promise((resolve) => {
      const check = () => {
        if (!this.base.writable) return
        this.base.removeListener('update', check)
        resolve()
      }
      this.base.on('update', check)
    })
  }

  // --- Applying operations -------------------------------------------------
  //
  // Autobase calls `_apply` with the merged operations, in the same order on
  // every machine. Everything here must depend only on its inputs: no clock,
  // no random numbers, or two machines would build different rooms.

  async _apply(nodes, view, host) {
    for (const node of nodes) {
      // An operation this version cannot read was written by a newer Dailies.
      // It is skipped, so an older app keeps working in a room where somebody
      // has already updated.
      const operation = this._decode(node.value)
      if (operation === null) continue

      const context = { view, host, author: node.from.key }
      await this.router.dispatch(operation, context)
    }
    await view.flush()
  }

  _decode(value) {
    try {
      return dispatch.decode(value)
    } catch {
      return null
    }
  }

  _isFromHost(context) {
    return b4a.equals(context.author, context.host.key)
  }

  async _applyAddMember(request, context) {
    if (!this._isFromHost(context)) return

    if (request.role === REVIEWER) {
      // indexer: false means a reviewer writes notes but does not take part
      // in confirming their order. With two indexers the room would need both
      // online to confirm anything; this way the host alone is enough.
      await context.host.addWriter(request.key, { indexer: false })
    }

    if (request.inviteId) await context.view.delete(INVITES, { id: request.inviteId })
    await context.view.insert(MEMBERS, { key: request.key, role: request.role })
  }

  async _applyAddVideo(video, context) {
    if (!this._isFromHost(context)) return
    await context.view.insert(VIDEOS, video)
  }

  // Members are not trusted here the way the host is, so a note is checked
  // before it is stored. A note that fails a check is skipped, on every
  // machine alike.
  async _applyAddNote(request, context) {
    const text = request.text.trim()
    if (text.length === 0 || text.length > MAX_NOTE_LENGTH) return

    const video = await context.view.get(VIDEOS, { id: request.videoId })
    if (!video) return

    // Inserting under an id that is taken would replace somebody's note.
    const taken = await context.view.get(NOTES, { id: request.id })
    if (taken) return

    await context.view.insert(NOTES, { ...request, text, author: context.author })
  }

  async _applySetVerdict(request, context) {
    if (!VERDICT_STATUSES.includes(request.status)) return

    const video = await context.view.get(VIDEOS, { id: request.videoId })
    if (!video) return

    const member = await context.view.get(MEMBERS, { key: context.author })
    if (!member || member.role !== REVIEWER) return

    // The collection is keyed by video, so this replaces an earlier verdict.
    await context.view.insert(VERDICTS, { ...request, author: context.author })
  }

  async _applyAddInvite(invite, context) {
    if (!this._isFromHost(context)) return
    await context.view.insert(INVITES, invite)
  }
}

module.exports = Room
