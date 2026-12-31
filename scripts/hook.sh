#!/bin/sh
# Runs before every tool call while the plugin is on, so it leaves as fast as it
# can. Only Best of Tree's own agents and commands go on to the real check.
input=$(cat)
case $input in
  *best-of-tree* | *bestoftree*) ;;
  *) exit 0 ;;
esac
# Without Node there can't be a race, so there is nothing to guard.
command -v node >/dev/null 2>&1 || exit 0
printf '%s' "$input" | node "${0%/*}/hook.mjs" "$1"
