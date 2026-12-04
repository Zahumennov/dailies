# Friction log

Places where the Pear docs, the template and the tools disagreed or slowed me down while building Dailies. Each entry: what I expected, what happened, how I would fix it. Checked against `pear` 3.7.0 and `hello-pear-electron@ed067ea` (2026-11-17).

## 1. `npm install` leaves the template without Electron

- **Expected:** the docs page "Start from hello-pear-electron" says `git clone`, `npm install`, `pear touch`, `npm start`.
- **Happened:** with npm 11.18 `npm install` skips dependency install scripts, so the Electron binary is not downloaded and `macos-alias` / `fs-xattr` are not compiled. npm prints a warning about `allowScripts`. `package.json#allowScripts` still lists `electron@40.10.1`, while the lockfile installs Electron 42.
- **Workaround:** `npm run postinstall:mac` (or `npm run install:mac`, as the template README says).
- **Fix I would make:** one install command in the docs page that matches the README, and an `allowScripts` entry that matches the locked Electron version.

## 2. Looking for a release step: the CLI has no `pear release`

- **Expected:** a `pear release` step after `pear stage`.
- **Happened:** `pear release` was removed in v3. A production release is now `pear provision` plus `pear multisig`, and multisig needs at least three machines (`agent_docs/releases.md`).
- **Fix I would make:** a short "What replaced `pear release`" box at the top of the deployment page, with the solo-developer path spelled out.

## 3. `AGENTS.md` describes an older template

- `AGENTS.md` says "Electron ^40 + Forge ^7.11"; `package.json` has Electron ^42 and Forge ^8.
- `agent_docs/updates.md` says the worker's apply handler "has no try/catch"; `workers/main.js` has one and replies `pear:updateFailed`.
- **Fix I would make:** a CI check that fails when version numbers in `AGENTS.md` differ from `package.json`.

## 4. The npm package `pear` is 3.0.0, the CLI is 3.7.0

- **Happened:** `npm view pear version` prints 3.0.0. The package is a bootstrapper that downloads the real CLI over P2P; `pear versions` then prints 3.7.0.
- **Fix I would make:** say this in the npm README in one sentence. It is also a nice story: Pear ships itself the way it ships apps.

## 5. The official video example is two Electron majors behind the template

- `pear-video-stream` pins Electron ^40 and Forge ^7; the template is on ^42 and ^8. Starting from the example means starting from an older base.
- **Fix I would make:** build the examples from the template in CI so they move together.

## 6. Build-tool advisories with no fix

- `npm audit` reports 10 advisories (4 high, 6 moderate), all in packaging tools (`@electron-forge/maker-dmg`, `app-builder-lib`). `npm audit --omit=dev` reports 0, so nothing ships to users.
- **Fix I would make:** a note in the template README so a newcomer does not think the template is unsafe.

## 7. The renderer can start any file as a worker

- `pear:startWorker` resolves any specifier the renderer sends, with no allowlist (documented in `agent_docs/architecture.md`). Safe while the renderer shows only local code, risky once it renders content from other peers.
- **Fix I would make:** an allowlist of worker specifiers in the template's `electron/main.js`.

## 8. The packaged app ships the template's own docs and build files

- **Happened:** after `npm run make`, `HelloPear.app/Contents/Resources/app/` contains `AGENTS.md`, `agent_docs/`, `README.md`, `forge.config.js`, `flatpak/` and `assets/`. None of them is needed at run time, and every user downloads them over P2P.
- **Fix I would make:** an `ignore` list in the template's `packagerConfig`, so a fork starts lean.

## 9. The first build is 354 MB for a window that shows a version number

- `HelloPear.app` is 354 MB (275 MB Electron frameworks, 79 MB app code and modules); the `.dmg` is 144 MB. The bundled Bare binary is a universal one although the build targets only arm64.
- **Fix I would make:** state the expected size in the getting-started page, so nobody thinks they broke something.

