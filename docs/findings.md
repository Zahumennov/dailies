# What I ran into with Pear

Things I ran into while building Dailies, written the way I would want to receive them: what I expected, what happened, and the smallest fix I can think of. Everything here was measured, not guessed.

- **Versions:** `pear` 3.7.0, `hello-pear-electron` at commit `ed067ea` (2026-11-17), the `pear-video-stream` example from `pear-docs`, Electron 42.11.18.
- **Machines:** two Apple Silicon Macs (one of them a fresh user account that had never seen Pear) and an Ubuntu 24.04 VPS.
- **When:** 27 and 28 November 2026.

The first three break something for a newcomer. The fourth is a trap that opens once you add your own data. The rest cost time.

## Bugs

### 1. `pear install` fails on a fresh macOS account

- **Expected:** on a Mac that has never seen Pear, installing Pear and running `pear install <link>` ends with a working app.
- **Happened (pear 3.7.0, 28 November 2026):** the download finished, then:

  ```text
  ENOENT: no such file or directory, rename ".../Library/Application Support/pear/gc/<id>/targets/by-arch/darwin-arm64/app/Dailies.app" -> "/Users/<user>/Applications/Dailies.app"
  Failed
  ```

- **Cause:** `pear install` moves the app into `~/Applications`, and macOS does not create that folder for a new account. On my own Mac it existed only because another program had made it.
- **Workaround:** `mkdir -p ~/Applications`, then install again.
- **Fix:** create the parent folder before the rename. One `mkdir -p`.
- **Why it matters:** this is the very first command a new user runs.

### 2. After "apply update, relaunch" the new app can lose a race for its own storage

- **Expected:** clicking the update button restarts the app into the new version.
- **Happened:** on a MacBook Air the app relaunched into an empty window with `File descriptor could not be locked`. On a faster Mac the same click worked.
- **Cause:** the template's `app:afterUpdate` handler calls `app.relaunch()` and `app.quit()` straight away. The old Bare worker needs time to close its Corestore (about 1.6 seconds here). If the new process starts its worker sooner, `new Corestore(dir)` fails on the lock and nothing retries.
- **Reproduction without Electron:** close one worker's pipe and start a second worker on the same folder at once. It fails every time.
- **Fix:** in the template, wait for the worker's `exit` before relaunching, and retry opening the store in the worker until the lock is free. Dailies does both since 1.1.1: [electron/main.js](../electron/main.js), [workers/main.js](../workers/main.js).
- **Why it matters:** it sits in the update path of every app built from the template and shows only on slower machines, so the developer is the last to see it.

### 3. The video example looks records up with `findOne(collection, { id })`

- **Expected:** `view.findOne('@pear-video-stream/invites', { id: request.inviteId })` returns the invite with that id.
- **Happened:** the second argument of `find` and `findOne` is a range (`gt`, `gte`, `lt`, `lte`). Other keys are ignored without an error, so the call returns the first record in the collection. The example works because it only ever has one invite. In Dailies the same pattern made every second note look like a duplicate of the first.
- **Fix:** use `view.get(collection, { id })` in the example, and make `find` and `findOne` throw on query keys they do not understand.

## A trap in the template

### 4. The template replicates the Corestore only when updates are on

- **Happened:** `swarm.on('connection', (c) => store.replicate(c))` sits inside `if (updaterConfig.updates !== false)`. `npm start` passes `--no-updates`, so any app data added to the same store never replicates in development, with no error.
- **Why a trap and not a bug:** the template is correct as it stands, because the only thing it replicates is the update drive. The trap opens when you put your own cores in that store, which is the natural next step.
- **Fix:** register replication unconditionally and keep only the `swarm.join` of the update drive inside the condition, or say in a comment that app data needs its own `store.replicate`.

## Hardening

### 5. The video example is generous with permissions

Read in `workers/video-room.js`:

- Every guest becomes an indexer, because `addWriter(key)` defaults to `indexer: true`. With two people the room needs both online to confirm new entries.
- An invite is reused for every guest and never removed.
- `apply` does not check who sent `add-writer`, so any member can add more writers.
- The Autobase is created with `encrypt: true`, but the Hyperblobs core holding the video is a plain core.

**Fix:** a short "before you ship this" list under the example. What Dailies does for each point is in [backend/room.js](../backend/room.js) and [backend/video-files.js](../backend/video-files.js), with tests.

### 6. The renderer can start any file as a worker

`pear:startWorker` resolves any specifier the renderer sends. That is safe while the page shows only local code and risky once it renders text from other peers. **Fix:** an allowlist of worker specifiers in the template's `electron/main.js`.

## Documentation gaps

