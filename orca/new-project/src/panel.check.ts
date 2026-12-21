// `orca plugin check` draws the panel once per scenario.
import { defineCheck } from 'orca/testing'

export default defineCheck({
  form: {},
  running: { requests: { 'run.get': { status: 'running' } } },
  created: { requests: { 'run.get': { status: 'created', message: 'Done: it is in Orca' } } },
  failed: { requests: { 'run.get': { status: 'failed', message: 'max-two/x already exists' } } }
})