## 10. Where does `pear install` put the app on macOS?

- **Docs disagree:** the CLI reference says `~/Applications`, the `pear-install` README says `/Applications`.
- **Measured (pear 3.7.0, macOS 26.5):** `~/Applications/HelloPear.app`. Many users never open that folder, and it is not where Launchpad-era habits look first.
- **Also measured:** the installed app carries no `com.apple.quarantine` attribute (only `com.apple.provenance`), so Gatekeeper does not show the "downloaded from the internet" dialog on the installing machine. Verified on a second Mac on 2026-11-28, see entry 25: no Gatekeeper dialog there either.
- **Fix I would make:** one line in both documents with the real path, and print "open it with: open ~/Applications/<App>.app" at the end of `pear install`.

## 11. The unsigned build fails `codesign --verify`

- The template build is ad-hoc, linker-signed only. `codesign --verify --deep` answers "code has no resources but signature indicates they must be present" for both the built and the installed copy. The app still launches locally.
- **Fix I would make:** say in the docs what an unsigned build looks like to `codesign` and `spctl`, so a developer can tell "expected" from "broken".

## What worked well

- The full cycle on a clean template took minutes: `pear build` → `pear stage --dry-run` → `pear stage` → `pear seed` → `pear install`. The CLI prints the next command after each step, which is exactly what a newcomer needs.
- `pear stage --dry-run` lists every file with its size before anything is written. Good habit built into the tool.
- `pear seed --json` reports `firewalled` and `natType` right away, so "is my machine reachable?" has a direct answer.
- Install of a 363 MB app: about 20 seconds on the same machine.
- The room (Autobase + HyperDB + blind-pairing) worked on the first run. A guest on the public DHT was inside the room about five seconds after pasting the invite code.
- `brittle`, the Holepunch test runner, runs tests on Bare by default (`brittle-bare`) and on Node with `brittle-node`. The same five room tests pass on both, which is a cheap proof that the backend is Bare-first. `hyperdht/testnet` gives a private DHT, so tests never touch the public network.
- Video streaming needed very little code: `Hyperblobs` for the bytes, `hypercore-blob-server` for a local HTTP address, an ordinary `<video>` element on top. A guest's player started in about 0.8 s on a 1080p clip while only part of the file had arrived, and a clip with the `moov` atom at the end started just as fast, because the server answers HTTP range requests (measured, Electron 42.11.18).
- Encrypting the video log took one call, `core.setEncryptionKey(key)`, and the blob server already has a `resolve` hook that returns the key per log. Seeking and range requests kept working on the encrypted log with no other change.
- Hyperschema refuses to regenerate when an existing field is moved or changed ("Field was modified"). Annoying for ten seconds, then clearly the right default: it stops a release from silently breaking data that older versions wrote.
- A second client cost about 200 lines. The terminal client in `cli/` uses `backend/` without a single change to it, runs on Bare, and sat in one room with the desktop window on the first try. `bare-process` gives `process.stdin`, `process.stdout` and `process.argv` in the shape Node has, so the same file also runs on Node through one line in `package.json#imports`.
- First real release of Dailies (1.0.0, 2026-11-28): `pear build`, `pear stage --dry-run`, `pear stage`, `pear provision --dry-run`, `pear provision`, `pear seed`, `pear install`, each run once, none failed. Install of the 363 MB app took 15 seconds from a seeder on the same machine, and the seeder's stats showed the installed app connect as a peer as soon as it was opened. The dry run made it easy to check that nothing private was about to be published: 1,704 files, all of them the app and its dependencies.
- An always-on seeder took about ten minutes on a fresh Ubuntu 24.04 VPS: one system package, the official installer (it verifies a checksum), one systemd unit. The seeder reported `firewalled: false`, pulled the 365 MB release from a laptop behind home NAT, and then served it alone: with every local source stopped and an empty Pear profile, `pear install` got the app from one peer, the server.
- Live OTA with the real app, two Macs and the VPS (2026-11-28): 1.0.0 to 1.1.0 touched 22 of 1,705 files, 1.1.0 to 1.1.1 touched 11. The always-on seeder held each new version 9 to 12 seconds after `pear provision`, and both running apps showed "Update ready" without being touched. A room created in 1.0.0 opened in 1.1.0 with its video and notes, and a host on 1.1.0 shared a room with a reviewer still on 1.0.0.
- The room, video playback and notes also worked between two different networks (home Wi-Fi and a mobile hotspot).
- OTA on the clean template worked first time. Installed 1.0.0 found 1.0.1 six seconds after launch. With `delay: 0` in the worker, a running 1.0.1 picked up 1.0.2 about one second after `pear stage` finished. A text change touched 9 of 1,624 files in the stage diff.

