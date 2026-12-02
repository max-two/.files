# fwd: forward Coder box ports to the Mac in one command

On the box, `fwd 6006` makes `http://localhost:6006` on the Mac reach port 6006 in the box,
and prints that link. When 6006 is already taken on the Mac the daemon picks the next free
port instead and the printed link says so; asking again for a box port that is already
forwarded prints its existing link. Nothing has to be typed on the Mac: a small daemon there runs
`coder port-forward` on request, and the request travels from the box to the Mac through
an SSH remote forward that the Mac's ssh config adds to every Coder connection.

Files in this directory:

| File | Runs on | What it is |
|---|---|---|
| `fwd` | box (works on the Mac too) | the client: `fwd <port>...`, `fwd list`, `fwd stop <port>\|all` |
| `fwd-listener` | Mac | the daemon, Python 3 standard library, loopback only |
| `fwd-listener.plist` | Mac | launchd agent template for the daemon |
| `~/code/claude-config/herdr-plugins/fwd/` | box | Herdr popup that asks for ports and runs `fwd` (Ctrl+Shift+F); lives in the private config repo, not here |
| `~/.config/fwd/workspaces` | Mac | the workspaces the daemon may forward from; created by hand, not tracked here, because it carries real workspace names |

## On the box

```sh
fwd 6006                # http://localhost:6006 on the Mac -> box port 6006, or the next free Mac port
fwd 3000 6006:7006      # box 3000 as above; box 6006 pinned to Mac port 7006 (an error if 7006 is taken)
fwd list                # what the Mac is forwarding, with pids and start times
fwd stop 6006           # stop the forward on Mac port 6006
fwd stop all
fwd --help
```

`fwd` takes the workspace name from `CODER_WORKSPACE_NAME`, which every Coder box sets;
`FWD_WORKSPACE` overrides it. A forward that is already on that Mac port is replaced. Ports
must be 1024 to 65535. Skills and scripts can call `fwd` directly; it needs nothing installed
(bash and its `/dev/tcp`). Exit status: 0 done, 1 the Mac refused the request (the reason is
printed), 2 the Mac could not be reached or the arguments were wrong.

The Herdr popup is the same thing without typing the command: with the box selected in the
sidebar, Ctrl+Shift+F opens a popup that asks for ports, runs `fwd`, shows the links, and
closes on the next key press. The plugin (`max.fwd`) lives in the private config repo at
`~/code/claude-config/herdr-plugins/fwd`, and that repo's bootstrap links it with the box's
Herdr; by hand, once:

```sh
mise -C ~/code/claude-config run link-herdr-plugins               # or: herdr plugin link ~/code/claude-config/herdr-plugins/fwd
herdr plugin list                                                  # shows max.fwd enabled
herdr plugin pane open --plugin max.fwd --entrypoint ask           # opens it by hand
```

## On the Mac, once

Requires the `coder` CLI logged in (`coder list` works) and this repo's dotfiles applied
(`~/scripts/coder/fwd-listener` exists; `mise dot apply`).

1. Create the allowlist. `~/.config/fwd/workspaces` holds one workspace name per line, as
   `coder list` shows it (`#` starts a comment). The daemon refuses every other name, and
   refuses everything while the file is missing (unless `FWD_WORKSPACE` is set in the plist). It is read on each request, so edits apply
   at once. It is not tracked in this repo because it carries real workspace names, so the
   directory does not exist until you create it:

   ```sh
   mkdir -p ~/.config/fwd
   printf '<workspace>\n' > ~/.config/fwd/workspaces
   ```

2. Install the launchd agent, from the dotfiles repo:

   ```sh
   mise run fwd-listener
   tail -1 ~/.local/state/fwd/listener.log      # "listening on 127.0.0.1:47321; coder=/opt/homebrew/bin/coder; workspaces=['<workspace>']"
   ```

   The task fills the plist template (launchd does not expand `~`) into
   `~/Library/LaunchAgents/dev.max.fwd-listener.plist`, unloads any earlier copy, and loads
   it. launchd then starts the daemon at every login and restarts it if it exits, so this is
   a one-time step; run the task again after pulling a change to `fwd-listener` or its plist,
   which is the only time the running daemon needs replacing. Remove with
   `launchctl bootout gui/$(id -u)/dev.max.fwd-listener`.

   The plist puts `/opt/homebrew/bin` and `~/.local/bin` on the daemon's PATH, which is where
   `coder` is found. If it lives elsewhere, add a `FWD_CODER_BIN` entry to the plist's
   `EnvironmentVariables`.

