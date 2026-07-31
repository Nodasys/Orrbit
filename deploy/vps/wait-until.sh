#!/usr/bin/env bash

wait_until() {
  local timeout_seconds="$1"
  local description="$2"
  shift 2

  local started=$SECONDS
  local deadline=$((SECONDS + timeout_seconds))
  local interval=1
  local last_observed="not checked"

  while :; do
    if last_observed="$("$@" 2>&1)"; then
      echo "$description ready after $((SECONDS - started))s"
      return 0
    fi
    if ((SECONDS >= deadline)); then
      echo "Timed out waiting for $description after $((SECONDS - started))s. Last observed: ${last_observed:-command failed}" >&2
      return 1
    fi
    echo "Waiting for $description ($((SECONDS - started))s): ${last_observed:-command failed}"
    sleep "$interval"
    if ((interval < 5)); then
      interval=$((interval * 2))
      ((interval > 5)) && interval=5
    fi
  done
}
