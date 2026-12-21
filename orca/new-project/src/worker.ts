// Shows the panel for the Cmd-K command, and runs create.sh for the panel.
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Run } from './protocol'

const SCRIPT = fileURLToPath(new URL('../create.sh', import.meta.url))
// Orca names a plugin installed from a folder `local.<id>`.
const PLUGIN_KEY = 'local.new-project'

/** Orca started from the Dock has a bare PATH, so name where gh, jq, git and orca live. */
function env(): NodeJS.ProcessEnv {
  const path = [
    `${homedir()}/.local/share/mise/shims`,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    process.env.PATH,
    '/usr/bin:/bin',
    '/Applications/Orca.app/Contents/Resources/bin'
  ]
  return { ...process.env, PATH: path.filter(Boolean).join(':') }
}

type Output = { ok: boolean; stdout: string; stderr: string }

/** Values are passed as arguments; no shell parses them. */
function exec(file: string, args: string[], timeout = 0): Promise<Output> {
  return new Promise((resolve) => {
    execFile(file, args, { cwd: homedir(), env: env(), timeout }, (error, stdout, stderr) =>
      resolve({ ok: !error, stdout, stderr: stderr || (error?.message ?? '') })
    )
  })
}

async function orcaCli(...args: string[]): Promise<{ ok: boolean; json: any }> {
  const out = await exec(process.env.ORCA_CLI_COMMAND ?? 'orca', [...args, '--json'], 10_000)
  try {
    return { ok: out.ok, json: JSON.parse(out.stdout) }
  } catch {
    throw new Error(out.stderr || out.stdout || 'The orca command gave no answer')
  }
}

/** Panels sit beside a workspace. With none open Orca picks one itself, but it refuses while a
 *  full-page view such as Tasks is showing, so open the most recent workspace and ask again. */
async function showPanel(): Promise<void> {
  const open = () => orcaCli('plugin', 'open', PLUGIN_KEY)
  let shown = await open()
  if (!shown.ok && shown.json.error?.data?.reason === 'no_workspace') {
    const list = await orcaCli('worktree', 'list')
    const recent = (list.json.result?.worktrees ?? [])
      .filter((each: any) => each.hostId === 'local' && !each.isArchived)
      .sort((a: any, b: any) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))[0]
    if (recent) {
      await orcaCli('worktree', 'activate', '--worktree', `id:${recent.id}`)
      shown = await open()
    }
  }
  if (!shown.ok) {
    throw new Error(shown.json.error?.message ?? 'Orca could not show the panel')
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  // Kept here, not in the panel: opening the new chat can close the panel mid-run.
  let run: Run = { status: 'idle' }
  const change = (next: Run): Run => {
    run = next
    orca.panels.post('run.changed', run)
    return run
  }

  orca.commands.register('open', async () => {
    if (run.status === 'created') {
      change({ status: 'idle' })
    }
    await showPanel()
  })

  orca.panels.handle('run.get', () => run)

  orca.panels.handle('run.start', ({ kind, name, idea }) => {
    if (run.status === 'running') {
      return run
    }
    void exec('/bin/bash', [SCRIPT, kind, name, idea]).then(({ ok, stdout, stderr }) =>
      change(
        ok
          ? { status: 'created', message: stdout.trim() }
          : { status: 'failed', message: stderr.trim() }
      )
    )
    return change({ status: 'running' })
  })
}