3. Carry the port into every Coder connection. In `~/.ssh/config`, add the `RemoteForward`
   line to your own `Host *.coder` block, the one above the `# ----START-CODER----` marker that
   also sets `UserKnownHostsFile`:

   ```
   Host *.coder
     UserKnownHostsFile ~/.ssh/known_hosts
     RemoteForward 127.0.0.1:47321 127.0.0.1:47321
   ```

   Coder generates a `Host *.coder` block of its own inside the managed section below the marker.
   Do not put the line there: `coder config-ssh` rewrites that section and the line would vanish
   the next time it runs. OpenSSH applies `RemoteForward` from every matching block, so the line
   works from your block even though Coder's block matches the same hosts.

   The first address is the box end (sshd listens there, on the box's loopback), the second
   is the Mac end (the daemon). Herdr's managed SSH connection is OpenSSH with this config, so
   it carries the forward; so does a plain `ssh <workspace>.coder`. A connection opened before the
   line was added does not have it: reconnect the machine in Herdr (or restart its server).

4. Try it from the box: `fwd list` should print `no forwards running`.

Locally, with the daemon running, the client works on the Mac too:
`FWD_WORKSPACE=<workspace> fwd 6006`.

## Protocol

One TCP connection per request, one line in, text lines out, the last one `ok` or
`err <reason>`:

```
fwd <workspace> <remote-port>[:<local-port>] ...   -> forwarded|replaced <local> <ws> <remote> pid <pid>
list                                               -> forward <local> <ws> <remote> pid <pid> since <utc-time>
stop <local-port>|all                              -> stopped <local> <ws> <remote>
```

Any request may also return `exited <local> <ws> <remote> pid <pid>` for a forward found
dead (its record is removed) or `stale ...` for a record whose pid is no longer a
`coder port-forward`. The daemon serves one connection at a time, reads at most 512 bytes,
and gives a client five seconds to send its line.

## Security model, in plain words

The daemon binds to the Mac's loopback only; nothing on the network can reach it. The only
way in is the SSH remote forward, which exists only inside your authenticated SSH session to
the box, and sshd keeps the box end on the box's loopback (`GatewayPorts` defaults to no), so
only processes on the box can use it. The daemon accepts a fixed grammar: three verbs, a
workspace name that must appear in `~/.config/fwd/workspaces`, and ports as digits in 1024 to
65535. Nothing from a request ever reaches a shell: the one program it starts is `coder`,
through an argument list (`coder port-forward <workspace> --tcp <local>:<remote>`), as your
user, with no elevated rights. A compromised box could therefore do exactly what you can do
with it: make your Mac's `localhost:<port>` forward to a port in an allowed workspace, list
those forwards, or stop them. It cannot run other commands, choose another program, or read
Mac files. Every request and every start or stop is appended to
`~/.local/state/fwd/listener.log` on the Mac, and each forward's `coder` output goes to
`~/.local/state/fwd/<port>.log`.

Forwards run detached from the daemon, so restarting or unloading the daemon leaves them
up (`fwd list` still shows them, `fwd stop all` ends them).

## Troubleshooting

- **`fwd: nothing is listening on 127.0.0.1:47321 in this box`.** No SSH session to the box
  carries the remote forward. Check the `RemoteForward` line, then reconnect the box in
  Herdr. On the box, `ss -ltn | grep 47321` shows whether sshd holds the port.
- **`fwd: connected ... but the Mac did not answer`.** The forward is up but the daemon is
  not accepting on the Mac. `launchctl print gui/$(id -u)/dev.max.fwd-listener` and
  `~/.local/state/fwd/launchd.err.log` say why; `launchctl kickstart -k ...` restarts it. A
  second ssh session to the same box also prints
  `Warning: remote port forwarding failed for listen port 47321`; that is harmless while the
  first session is up, because the box end is already served.
- **`err workspace 'x' is not in ~/.config/fwd/workspaces`.** Add the name there; no
  restart needed. On the box, `echo $CODER_WORKSPACE_NAME` shows what `fwd` sends.
- **`err port 7006 on the Mac is already taken by Google Chrome (pid 123); ...`.** Only a
  pinned `<port>:<local-port>` gets this; the daemon checks the Mac port before starting
  anything. Pin a different Mac port, or drop the pin and let the daemon pick one.
- **`err coder port-forward for 6006:6006 exited with status 1: ...`.** The daemon started
  `coder` and it quit within 1.5 seconds. The line carries the end of its output; the usual
  cause is the Coder session on the Mac having expired (`coder login` there). Full output:
  `~/.local/state/fwd/<port>.log`.
- **`err coder not found on the listener's PATH`.** Set `FWD_CODER_BIN` in the plist.
- **A link is printed but the page does not load.** The forward is up on the Mac, but nothing
  listens on that port in the box, or it listens on an address other than `localhost`. Check
  the server in the box (`ss -ltn`); `fwd list` confirms the forward is still running.
- **Ctrl+Shift+F does nothing.** The plugin is linked per machine; with Local selected
  there is no `max.fwd`. On the box: `herdr plugin list` (if `max.fwd` is missing,
  `mise -C ~/code/claude-config run link-herdr-plugins`), and `herdr plugin log list --plugin
  max.fwd` for the popup's output.
- **Where everything is logged.** Mac: `~/.local/state/fwd/listener.log` (every request),
  `~/.local/state/fwd/<port>.log` (each forward's `coder` output), `launchd.out.log` and
  `launchd.err.log` (the daemon's own stdout and stderr).
