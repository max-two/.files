#!/usr/bin/env bash
set -euo pipefail

# create.sh <website|iphone> <name> [idea]: start a new project from one of the owner's
# template repos: a private GitHub repo, its clone in ~/code, a project in Orca, and a
# Claude chat open in it, ready to plan. src/worker.ts runs it; the panel shows stdout when
# it succeeds and stderr when it fails.
# Nothing is created until every check passes, and nothing is ever deleted: a step that
# fails prints what exists and the commands that finish the job.

owner="max-two"

die() {
  printf '%s\n' "$1" >&2
  exit 1
}

# quote <words...>: print a command so it can be pasted back, single-quoting where needed.
quote() {
  local word sq="'\\''" sep=""
  for word in "$@"; do
    [[ "$word" =~ ^[A-Za-z0-9_./:-]+$ ]] || word="'${word//\'/$sq}'"
    printf '%s%s' "$sep" "$word"
    sep=" "
  done
}

# chain <commands...>: join printed commands with &&, so a failed one stops the rest.
chain() {
  printf '%s' "$1"
  shift
  [ $# = 0 ] || printf ' &&\n%s' "$@"
}

# stop <step> <what exists>: report a failure after something was created. What is left
# to run is in $todo.
stop() {
  {
    printf '\n%s\n' "$1"
    printf 'What exists: %s\n' "$2"
    printf 'Nothing was deleted. To continue, run this in a terminal:\n\n%s\n' "$todo"
  } >&2
  exit 1
}

case "${1:-}" in
  website) template="sveltekit-app-template" section="Start a new project" ;;
  iphone) template="ios-app-template" section="Start a new app" ;;
  *) die "Choose a website or an iPhone app" ;;
esac
name="${2:-}"
idea="${3:-}"

repo="$owner/$name"
dir="$HOME/code/$name"
# How Orca's own skill picks the command: sessions Orca starts name their executable.
orca="${ORCA_CLI_COMMAND:-orca}"

# --- Checks: nothing is created before all of these pass ---

if ! [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$ ]] || [[ "$name" == *.git ]]; then
  die "'$name' can't be a repo name: use letters, digits, '-', '_' and '.', starting with a letter or digit"
fi
if [ -e "$dir" ] || [ -L "$dir" ]; then
  die "$dir already exists; pick another name"
fi
for tool in gh git jq "$orca"; do
  command -v "$tool" >/dev/null || die "$tool is not installed or not on PATH"
done
gh auth status --active --hostname github.com >/dev/null ||
  die "gh is not signed in to GitHub; run: gh auth login"
# Only a 404 means the name is free; any other error means we don't know.
if found="$(gh api "repos/$repo" --jq .full_name 2>&1)"; then
  die "$found already exists on GitHub; pick another name"
elif [[ "$found" != *"HTTP 404"* ]]; then
  die "couldn't check whether $repo exists on GitHub: $found"
fi
# `orca status` succeeds even when the app is closed, so read what it says.
"$orca" status --json | jq -e '.result.runtime.reachable' >/dev/null ||
  die "Orca isn't answering; try again, or restart it"

# --- The steps, and how to finish by hand from each one ---

prompt="This is a new project, just created from our template $owner/$template. Read AGENTS.md, then follow \"$section\" in README.md; the repo already exists, so start from the step after creating it. Plan it with me before you build anything."
if [ -n "$idea" ]; then
  prompt+=" The idea, in my words: $idea"
else
  prompt+=" I haven't described the idea yet, so start by asking me for it."
fi

clone=(gh repo clone "$repo" "$dir" -- --branch main)
add=("$orca" repo add --path "$dir" --json)
launch=("$orca" agent launch --agent claude --surface chat --worktree "path:$dir" --focus --prompt "$prompt" --json)

mkdir -p "$HOME/code"
cd "$HOME/code"

# GitHub fills a template repo in the background. For a template, gh clones the template's
# default branch by name and retries while that branch doesn't exist yet, so success means
# main arrived. It gives up after a few tries, with the repo already created.
if ! gh repo create "$repo" --template "$owner/$template" --private --clone >/dev/null; then
  if ! gh api "repos/$repo" >/dev/null 2>&1; then
    die "GitHub didn't confirm that $repo was created (see the error above). Check https://github.com/$repo before trying again"
  fi
  if [ ! -e "$dir" ]; then
    todo="$(chain "$(quote "${clone[@]}")" "$(quote "${add[@]}")" "$(quote "${launch[@]}")")"
    stop "the repo was created, but cloning it failed; GitHub may still be copying the template" \
      "https://github.com/$repo, and no local folder"
  fi
fi
if ! git -C "$dir" cat-file -e refs/heads/main:AGENTS.md 2>/dev/null || [ ! -f "$dir/AGENTS.md" ]; then
  todo="$(chain "$(quote git -C "$dir" fetch origin)" "$(quote git -C "$dir" checkout -B main origin/main)" \
    "$(quote "${add[@]}")" "$(quote "${launch[@]}")")"
  stop "the clone doesn't have the template's files on main; GitHub may still be copying them" \
    "https://github.com/$repo and $dir"
fi

if ! out="$("${add[@]}")"; then
  printf '%s\n' "$out" >&2
  todo="$(chain "$(quote "${add[@]}")" "$(quote "${launch[@]}")")"
  stop "Orca didn't add the project" "https://github.com/$repo and $dir, with the template's files"
fi

exists="https://github.com/$repo and $dir, added to Orca"
if ! out="$("${launch[@]}")"; then
  printf '%s\n' "$out" >&2
  todo="$(quote "${launch[@]}")"
  # When Orca can't tell whether the chat started, a plain second launch could open two.
  # It gives an ID that makes the repeat safe, from the same directory.
  operation="$(jq -r '.error.data.operationId // empty' <<<"$out" 2>/dev/null || true)"
  if [ -n "$operation" ]; then
    todo="$(chain "$(quote cd "$PWD")" "$(quote "${launch[@]}" --retry-launch "$operation")")"
  elif [[ "$out" == *agent_session_operation_unknown* ]]; then
    exists+=". The chat may have opened too: look in Orca first, and continue only if it didn't"
  fi
  stop "the Claude chat didn't open" "$exists"
fi

echo "Done: https://github.com/$repo is in $dir and in Orca, with Claude open in it"
# Orca can open a terminal instead when a chat isn't possible; it says why.
jq -r '.result | select(.outcome.kind == "terminal") | "It opened as a terminal, not a chat: \(.receipt.detail)"' <<<"$out"
