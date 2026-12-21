import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Run } from './protocol'

const button = { role: 'button', text: 'Create' }

test('sends what was typed, then shows how the run ended', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'run.get': (): Run => ({ status: 'idle' }),
      'run.start': (input): Run => {
        sent.push(input)
        return { status: 'running' }
      }
    }
  })
  const view = await mount(panel, { host })
  await view.type({ label: 'Name' }, ' wine-log ')
  assert.equal(view.find(button)?.props.disabled, true, 'needs website or iPhone')
  await view.select({ label: 'What is it?' }, 'iphone')
  await view.type({ label: 'Idea (optional)' }, `it's "mine" $HOME`)
  await view.press(button)
  assert.deepEqual(sent, [{ kind: 'iphone', name: 'wine-log', idea: `it's "mine" $HOME` }])
  assert.equal(view.find(button)?.props.disabled, true, 'one run at a time')

  // A failure shows the script's message and keeps what was typed.
  await view.post('run.changed', { status: 'failed', message: 'the name is taken' })
  assert.ok(view.find({ text: 'the name is taken' }))
  assert.equal(view.valueOf({ label: 'Name' }), ' wine-log ')

  await view.post('run.changed', { status: 'created', message: 'Done: all of it' })
  assert.ok(view.find({ text: 'Done: all of it' }))
  assert.equal(view.valueOf({ label: 'Name' }), '')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
