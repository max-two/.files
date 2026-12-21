// Runs the real worker and create.sh in a temporary home, with stand-ins for gh and orca that
// record their calls. FAIL picks what goes wrong. Nothing reaches GitHub or Orca.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, describe, mockHost, mountWorker, test } from 'orca/testing'
import type { Run } from './protocol'
import * as main from './worker'

const RECORD = `#!/bin/bash
{ printf '%s' "\${0##*/}"; printf ' [%s]' "$@"; echo; } >> "$HOME/calls"
`
const GH = `${RECORD}
fill() {
  [ "$FAIL" = empty ] && { git init -q -b main "$1"; return; }
  cp -R "$FILLED" "$1"
}
case "$1 $2" in
  'auth status') [ "$FAIL" != signed-out ] || { echo 'not logged in' >&2; exit 1; } ;;
  'api '*)
    if [ "$FAIL" = remote-taken ] || [ -e "$HOME/created" ]; then echo max-two/x
    elif [ "$FAIL" = offline ]; then echo 'error connecting' >&2; exit 1
    else echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi ;;
  'repo create')
    [ "$FAIL" != create ] || { echo 'HTTP 500' >&2; exit 1; }
    touch "$HOME/created"
    [ "$FAIL" != clone ] || { echo 'Remote branch main not found' >&2; exit 1; }
    fill x ;;
  'repo clone') fill "$4" ;;
esac
`
const ORCA = `${RECORD}
fail() { echo "{\\"ok\\":false,\\"error\\":$1}"; exit 1; }
case "$1 $2" in
  'status --json')
    [ "$FAIL" = orca-down ] && up=false || up=true
    echo "{\\"result\\":{\\"runtime\\":{\\"reachable\\":$up}}}" ;;
  'repo add') [ "$FAIL" != add ] || fail '{"code":"refused"}' ;;
  'agent launch')
    [ "$FAIL" != launch ] || fail '{"code":"refused"}'
    [ "$FAIL" != launch-lost ] ||
      fail '{"code":"agent_session_operation_unknown","data":{"operationId":"op-1"}}'
    [ "$FAIL" != launch-unknown ] || fail '{"code":"agent_session_operation_unknown"}'
    [ "$FAIL" = terminal ] && kind=terminal || kind=structured
    echo "{\\"result\\":{\\"outcome\\":{\\"kind\\":\\"$kind\\"},\\"receipt\\":{\\"detail\\":\\"no chat\\"}}}" ;;
  'plugin open')
    [ "$FAIL" != full-page ] || [ -e "$HOME/activated" ] ||
      fail '{"message":"none is showing","data":{"reason":"no_workspace"}}'
    [ "$FAIL" != no-workspaces ] ||
      fail '{"message":"none is showing","data":{"reason":"no_workspace"}}'
    echo '{"ok":true}' ;;
  'worktree list')
    [ "$FAIL" = no-workspaces ] && { echo '{"result":{"worktrees":[]}}'; exit; }
    echo '{"result":{"worktrees":[{"id":"old","hostId":"local","lastActivityAt":1},
      {"id":"new","hostId":"local","lastActivityAt":2},
      {"id":"far","hostId":"ssh:box","lastActivityAt":3}]}}' ;;
  'worktree activate') touch "$HOME/activated"; echo '{"ok":true}' ;;
esac
`
const IDEA = `a wine log & it's "mine" $HOME \\n café`
const before = { ...process.env }

/** What a clone of a filled template looks like; made once, copied by the gh stand-in. */
const filled = join(mkdtempSync(join(tmpdir(), 'new-project-')), 'repo')
execFileSync('/bin/bash', [
  '-c',
  `git init -q -b main "$0" && cd "$0" && echo x > AGENTS.md && git add . &&
   git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -qm x`,
  filled
])

let home = ''

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'new-project-'))
  // First on the worker's PATH, so these always win over the real gh and orca.
  const bin = join(home, '.local/share/mise/shims')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gh'), GH, { mode: 0o755 })
  writeFileSync(join(bin, 'orca'), ORCA, { mode: 0o755 })
  process.env.HOME = home
  process.env.FILLED = filled
  delete process.env.ORCA_CLI_COMMAND
})

afterEach(() => {
  Object.assign(process.env, before)
})

const calls = (): string[] => {
  const file = join(home, 'calls')
  return existsSync(file)
    ? readFileSync(file, 'utf8').replaceAll(home, '~').trim().split('\n')
    : []
}

async function start(fail: string, input = { kind: 'website', name: 'x', idea: IDEA }) {
  process.env.FAIL = fail
  const worker = await mountWorker(main, { host: mockHost() })
  assert.deepEqual(await worker.request('run.start', input), { status: 'running' })
  let run: Run = { status: 'running' }
  while (run.status === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 20))
    run = (await worker.request('run.get')) as Run
  }
  assert.deepEqual(worker.posts.at(-1), { event: 'run.changed', payload: run })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
  return { status: run.status, message: 'message' in run ? run.message.replaceAll(home, '~') : '' }
}

const launched = (template: string, section: string, idea: string): string =>
  '[agent] [launch] [--agent] [claude] [--surface] [chat] [--worktree] [path:~/code/x] [--focus] ' +
  `[--prompt] [This is a new project, just created from our template max-two/${template}. Read ` +
  `AGENTS.md, then follow "${section}" in README.md; the repo already exists, so start from the ` +
  `step after creating it. Plan it with me before you build anything. ${idea}] [--json]`

