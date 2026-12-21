// The form behind Cmd-K, "New project". src/worker.ts does the work.
import {
  atom,
  Button,
  Callout,
  Code,
  Input,
  plugin,
  RadioGroup,
  read,
  set,
  Spinner,
  Stack,
  Text,
  Textarea,
  type PanelContext
} from 'orca'
import type { Run } from './protocol'

const kind = atom('')
const name = atom('')
const idea = atom('')
const run = atom<Run>({ status: 'idle' })

function show(next: Run): void {
  set(run, next)
  if (next.status === 'created') {
    set(kind, '')
    set(name, '')
    set(idea, '')
  }
}

async function create(): Promise<void> {
  show(
    await plugin.request('run.start', {
      kind: read(kind),
      name: read(name).trim(),
      idea: read(idea).trim()
    })
  )
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('run.changed', show))
  void plugin.request('run.get').then(show)
}

export default function Panel() {
  const state = read(run)
  const running = state.status === 'running'
  return (
    <Stack gap="md">
      <RadioGroup
        label="What is it?"
        value={read(kind)}
        options={[
          { value: 'website', label: 'Website' },
          { value: 'iphone', label: 'iPhone app' }
        ]}
        disabled={running}
        onChange={(value) => set(kind, value)}
      />
      <Input
        label="Name"
        placeholder="wine-log"
        value={read(name)}
        maxLength={100}
        disabled={running}
        onChange={(value) => set(name, value)}
      />
      <Textarea
        label="Idea (optional)"
        placeholder="A few words, in your own voice"
        value={read(idea)}
        rows={4}
        maxLength={4000}
        disabled={running}
        onChange={(value) => set(idea, value)}
      />
      <Button disabled={running || !read(kind) || !read(name).trim()} onPress={create}>
        Create
      </Button>
      {running && <Spinner label="Creating the project" />}
      {state.status === 'created' && (
        <Callout tone="success" title="Created">
          <Text>{state.message}</Text>
        </Callout>
      )}
      {state.status === 'failed' && (
        <Callout tone="danger" title="That didn't work">
          <Code block>{state.message}</Code>
        </Callout>
      )}
    </Stack>
  )
}
