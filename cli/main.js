// Dailies in a terminal: the second client of the same backend.
//
// Run it with Bare, the runtime the backend also uses inside the desktop app:
//   npm run cli -- create
//   npm run cli -- join <invite code>
//   npm run cli                          (reopens the room saved last time)
//
// Nothing in backend/ knows whether a window or this file is talking to it.
// This file only creates the two things the backend needs, a Corestore and a
// Hyperswarm, then prints what it says and passes on what you type.

const Corestore = require('corestore')
const Hyperswarm = require('hyperswarm')
const os = require('os')
const path = require('path')
const process = require('process')
const { command, flag, arg } = require('paparam')

const Backend = require('../backend')
const { run, HELP } = require('./commands')
const { describeRoom, describeChanges } = require('./screen')

// The desktop app keeps its data elsewhere. Two programs cannot open the
// same Corestore at once, so the terminal client has a folder of its own.
const DEFAULT_STORAGE = path.join(os.homedir(), '.dailies-cli')

const cli = command(
  'dailies',
  flag('--storage|-s <dir>', 'where this client keeps its data'),
  arg('[action]', '`create` a room or `join` one'),
  arg('[invite]', 'the invite code, when joining')
)

const print = (text) => text !== '' && process.stdout.write(text + '\n')

async function main() {
  // Bare puts the program path second, as Node does; the rest is ours.
  const { flags, args } = cli.parse(process.argv.slice(2))

  const store = new Corestore(flags.storage || DEFAULT_STORAGE)
  const swarm = new Hyperswarm()
  swarm.on('connection', (connection) => store.replicate(connection))

  const backend = new Backend(store, swarm)
  await backend.ready()

  async function quit() {
    await backend.close()
    await swarm.destroy()
    await store.close()
    process.exit(0)
  }

  if (args.action === 'create') await backend.createRoom()
  if (args.action === 'join') {
    print('Connecting to the host...')
    await backend.joinRoom(args.invite || '')
  }

  let shown = await backend.state()
  print(describeRoom(shown))
  print('\n' + HELP + '\n')

  // Print whatever changes while we sit here: a note typed in the desktop
  // app arrives through this handler.
  // Changes are handled one after another, so two that arrive together
  // cannot both be compared with the same old state and printed twice.
  let printing = Promise.resolve()
  backend.on('change', () => {
    printing = printing.then(async () => {
      const latest = await backend.state()
      describeChanges(shown, latest).forEach(print)
      shown = latest
    })
  })

  process.stdin.on('data', async (data) => {
    for (const line of data.toString().split('\n').filter(Boolean)) {
      const reply = await run(line, backend)
      if (reply === null) return quit()
      print(reply)
    }
  })
  process.stdin.on('end', quit)
}

main().catch((err) => {
  print('Dailies stopped: ' + err.message)
  process.exit(1)
})