## 12. `delay: 0` is the difference between "works" and "looks broken"

- **Docs disagree:** tutorial part 4 says part 2 wires the runtime with `delay: 0`; the template worker does not pass `delay` at all, so a running app waits a random time of up to one hour after a new stage.
- **What the template already does:** a comment in the worker explains the random wait, and the worker forwards `update-scheduled`, so the app can say it is waiting. The option that removes the wait is not shown.
- **Measured:** with `delay: 0` the update arrived in about one second.
- **Fix I would make:** keep the production default, make the tutorial and the template agree, and show `delay: 0` next to that comment as the setting to use while developing.

## 13. `npm run lint` checks the build output

- After `npm run make`, `lunte` also lints the copy of the sources inside `out/…/HelloPear.app`, so every warning is printed twice. Prettier skips `out/` through `.prettierignore`; lunte has no matching ignore.
- **Fix I would make:** ignore `out/` for lunte in the template.

## 14. How far can one developer on one machine go towards a "release"?

- **Measured (pear 3.7.0):** `pear provision` works on a single machine. Stage link at length 1642 (three staged versions) became a provisioned link at length 1624, and the blob core went from 3,494 blocks to 1,849 for the same 363.5 MB app. So provision really does drop the history of earlier stages.
- **Gotcha:** the provisioned build still carries `upgrade: <stage link>` in its `package.json`. A user who installs from the provision link keeps following the stage link for updates. To make provision a real release line, the build has to be made again with `upgrade` set to the provision link, staged, and provisioned a second time. The deployment page explains this under "Switching builds to provision", but it is easy to miss.
- **Not possible solo:** `pear multisig` needs the source drive seeded by two other machines (`agent_docs/releases.md`), so the production gate needs at least three machines.
- **Fix I would make:** a "solo developer" path on the deployment page: stage for development, provision as the public release line, multisig when a team exists. And a warning from `pear provision` when the staged `package.json#upgrade` does not match the target link.

## 15. The template replicates the Corestore only when updates are on

- **Happened:** `swarm.on('connection', (c) => store.replicate(c))` sits inside `if (updaterConfig.updates !== false)`. `npm start` passes `--no-updates`, so any app data added to the same store would never replicate in development, with no error anywhere.
- **A trap, not a bug:** the template is correct as it stands, because the only thing it replicates is the update drive. The trap opens when you put your own cores in that store, which is the natural next step.
- **Fix I would make:** register replication unconditionally in the template worker and keep only the `swarm.join` of the update drive inside the condition, or say in a comment that app data needs its own `store.replicate`.

## 16. The official room example is generous with permissions

Read in `pear-video-stream/workers/video-room.js`:

- Every guest becomes an indexer, because `addWriter(key)` defaults to `indexer: true`. With two indexers the room needs both online to confirm new entries.
- An invite is reused for every guest and never removed.
- `apply` does not check who sent `add-writer`, so any member can add more writers.
- **What Dailies does:** reviewers are added with `{ indexer: false }`, an invite is deleted by the same operation that adds the member, and `apply` ignores host-only operations unless `node.from.key` equals the room key. All three are covered by tests.
- **Fix I would make:** a short "before you ship this" list under the example, with these three points.

