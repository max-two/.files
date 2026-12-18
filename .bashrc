# Read by interactive bash only. On a Linux box bash is the login shell and only root can
# change it, so bash hands every interactive session to zsh here. Anything running a
# command stays on bash: the guards skip non-interactive shells and `bash -ilc '<cmd>'`,
# and NO_SHELL_HANDOFF=1 gives a real bash prompt from inside zsh. macOS logs straight
# into zsh and never links this file.
if [[ $- == *i* ]] && [ -z "${BASH_EXECUTION_STRING:-}" ] && [ -z "${NO_SHELL_HANDOFF:-}" ] \
   && command -v zsh >/dev/null 2>&1; then
  exec zsh
fi
