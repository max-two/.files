# Login shells only. macOS /etc/zprofile runs path_helper after ~/.zshenv and reorders
# PATH; re-sourcing the PATH file restores our order. Terminal windows on macOS are
# login shells, so every new one passes through here.
source "${ZDOTDIR:-$HOME}/.zsh_path.zsh"
