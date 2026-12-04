<p align="center">
  <img src="design/icon.png" width="120" alt="Dailies icon: a letter D with a playhead through its spine" />
</p>

# Dailies

A private review room for video drafts. You drop a video in, send one invite code, and your reviewer watches it straight from your laptop and leaves notes pinned to the exact second. There is no upload, no account and no server in between.

![The reviewer's window: the draft, its timeline with note flags, the notes and the verdict](docs/screenshot.png)

**Watch the 3-minute walkthrough:** https://youtu.be/wxUTM1uqpKA

In film, _dailies_ are the raw footage of the day, watched together the next morning. This app is for the same moment in any video work: the draft is not ready to publish, it is too big or too private for a public link, and you need one person to tell you what to fix.

Dailies is a desktop app built on [Pear](https://docs.pears.com) and the Holepunch stack. It installs from a `pear://` link and updates itself over the same peer-to-peer network.

## Install

Dailies currently ships for **macOS on Apple Silicon** (M1 or newer).

```sh
curl -fsSL https://install.pears.com/pear.sh | sh
mkdir -p ~/Applications
~/.local/bin/pear install pear://1gm9qcq9irht9hty4mdggtcgibgj9mysdi9izgh34edw5icikoto
open ~/Applications/Dailies.app
```

The first line installs the `pear` command line tool. The second line matters on a Mac where `~/Applications` does not exist yet: `pear install` fails there without it ([finding 1](docs/findings.md#1-pear-install-fails-on-a-fresh-macos-account)).

On a clean Mac this took about a minute and a half from an empty terminal to the app window. The build is not signed with an Apple Developer ID; on the test Mac it opened without a Gatekeeper dialog. If macOS does object, right-click the app and choose Open.

A `pear://` link works only while at least one machine that holds the app is online. While I was building and testing Dailies, a small server ran `pear seed` around the clock (see [the seeder](#the-seeder-used-during-testing)). That server is switched off now, so if the link does not resolve, run the app from source: see [Develop](#develop).

## Try it

You need two copies of the app to see anything interesting. The easiest way is a friend's Mac. Without one, open two copies on your own Mac, each with its own data folder:

```sh
open -n ~/Applications/Dailies.app --args --storage /tmp/dailies-host --place left
open -n ~/Applications/Dailies.app --args --storage /tmp/dailies-reviewer --place right
```

1. In the first window choose **Create a room**, then drop a video file onto the window (MP4 or MOV, H.264 or HEVC).
2. Click **Invite** and copy the code.
3. In the second window paste the code and click **Join**. It takes a few seconds.
4. Click the draft in the second window. It starts playing while it is still arriving.
5. Pause anywhere, write a note, press Enter. The note appears in the first window with a flag on the timeline. Click the note to jump to its moment.
6. In the reviewer's window click **Approve** or **Needs changes**.

## What it does

- **Rooms by invite.** One code lets one person in, then stops working.
- **Streaming from the author's laptop.** Playback starts in under a second on a 1080p clip, before the file has finished arriving. Seeking fetches only the part you jump to.
- **Notes pinned to the timecode.** They sync both ways in a fraction of a second, show as flags on the timeline, and pop up over the frame when playback reaches them.
- **A verdict.** The reviewer marks a draft as approved or as needing changes (added in 1.1.0 and delivered as a live update).
- **Encrypted.** The room and the video are encrypted on disk and on the wire. Only people in the room hold the keys.
- **Updates itself.** A running app notices a new release within seconds and offers to restart.
- **A terminal client.** The same room from a terminal, on the same backend code.

## How it is built

Each piece below is an open-source module from [Holepunch](https://github.com/holepunchto). The second column is what it does; the third is why Dailies needs it.

| Building block                             | What it is                                                                                               | Why it is here                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Hypercore**                              | An append-only log. Only the key holder can add to it; every block is verified, so any peer can serve it | Every piece of data in Dailies is a Hypercore: the room, each member's writes, the video                   |
| **Corestore**                              | Stores many Hypercores in one folder and replicates them over one connection                             | One line, `store.replicate(connection)`, keeps everything in sync                                          |
| **Hyperswarm**                             | Finds peers by topic in a DHT and connects them directly, through home routers                           | No server has to introduce the two laptops                                                                 |
| **Autobase**                               | Merges the logs of several writers into one order that is the same on every machine                      | Author and reviewer both write; neither machine is "the server"                                            |
| **HyperDB** (+ Hyperschema, Hyperdispatch) | A database with typed collections and indexes on top of the merged log                                   | Notes come back sorted by video and timecode from an index, with no sorting code                           |
| **blind-pairing**                          | Lets a guest who holds an invite find the host and receive the room keys                                 | The invite code is all a reviewer needs                                                                    |
| **Hyperblobs** + **hypercore-blob-server** | Stores large files as blocks in a Hypercore and serves any byte range over local HTTP                    | A plain `<video>` element plays a file that lives on another laptop                                        |
| **pear-runtime**                           | Embeds Pear's over-the-air updater in the app                                                            | New versions arrive peer to peer, without an update server                                                 |
| **Bare**                                   | A small JavaScript runtime for desktop and mobile                                                        | The backend runs on it, so the same code can run in a terminal or a phone                                  |
| **Electron**                               | The window                                                                                               | Only the window: it never touches the network or the data. Started from the `hello-pear-electron` template |

Exact versions are pinned in [package.json](package.json).

### Three processes, one backend

```mermaid
flowchart LR
  subgraph desktop["Dailies desktop app"]
    renderer["Window<br/>renderer/<br/>draws state, sends commands"]
    main["Electron main<br/>electron/<br/>thin relay"]
    worker["Bare worker<br/>workers/main.js<br/>updater + backend"]
    renderer <-- "window.bridge" --> main
    main <-- "pipe: text messages" --> worker
  end

  subgraph shared["backend/ (shared by every client)"]
    backend["index.js  commands and state"]
    room["room.js  Autobase + HyperDB + pairing"]
    videos["video-files.js  Hyperblobs + blob server"]
    backend --> room
    backend --> videos
  end

  cli["Terminal client<br/>cli/"] --> backend
  worker --> backend
  room <-- "Hyperswarm, encrypted" --> peer["The other member's laptop"]
  videos <-- "Hyperswarm, encrypted" --> peer
```

The window is sandboxed and can do exactly two things: send a command and receive the state. The backend sends its **whole state** after every change, never a diff, so the window only ever draws what it was last told. That made the terminal client cheap: it is a different way of printing the same state.

The protocol between a screen and the backend is small enough to read in one sitting: [backend/channel.js](backend/channel.js).

### The path of one note

What happens between the reviewer pressing Enter and the note showing up on the author's screen:

```mermaid
sequenceDiagram
  participant W as Reviewer's window
  participant B as Reviewer's backend
  participant N as Network (Hyperswarm)
  participant A as Author's backend
  participant V as Author's window

  W->>B: add-note { videoId, time: 12000, text }
  B->>B: append the operation to the reviewer's own log
  B->>B: Autobase applies it: checks, then writes to HyperDB
  B-->>W: new state (the note is there)
  B->>N: replicate the new block
  N->>A: block arrives, signature verified
  A->>A: Autobase applies the same operation, same checks
  A-->>V: new state (the note is there)
  V->>V: draw the note and a flag at 60% of the timeline
```

Two details carry most of the design:

1. **The same `apply` function runs on every machine.** It takes the merged operations in order and builds the database. It may depend only on its input: no clock, no random numbers. That is why two laptops end up with identical rooms without ever talking about "the current state".
2. **The author of a note is taken from the log it arrived in**, not from the note. A member cannot sign a note with somebody else's name, because they cannot write to somebody else's log.

### Who may do what

The checks live in `apply` in [backend/room.js](backend/room.js), so they hold even if someone bypasses the app and writes to their log directly. The tests do exactly that.

| Action                        | Host    | Reviewer |
| ----------------------------- | ------- | -------- |
| Add a video                   | yes     | ignored  |
| Create an invite, add members | yes     | ignored  |
| Add a note                    | yes     | yes      |
| Give a verdict                | ignored | yes      |
| Replace someone else's note   | ignored | ignored  |

### What is encrypted

- The room (members, notes, verdicts, video records) is an encrypted Autobase.
- Each member's video log is encrypted with its own 32-byte key. That key travels only inside the room, in the record of each video.
- Every connection is end-to-end encrypted by Hyperswarm.
- The invite code does not contain the keys. They are sent in reply, after the host has checked that the guest holds a valid invite.

The local blob server binds to `127.0.0.1`, puts a random token in every link, and serves only logs that the room has named.

## Releases and updates

Pear v3 has no `pear release`. A release is a sequence of commands, and this is the one Dailies uses:

```sh
npm version patch --no-git-tag-version      # the updater only moves to a higher version
npm run make                                # build Dailies.app
pear build --package=./package.json \
  --darwin-arm64-app ./out/Dailies-darwin-arm64/Dailies.app \
  --target ../deploy/dailies-<version>      # the deployment folder, outside the repository
pear stage --dry-run <stage link> ../deploy/dailies-<version>   # read the diff first
pear stage <stage link> ../deploy/dailies-<version>             # development line
pear provision <stage verlink> <release link> <release verlink>  # release line
pear seed <release link>                                        # until the server has it
```

There are two links on purpose. **Stage** is the development line: every attempt goes there and its history grows. **Provision** copies one checked version onto a separate release link, without the history. Users get only the release link, and the app follows only that link for updates, so nobody receives a build I have not checked.

The third step in a team is `pear multisig`: a release has to be signed by a quorum of people's keys instead of one laptop's. It needs at least three machines, so for this project it is described here and not used.

### The seeder used during testing

Peer-to-peer does not mean "always available". Someone has to be online holding the data. During testing that was a $6 server running one systemd service (it is switched off now):

```ini
[Service]
Environment=HOME=/root
ExecStart=/root/.local/bin/pear seed --json pear://1gm9qcq9irht9hty4mdggtcgibgj9mysdi9izgh34edw5icikoto
Restart=always
```

It holds the app, never the rooms. It had each new version within 12 seconds of `pear provision`.

### Releases so far

| Version | What changed                                                 | Files changed of 1,705 |
| ------- | ------------------------------------------------------------ | ---------------------- |
| 1.0.0   | Rooms, video, notes, timeline                                | first release          |
| 1.1.0   | Reviewer verdicts                                            | 22                     |
| 1.1.1   | Fix for an empty window after an update restart              | 11                     |
| 1.1.2   | Layout for half a screen, `--place left` and `--place right` | 11                     |
| 1.1.3   | Playback speed: 1×, 1.5×, 2×                                 | 11                     |
| 1.1.4   | No false error while the app restarts for an update          | 9                      |

The first two updates were delivered live to two running Macs. A room created in 1.0.0 opened in 1.1.0 with its video and notes, and a host on 1.1.0 shared a room with a reviewer still on 1.0.0. The schema may only grow at the end (Hyperschema enforces it), which is what keeps old data readable.

## One backend, several clients

Everything in [backend/](backend/) needs a Corestore and a Hyperswarm and nothing else. It has no idea what is drawing it.

**Desktop.** The Bare worker in [workers/main.js](workers/main.js) creates the backend next to the updater.

**Terminal.** [cli/](cli/) is about 200 lines and did not require a single change to `backend/`. It runs on Bare:

```sh
npm run setup
npm run cli -- join <invite code>
```

```text
In the room as reviewer. 1 other person online.

1. teaser_v3.mp4   1.0 MB   approved
  0:03  Host      Logo lands too early. Hold the black for half a second.
  0:12  You       Cut this pause, the line lands better without it.

> note 1 0:27 Music comes in too loud here
Added at 0:27.
```

A desktop window and a terminal client have been in one room together, exchanging notes and verdicts.

**Mobile, next.** The room, the commands and the protocol would move to a phone unchanged: Bare runs inside iOS and Android apps through Bare Kit, and the worker already carries the template's hooks for it. What a mobile client needs is a new screen and a check of one file, [backend/video-files.js](backend/video-files.js), because a phone hands over videos differently and plays local HTTP under stricter rules. I have not run it on a phone, so this is a plan, not a claim.

## Develop

```sh
git clone <this repository>
cd dailies
npm run setup     # packages, the Electron binary, helpers for the dmg maker
npm start         # the app in development mode, updates off
```

Two development copies in one room:

```sh
npm start -- --storage /tmp/dailies-a
npm start -- --storage /tmp/dailies-b
```

| Command             | What it does                                                 |
| ------------------- | ------------------------------------------------------------ |
| `npm test`          | The tests, on Bare                                           |
| `npm run test:node` | The same tests, on Node                                      |
| `npm run lint`      | Prettier and lunte, with Holepunch's shared config           |
| `npm run schema`    | Regenerate `backend/spec/` after editing `backend/schema.js` |
| `npm run cli`       | The terminal client                                          |
| `npm run icon`      | Rebuild `build/icon.icns` from `design/icon.svg`             |
| `npm run make`      | Build `Dailies.app` and a `.dmg` into `out/`                 |

The tests start real backends on a private test DHT, so they never touch the public network: a host and a guest join one room, exchange notes and verdicts, stream a file and compare the bytes, and try to cheat by writing forbidden operations straight into their logs.

### Where things live

```text
backend/            everything that is not a window; shared by all clients
  schema.js           the shape of the data; generates spec/
  room.js             the room: Autobase, HyperDB, invites, permission checks
  video-files.js      video bytes: Hyperblobs, encryption, local blob server
  index.js            commands (createRoom, addNote, ...) and one state object
  channel.js          JSON commands in, state out, over any text channel
workers/main.js     Bare worker: updater + backend for the desktop app
electron/           Electron main and preload: a relay, nothing more
renderer/           the window
  tokens.css          every colour, font and size, named once
  app.js              screens, invite dialog, drag and drop
  room.js             drafts, notes, verdict, people
  player.js           frame, timecode, timeline
  frames.js           still frames for thumbnails and the filmstrip
cli/                the terminal client
test/               tests for the backend and the terminal client
design/             the icon as SVG and the script that builds the .icns
docs/findings.md    bugs and rough edges I hit in Pear
```

## Decisions and trade-offs

- **Start from the template, port the room from the example.** The room is based on the official [`pear-video-stream`](https://github.com/holepunchto/pear-docs) example. The app is based on `hello-pear-electron`, because the example is two Electron majors behind the template and has no updater wiring. Three things were changed on the way over; see the next point.
- **Reviewers are writers, not indexers.** In the example every guest becomes an indexer, so with two people the room needs both online to confirm new entries. In Dailies the host is the only indexer. The price: nothing is confirmed while the host is offline. That is acceptable here, because without the host there is no video to watch either.
- **Invites are single-use.** The operation that adds a member also deletes the invite.
- **The video is encrypted separately.** The example streams an unencrypted blob log from an encrypted room. Anyone in the room can watch the video either way; the second lock is for the case where the log's address leaks, or where a machine that is not in the room stores a copy.
- **Whole state, never diffs.** It costs a little more traffic over a local pipe and removes a whole class of bugs where two views of the room disagree.
- **`delay: 0` on the updater.** The default waits up to an hour so a large fleet does not hit the seeder at once. For a small app an update that takes an hour to appear looks broken.
- **No Apple Developer ID.** Tested on a second Mac before deciding: `pear install` leaves no quarantine flag and the app opened without a dialog.
- **A video element, not a custom decoder.** It plays what Chromium plays. That keeps the player to a few dozen lines and is the reason ProRes is on the list below.

## Where it stops today, and what comes next

- **macOS on Apple Silicon only.** `pear build` takes Windows and Linux builds through the same command; this is a matter of building and testing them.
- **The author's laptop has to be on** for a reviewer to load video they have not watched yet. Next: a blind peer, an always-on machine that stores the encrypted room and video without being able to read them. The video log is already encrypted for this.
- **ProRes does not play.** Many editors export it by default. Chromium plays the sound and no picture, and the app says so. Next: transcode on import, or a proxy file.
- **The file is copied.** Adding a 1 GB draft takes another 1 GB in the app's storage.
- **One room per installation.**
- **Access cannot be taken back.** A member who has received the keys keeps what they already downloaded. Autobase can remove a writer, which Dailies does not use yet. I did not find a way to rotate a room's key, so cutting someone off completely means a new room.
- **Notes point at a moment.** Next: notes on a range, with a bar on the timeline instead of a flag.
- **People have roles, not names.**
- **Updates need a restart**, and there is no rollback: the updater only moves to a higher version.
- **Versions in one room.** An operation from a newer version is skipped by an older app, so the two can briefly show different things until the older one updates. The stricter answer is to pause the room and ask for the update.

## What else is in here

- An always-on seeder on a VPS during testing, so the install link did not depend on my laptop.
- A second client on the same backend, the terminal one, with tests.
- The same test suite running on both Bare and Node.
- Encrypted video, which the example it started from does not have.
- Five releases, with live updates delivered to running apps on two Macs.
- Tested on a clean second Mac and between two networks (home Wi-Fi and a mobile hotspot). That test found two bugs that affect anyone who ships with Pear; both are in the findings.
- Its own mark, icon and interface, drawn in code.

## What I ran into with Pear

While building this I kept a log of every place where the docs, the template and the tools disagreed or slowed me down, each with the fix I would make. The short version is in [docs/findings.md](docs/findings.md). The three that matter most:

1. `pear install` fails on a fresh macOS account, because `~/Applications` does not exist.
2. The template's "apply update, then relaunch" can start the new app before the old worker has released the Corestore lock, which leaves an empty window on slower machines.
3. The official video example looks up records with `findOne(collection, { id })`, which silently returns the first record instead of the matching one.

## Credits

- [`hello-pear-electron`](https://github.com/holepunchto/hello-pear-electron) by Holepunch, the starting point of the app.
- The `pear-video-stream` example in [`pear-docs`](https://github.com/holepunchto/pear-docs), the starting point of the room.
- [Inter](https://rsms.me/inter/) and [Space Mono](https://fonts.google.com/specimen/Space+Mono), both under the SIL Open Font License; the licence texts are in [renderer/fonts/](renderer/fonts/).

## License

Apache-2.0. See [LICENSE](LICENSE). The template this app started from carries no licence file of its own; Holepunch publishes its modules under Apache-2.0 and MIT.

Built by Dmytro Zahumennov.
