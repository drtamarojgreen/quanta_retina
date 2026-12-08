#!/usr/bin/env bash
# Builds the SDD cards (C++17), runs their self-tests, then scores the repository.
#   tests/sdd/run.sh               score the repository; exit 1 if it falls below the bar
#   tests/sdd/run.sh --checkout    also regenerate the evidence section of sorrel_checkouts.md
#   tests/sdd/run.sh --card NAME   one card only
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
build="${SDD_BUILD_DIR:-$here/evidence/build}"
mkdir -p "$build"
flags=(-std=c++17 -O2 -Wall -Wextra -I "$here")
cards=("$here"/cards/*.cpp)
g++ "${flags[@]}" "${cards[@]}" "$here/selftest/card_tests.cpp" -o "$build/card_tests"
"$build/card_tests" "$here/facts"
g++ "${flags[@]}" "${cards[@]}" "$here/runner.cpp" -o "$build/sdd"
args=(--root "$root")
for arg in "$@"; do
  if [[ "$arg" == "--checkout" ]]; then args+=(--checkout "$here/sorrel_checkouts.md"); else args+=("$arg"); fi
done
exec "$build/sdd" "${args[@]}"
