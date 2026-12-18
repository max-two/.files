#!/usr/bin/env sh
# New-machine entry point, macOS or Linux. Dotfiles managers that run a repo's
# installer look for this name first. Everything else is declared in mise.toml;
# this only gets mise onto the machine and applies that config.
set -eu
cd "$(dirname "$0")"

# Always our own mise in ~/.local/bin, not one the machine ships: a system mise can
# be too old to read mise.toml, or root-owned and pinned to whatever the machine's
# administrator last installed.
if [ ! -x "$HOME/.local/bin/mise" ]; then
  curl -fsSL https://mise.run | sh
fi
export PATH="$HOME/.local/bin:$PATH"

mise trust
# A system-wide mise config (/etc/mise) is the machine administrator's and can hold
# root-only steps that a user-level bootstrap cannot apply. This bootstrap applies
# only this repo's config.
MISE_SYSTEM_CONFIG_DIR=/nonexistent mise bootstrap --yes
