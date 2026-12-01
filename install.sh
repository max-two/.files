#!/usr/bin/env sh
# New-machine entry point (macOS or a Coder Linux box). `coder dotfiles <repo>`
# runs the first of install.sh, install, bootstrap.sh, ... that it finds, so this
# name is what Coder's dotfiles module picks up. Everything else is declared in
# mise.toml; this only gets mise onto the machine and applies that config.
set -eu
cd "$(dirname "$0")"

# Always our own mise, not the one a Coder box ships: older templates have an apt
# mise (/usr/bin/mise) too old to parse mise.toml, the current one a root-owned
# /usr/local/bin/mise that reads it fine but only updates when the template does.
if [ ! -x "$HOME/.local/bin/mise" ]; then
  curl -fsSL https://mise.run | sh
fi
export PATH="$HOME/.local/bin:$PATH"

mise trust
# A Coder box from the current template has a system config in /etc/mise, which the template
# applies as root on every start. Hide it here, or this user-level bootstrap tries to apply it
# too (root-only hooks, apt installs). MISE_IGNORED_CONFIG_PATHS is not enough: mise 2026.11
# still reads ignored files for its bootstrap history and then fails on them as untrusted.
MISE_SYSTEM_CONFIG_DIR=/nonexistent mise bootstrap --yes

# Coder accounts start on bash and have no password, so mise's own login-shell
# setting (a plain chsh) fails there. mise installs zsh above.
if [ "$(uname -s)" = Linux ]; then
  sudo chsh -s /bin/zsh "$(id -un)"
fi