## 17. "Does this store already hold a room?" has no documented answer

- **Happened:** on restart the app has to decide between showing the room and showing "create or join". I did not find an Autobase method for it and read `autobase/lib/boot.js`: the room key is saved in the local core's user data under `referrer`.
- **Fix I would make:** a small static helper, for example `Autobase.exists(store)`, next to `getLocalKey` and `getLocalCore`.

## 18. Which video formats play is not written down anywhere

- **Measured (Electron 42.11.18, macOS, Apple Silicon), four 20-second 1080p clips streamed to a second instance:**

  | File                      | Result                                  |
  | ------------------------- | --------------------------------------- |
  | H.264 `.mp4`, faststart   | plays, first frame in about 0.8 s       |
  | H.264 `.mp4`, moov at end | plays, first frame in about 0.8 s       |
  | HEVC `.mov` (`hvc1`)      | plays, first frame in about 0.8 s       |
  | ProRes `.mov`             | sound only, picture is zero pixels wide |

- ProRes is what editors export by default, so a video app built on the example will meet it on day one. The player raises no error: `videoWidth` is simply 0.
- **What Dailies does:** checks `videoWidth` after the metadata loads and asks for an H.264 or HEVC export.
- **Fix I would make:** a short table like this one in the video example's README.

## 19. Node built-ins in worker code need a line in `package.json#imports`

- **Happened:** the backend uses `fs` and `path`. On Bare these names do not exist, so `package.json` needs `"fs": { "bare": "bare-fs", "default": "fs" }` and the same for `path`. Holepunch's own modules do this internally, which is why the template works without it and a newcomer's first `require('fs')` does not.
- **Good part:** with the mapping in place the same file runs on Node and on Bare unchanged, and the tests prove it on both.
- **Fix I would make:** put the two most common mappings into the template's `package.json`, next to the existing `pear-runtime` one.

## 20. `findOne(collection, { id })` does not look up by id

- **Expected:** `view.findOne('@ns/invites', { id })` returns the invite with that id. The official video example does exactly this in `video-room.js`.
- **Happened:** the second argument of `find` and `findOne` is a range (`gt`, `gte`, `lt`, `lte`). An object with other fields is ignored without an error, so the call returns the first record in the collection. In the example it works by luck, because there is only ever one invite. In Dailies the same call made every second note look like a duplicate of the first, and the note was dropped.
- **Cost:** about half an hour, most of it spent suspecting replication.
- **The right call:** `view.get(collection, { id })`.
- **Fix I would make:** fix the example, and make `find`/`findOne` throw on query keys they do not understand.

## 21. The video example streams unencrypted video from an encrypted room

- **Read in `pear-video-stream`:** the Autobase is created with `encrypt: true`, but the Hyperblobs core that holds the video is a plain core. Its key sits inside the encrypted room, so a stranger does not learn it from the room, but the bytes themselves are stored and sent in the clear to anyone who has that key.
- **What Dailies does:** the video log has its own 32-byte key, kept in the core's local user data and shared only inside the room record of each video. The blob server gets it through `resolve`.
- **Fix I would make:** do the same in the example. It is about fifteen lines and shows off a hook that is easy to miss.

## 22. Reading a line from the terminal on Bare takes some digging

- **Expected:** a short answer to "how does a Bare program read what the user types?", since `hello-pear-bare` is one of the two official starting points.
- **Happened:** the examples in the docs repository I had cloned contain no terminal input at all. There are three candidate modules (`bare-readline`, `bare-tty`, `bare-process`) and nothing that says which one to start with. I read their sources and settled on `bare-process`, because its `stdin` works for both a real terminal and piped input.
- **Fix I would make:** a ten-line "read input, print output" snippet on the Bare page of the docs.

## 23. "Run `pear seed` on an always-on machine" stops one step short