test('website: creates the repo, adds it to Orca and opens the chat', async () => {
  const run = await start('')
  assert.equal(run.status, 'created')
  assert.match(run.message, /^Done: https:\/\/github\.com\/max-two\/x is in ~\/code\/x/)
  assert.deepEqual(calls(), [
    'gh [auth] [status] [--active] [--hostname] [github.com]',
    'gh [api] [repos/max-two/x] [--jq] [.full_name]',
    'orca [status] [--json]',
    'gh [repo] [create] [max-two/x] [--template] [max-two/sveltekit-app-template] [--private] [--clone]',
    'orca [repo] [add] [--path] [~/code/x] [--json]',
    `orca ${launched('sveltekit-app-template', 'Start a new project', `The idea, in my words: ${IDEA}`)}`
  ])
})

test('iPhone app with no idea: the chat asks for it', async () => {
  assert.equal((await start('', { kind: 'iphone', name: 'x', idea: '' })).status, 'created')
  const ask = "I haven't described the idea yet, so start by asking me for it."
  assert.equal(calls().at(-1), `orca ${launched('ios-app-template', 'Start a new app', ask)}`)
})

test('says so when Orca opens a terminal instead of a chat', async () => {
  const run = await start('terminal')
  assert.equal(run.status, 'created')
  assert.match(run.message, /terminal, not a chat: no chat/)
})

describe('a failed check creates nothing', () => {
  const cases: [string, RegExp][] = [
    ['signed-out', /not logged in\n.*gh auth login/],
    ['remote-taken', /max-two\/x already exists on GitHub/],
    ['offline', /couldn't check whether max-two\/x exists.*error connecting/],
    ['orca-down', /Orca isn't answering/]
  ]
  for (const [fail, message] of cases) {
    test(fail, async () => {
      const run = await start(fail)
      assert.equal(run.status, 'failed')
      assert.match(run.message, message)
      assert.ok(!calls().some((call) => call.includes('[create]')))
    })
  }
  test('name taken in ~/code', async () => {
    mkdirSync(join(home, 'code/x'), { recursive: true })
    assert.match((await start('')).message, /~\/code\/x already exists/)
    assert.deepEqual(calls(), [])
  })
  for (const name of ['', '-x', '.x', 'a/b', 'a b', 'x.git', '$(id)']) {
    test(`name "${name}"`, async () => {
      assert.match((await start('', { kind: 'website', name, idea: '' })).message, /can't be a repo name/)
      assert.deepEqual(calls(), [])
    })
  }
})

test('GitHub refusing the repo is not reported as created', async () => {
  assert.match((await start('create')).message, /HTTP 500\n.*didn't confirm that max-two\/x was created/)
})

describe('a later failure says what exists and prints commands that finish the job', () => {
  const cases: [string, RegExp, string[]][] = [
    ['clone', /cloning it failed.*\n.*no local folder/, ['gh [repo] [clone]', 'orca [repo]', 'orca [agent]']],
    ['add', /Orca didn't add the project/, ['orca [repo]', 'orca [agent]']],
    ['launch', /the Claude chat didn't open/, ['orca [agent]']],
    ['launch-lost', /--retry-launch op-1/, ['orca [agent]']],
    ['launch-unknown', /look in Orca first/, ['orca [agent]']]
  ]
  for (const [fail, message, rest] of cases) {
    test(fail, async () => {
      const run = await start(fail)
      assert.equal(run.status, 'failed')
      assert.match(run.message, message)
      assert.match(run.message, /Nothing was deleted/)
      const done = calls().length
      const commands = run.message.split('in a terminal:')[1].replaceAll('~', home)
      const path = `${join(home, '.local/share/mise/shims')}:${process.env.PATH}`
      execFileSync('/bin/bash', ['-c', commands], { env: { ...process.env, FAIL: '', PATH: path } })
      const finished = calls().slice(done)
      assert.equal(finished.length, rest.length)
      rest.forEach((prefix, index) => assert.ok(finished[index].startsWith(prefix)))
      assert.ok(finished.at(-1)?.includes(`The idea, in my words: ${IDEA}]`))
    })
  }
  test('empty clone', async () => {
    const run = await start('empty')
    assert.match(run.message, /doesn't have the template's files on main/)
    assert.match(run.message, /git -C ~\/code\/x checkout -B main origin\/main/)
    assert.ok(!calls().some((call) => call.startsWith('orca [repo]')))
  })
})

describe('the Cmd-K command shows the panel', () => {
  const open = 'orca [plugin] [open] [local.new-project] [--json]'
  const command = async (fail: string) => {
    process.env.FAIL = fail
    const worker = await mountWorker(main, { host: mockHost() })
    await worker.command('open')
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  }
  test('directly', async () => {
    await command('')
    assert.deepEqual(calls(), [open])
  })
  test('from a full page such as Tasks', async () => {
    await command('full-page')
    assert.deepEqual(calls(), [
      open,
      'orca [worktree] [list] [--json]',
      'orca [worktree] [activate] [--worktree] [id:new] [--json]',
      open
    ])
  })
  test('with no workspace at all, it says why', async () => {
    await assert.rejects(command('no-workspaces'), /none is showing/)
  })
})
