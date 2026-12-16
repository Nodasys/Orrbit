#!/usr/bin/env bash
# Wakes the IPv6 route through the host's gateway and records whether it works.
# The gateway at times forgets this server, and IPv6 visitors then time out. It remembers again
# when it gets a neighbour solicitation from the public address. Linux sends one by itself once a
# few packets in a row went unanswered, hence the long second ping.
# One line per run: "<unix time> <1 = ok, 2 = ok after a retry, 0 = no answer>".
# The API reads this file for the System status page.
set -euo pipefail

log="${ORRBIT_IPV6_LOG:-/opt/orrbit/data/reliability/ipv6.log}"
keep_lines=10080 # 7 days, one line a minute

if ping -6 -q -c 1 -W 3 2606:4700:4700::1111 >/dev/null 2>&1; then
  result=1
elif ping -6 -q -c 8 -i 2 -W 3 2001:4860:4860::8888 >/dev/null 2>&1; then
  result=2
else
  result=0
fi

next="$(mktemp "${log}.XXXXXX")"
trap 'rm -f "$next"' EXIT
{
  if [ -f "$log" ]; then tail -n "$((keep_lines - 1))" "$log"; fi
  printf '%s %s\n' "$(date +%s)" "$result"
} > "$next"
chmod 0644 "$next"
mv -f "$next" "$log" # atomic: the API never reads half a file