### 7. What replaced `pear release`, for one developer

`pear release` is gone in v3. The docs describe `provision` and `multisig`, and multisig needs at least three machines. A solo developer has to work out that the practical path is: stage for development, provision as the release line, multisig later.

One trap on that path: a provisioned build still carries the `upgrade` link from its `package.json`. If that is the stage link, users who install from the release link keep following stage for updates.

**Fix:** a "solo developer" path on the deployment page, and a warning from `pear provision` when the staged `package.json#upgrade` does not match the target link.

### 8. "Run `pear seed` on an always-on machine" stops one step short

The advice is right, but `pear seed` is a foreground command and dies with the SSH session. What I needed and did not find in one place: `libatomic1` on Linux (mentioned only in the 3.0.1 release notes), a systemd unit (it needs `Environment=HOME=...`, the full path to `pear`, `Restart=always`), and the readiness check (`blobsSynced` equals `blobsLength` in `pear seed --json`).

**Fix:** a short "seed from a VPS" recipe on the availability page. The unit I used is in the [README](../README.md#the-always-on-seeder).

### 9. `delay: 0` decides whether an update looks instant or broken

Tutorial part 4 says part 2 wires the runtime with `delay: 0`; the template worker does not pass `delay`, so a running app waits a random time of up to an hour. The template does explain that wait in a comment and forwards `update-scheduled`, so the app can say it is waiting. What it does not show is the option that removes the wait: with `delay: 0` the update arrived in about a second. **Fix:** make the tutorial and the template agree, and show `delay: 0` next to that comment as the setting to use while developing.

### 10. `npm install` leaves the template without Electron

With npm 11 dependency install scripts are skipped, so the Electron binary is not downloaded, and `package.json#allowScripts` still names Electron 40 while the lockfile installs 42. The docs page says `npm install`; the template README says `npm run install:mac`. **Fix:** one install command in both places and an `allowScripts` entry that matches the lockfile.

### 11. Where does `pear install` put the app?

The CLI reference says `~/Applications`, the `pear-install` README says `/Applications`. Measured: `~/Applications`. **Fix:** one line in both, and print `open ~/Applications/<App>.app` at the end of `pear install`.

### 12. Testing "does it install from my seeder?" on the machine that staged it

After staging, the local Pear store already holds every block, so `pear install` on the same machine proves nothing about the network. I had to stop local seeding, run `pear sidecar shutdown`, and run `pear install --to <dir> <link>` with `HOME` pointed at an empty folder. **Fix:** a documented flag for a fresh store, or one line in the docs describing this.

### 13. Smaller ones

- **Which video formats play** is not written down. Measured in Electron 42: H.264 and HEVC play; ProRes plays sound with a picture zero pixels wide and raises no error.
- **Reading terminal input on Bare:** three candidate modules and no example. `bare-process` was the answer.
- **Node built-ins in worker code** need a line in `package.json#imports`. Holepunch's own modules do this internally, so the template works and a newcomer's first `require('fs')` does not.
- **"Does this store already hold a room?"** has no Autobase helper; the answer is the `referrer` user-data key, found in `lib/boot.js`.
- **`AGENTS.md` describes an older template** (Electron 40, Forge 7, a handler "with no try/catch" that now has one).
- **The packaged template ships its own docs** (`AGENTS.md`, `agent_docs/`, `README.md`, `forge.config.js`) to every user.
- **The template has no licence file** and `"license": ""`.
- **`npm run lint` lints `out/`** after a build, so every warning prints twice.

## What worked well

It would be unfair to list only problems.

- The whole release cycle on a clean template took minutes, and the CLI prints the next command after each step.
- `pear stage --dry-run` lists every file before anything is written. It is how I checked that nothing private was about to be published.
- `pear seed --json` answers "is my machine reachable?" directly with `firewalled` and `natType`.
- A 363 MB app installed in 15 seconds from a seeder on the same machine, and in about a minute and a half on a clean Mac from a VPS in another country.
- Live updates worked every time once `delay: 0` was set: 22 files of 1,705 for a feature, 11 for a fix, and the seeder had each version within 12 seconds.
- The room (Autobase, HyperDB, blind-pairing) worked on the first run. Video streaming was Hyperblobs, a blob server and a `<video>` element, and encrypting it took one call.
- Hyperschema refuses to change a field that is already released. It was annoying for ten seconds and then clearly right.
- `brittle` runs tests on Bare by default, and `hyperdht/testnet` gives a private DHT, so the same tests prove the backend on Bare and on Node without touching the public network.
- A second client on the same backend was about 200 lines.

The full log, with every entry and the exact numbers, is in [friction-log.md](friction-log.md).