- **Docs say:** the deployment page tells you to run `pear seed` on at least one always-online machine. That is the right advice.
- **Missing:** how to keep it running. `pear seed` is a foreground command, so on a server it dies with the SSH session. I wrote a systemd unit for it (it needs `Environment=HOME=...`, the full path to `pear`, and `Restart=always`). Linux also needs `libatomic1`, which is mentioned only in the release notes of 3.0.1.
- **Also missing:** how to tell that the server is ready. The answer is in `pear seed --json`: `blobsSynced` equal to `blobsLength`.
- **Fix I would make:** a short "seed from a VPS" recipe on the availability page with the package, the unit file and that readiness check.

## 24. Testing "does it install from my seeder?" on the machine that staged it

- **Happened:** after staging, the local Pear store already holds every block, so `pear install` on the same machine proves nothing about the network or the seeder.
- **Workaround:** stop local seeding, run `pear sidecar shutdown`, then run `pear install --to <dir> <link>` with `HOME` pointed at an empty folder. Pear bootstraps a second, empty profile there and has to fetch everything from peers.
- **Fix I would make:** a documented flag for this, for example `pear install --fresh-store`, or one line in the docs describing the trick.

## 25. `pear install` fails on a fresh macOS account

- **Expected:** on a Mac that has never seen Pear, the two documented commands (install Pear, `pear install <link>`) end with a working app.
- **Happened (pear 3.7.0, a new standard user account on an Apple Silicon MacBook Air, 2026-11-28):** the download finished, then the install failed:

  `ENOENT: no such file or directory, rename ".../Library/Application Support/pear/gc/<id>/targets/by-arch/darwin-arm64/app/Dailies.app" -> "/Users/<user>/Applications/Dailies.app"`

- **Cause:** `pear install` moves the app into `~/Applications`, and macOS does not create that folder for a new account. On my own Mac it existed only because another program had made it, so I never saw the error.
- **Workaround:** `mkdir -p ~/Applications`, then run `pear install` again. The second run was quick, the files were already there.
- **Why it matters:** every first-time user on a clean Mac hits this on their very first install, and the message does not say which of the two paths is missing.
- **Fix I would make:** create the target's parent folder before the rename. It is one `mkdir -p`.
- **Afterwards:** the app opened on that Mac without any Gatekeeper dialog, although the build is not signed with an Apple Developer ID. Total time for a newcomer, from an empty terminal to the app window: about a minute and a half, including the retry.

## 26. After "apply update, relaunch" the new app can lose a race for its own storage

- **Happened (second Mac, 2026-11-28):** clicking the update button on a MacBook Air relaunched the app into an empty window with "File descriptor could not be locked". On my faster Mac the same click worked.
- **Cause:** the template's `app:afterUpdate` handler calls `app.relaunch()` and `app.quit()` straight away. The Bare worker of the old process needs time to close its Corestore (I measured about 1.6 seconds). If the new process starts its worker sooner, `new Corestore(dir)` fails on the lock and nothing retries. The data is fine; quitting and opening the app again works.
- **Reproduced without Electron:** close one worker's pipe and start a second worker on the same folder at once. It failed every time.
- **What Dailies does since 1.1.1:** the main process waits for the worker's `exit` before relaunching, and the worker retries opening the storage until the lock is free, telling the window when the wait gets long.
- **Why it matters:** this is in the update path of every app built from the template, and it only shows on slower machines, so a developer is unlikely to see it on their own.
- **Fix I would make:** both changes belong in the template: await worker exit in `app:afterUpdate`, and a retry around opening the store in the worker.

## 27. The template does not say under which licence it may be used

- **Happened:** `hello-pear-electron` has no `LICENSE` file and `"license": ""` in `package.json` (checked at commit `ed067ea`). Holepunch's modules are published under Apache-2.0 or MIT, so the intent is clear, but a project started from the template has nothing to point to.
- **Fix I would make:** add a licence file to the template. For a repository whose whole purpose is to be copied, it is the first thing a careful team looks for.
