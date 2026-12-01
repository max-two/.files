# Shared by the yazi scripts in this directory, which source it with
#   . "$(dirname "$0")/_lib.sh"
# It covers the two things that differ per machine: the clipboard and the
# browser. macOS has pbcopy and open. A Coder box has no clipboard tool and no
# browser, and Herdr (0.9.5) offers no clipboard or open-URL command, so the
# clipboard is reached through the terminal: an OSC 52 escape written to
# /dev/tty, which the terminal (through Herdr and SSH) applies to the Mac's
# clipboard. A URL is copied the same way and printed, for a Ctrl+click in Herdr.

case "$(uname -s)" in
  Darwin) _yazi_on_mac=1 ;;
  *) _yazi_on_mac=0 ;;
esac

# clip: copy stdin to the clipboard.
clip() {
  if [ "$_yazi_on_mac" = 1 ]; then
    pbcopy
  elif { : > /dev/tty; } 2>/dev/null; then
    # tr strips the line breaks GNU base64 inserts every 76 characters.
    printf '\033]52;c;%s\a' "$(base64 | tr -d '\n')" > /dev/tty
  else
    echo "no clipboard: no pbcopy and no terminal for OSC 52" >&2
    return 1
  fi
}

# open_url <url>: open it in the browser, or copy and print it where there is none.
open_url() {
  if [ "$_yazi_on_mac" = 1 ]; then
    open "$1"
  else
    printf '%s' "$1" | clip
    printf '%s\n' "$1"
  fi
}
