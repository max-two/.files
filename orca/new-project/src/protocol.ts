// The panel <-> worker contract, read by src/panel.tsx and src/worker.ts.

/** The last run of create.sh. `message` is what the script printed. */
export type Run =
  | { status: 'idle' | 'running' }
  | { status: 'created' | 'failed'; message: string }

declare module 'orca' {
  interface PluginRequests {
    'run.get': { output: Run }
    /** Starts create.sh and answers at once; `run.changed` reports how it ended. */
    'run.start': { input: { kind: string; name: string; idea: string }; output: Run }
  }
  interface PluginPanelEvents {
    'run.changed': Run
  }
}
