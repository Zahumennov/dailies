// The shape of everything a room stores. Run `npm run schema` after editing:
// it regenerates backend/spec/, which the room loads at run time.
//
// Three generators read this one description:
//   Hyperschema   -> binary encoding of each record
//   HyperDB       -> collections (tables) built from those records
//   Hyperdispatch -> the list of operations a member may append to the room

const path = require('path')
const Hyperschema = require('hyperschema')
const HyperdbBuilder = require('hyperdb/builder')
const Hyperdispatch = require('hyperdispatch')

const NAMESPACE = 'dailies'
const SCHEMA_DIR = path.join(__dirname, 'spec', 'schema')
const DB_DIR = path.join(__dirname, 'spec', 'db')
const DISPATCH_DIR = path.join(__dirname, 'spec', 'dispatch')

// --- Records ---------------------------------------------------------------

const hyperschema = Hyperschema.from(SCHEMA_DIR)
const records = hyperschema.namespace(NAMESPACE)

// A person in the room. `key` is the public key of the log they write to.
records.register({
  name: 'member',
  fields: [
    { name: 'key', type: 'buffer', required: true },
    { name: 'role', type: 'string', required: true } // 'host' or 'reviewer'
  ]
})

// An open invitation. `publicKey` lets the host check that a guest really
// holds the invite code; the code itself is never stored by guests.
records.register({
  name: 'invite',
  fields: [
    { name: 'id', type: 'buffer', required: true },
    { name: 'invite', type: 'buffer', required: true },
    { name: 'publicKey', type: 'buffer', required: true },
    { name: 'expires', type: 'int', required: true }
  ]
})

// The operation "add this person". When it answers an invite, `inviteId`
// names the invite to delete, which makes every invite single-use.
records.register({
  name: 'add-member-request',
  fields: [
    { name: 'key', type: 'buffer', required: true },
    { name: 'role', type: 'string', required: true },
    { name: 'inviteId', type: 'buffer' }
  ]
})

// A video in the room. The record is small: the bytes live in a separate log
// (see backend/video-files.js). `blobKey` names that log, `encryptionKey`
// decrypts it, and the four offset and length fields say where in the log
// this video sits. The room itself is encrypted, so only members ever see
// `encryptionKey`.
records.register({
  name: 'video',
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'name', type: 'string', required: true },
    { name: 'type', type: 'string', required: true }, // for example 'video/mp4'
    { name: 'blobKey', type: 'buffer', required: true },
    { name: 'encryptionKey', type: 'buffer', required: true },
    { name: 'blockOffset', type: 'uint', required: true },
    { name: 'blockLength', type: 'uint', required: true },
    { name: 'byteOffset', type: 'uint', required: true },
    { name: 'byteLength', type: 'uint', required: true },
    { name: 'addedAt', type: 'uint', required: true } // host's clock, milliseconds
  ]
})

// A note on a video. `time` is the moment in the video it is about, in
// milliseconds. `author` is the key of the log the note arrived in: the room
// fills it in while applying, so nobody can sign a note with another name.
records.register({
  name: 'note',
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'videoId', type: 'string', required: true },
    { name: 'time', type: 'uint', required: true },
    { name: 'text', type: 'string', required: true },
    { name: 'createdAt', type: 'uint', required: true },
    { name: 'author', type: 'buffer', required: true }
  ]
})

// The operation "add this note": a note without the author.
records.register({
  name: 'add-note-request',
  fields: [
    { name: 'id', type: 'string', required: true },
    { name: 'videoId', type: 'string', required: true },
    { name: 'time', type: 'uint', required: true },
    { name: 'text', type: 'string', required: true },
    { name: 'createdAt', type: 'uint', required: true }
  ]
})

// Added in 1.1.0. A released schema may only grow at the end: Hyperschema
// refuses to change what older versions already wrote, so new records,
// collections and operations are appended below the existing ones.

// A reviewer's decision on a video: 'approved' or 'changes'. One per video;
// a newer decision replaces the older one.
records.register({
  name: 'verdict',
  fields: [
    { name: 'videoId', type: 'string', required: true },
    { name: 'status', type: 'string', required: true },
    { name: 'createdAt', type: 'uint', required: true },
    { name: 'author', type: 'buffer', required: true }
  ]
})

// The operation "set the verdict": a verdict without the author.
records.register({
  name: 'set-verdict-request',
  fields: [
    { name: 'videoId', type: 'string', required: true },
    { name: 'status', type: 'string', required: true },
    { name: 'createdAt', type: 'uint', required: true }
  ]
})

Hyperschema.toDisk(hyperschema)

// --- Collections -----------------------------------------------------------

const hyperdb = HyperdbBuilder.from(SCHEMA_DIR, DB_DIR)
const db = hyperdb.namespace(NAMESPACE)

db.collections.register({
  name: 'members',
  schema: `@${NAMESPACE}/member`,
  key: ['key']
})

db.collections.register({
  name: 'invites',
  schema: `@${NAMESPACE}/invite`,
  key: ['id']
})

db.collections.register({
  name: 'videos',
  schema: `@${NAMESPACE}/video`,
  key: ['id']
})

db.collections.register({
  name: 'notes',
  schema: `@${NAMESPACE}/note`,
  key: ['id']
})

// An index keeps the same notes in a second order: by video, then by time.
// Reading it returns the notes of each video already sorted by timecode.
db.indexes.register({
  name: 'notes-by-video',
  collection: `@${NAMESPACE}/notes`,
  key: ['videoId', 'time']
})

db.collections.register({
  name: 'verdicts',
  schema: `@${NAMESPACE}/verdict`,
  key: ['videoId']
})

HyperdbBuilder.toDisk(hyperdb)

// --- Operations ------------------------------------------------------------

const hyperdispatch = Hyperdispatch.from(SCHEMA_DIR, DISPATCH_DIR, { offset: 0 })
const operations = hyperdispatch.namespace(NAMESPACE)

operations.register({ name: 'add-member', requestType: `@${NAMESPACE}/add-member-request` })
operations.register({ name: 'add-invite', requestType: `@${NAMESPACE}/invite` })
operations.register({ name: 'add-video', requestType: `@${NAMESPACE}/video` })
operations.register({ name: 'add-note', requestType: `@${NAMESPACE}/add-note-request` })
operations.register({
  name: 'set-verdict',
  requestType: `@${NAMESPACE}/set-verdict-request`
})

Hyperdispatch.toDisk(hyperdispatch)
