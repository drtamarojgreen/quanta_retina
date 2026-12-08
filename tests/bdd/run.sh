#!/usr/bin/env bash
# Runs every BDD suite in tests/bdd/:
#   designer  Cucumber scenarios for the Rails project designer (needs the test database)
#   console   Gherkin scenarios for the C++ console graph renderer
# Usage: tests/bdd/run.sh [designer|console]   (default: both)
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
suite="${1:-all}"
status=0

if [[ "$suite" == all || "$suite" == console ]]; then
  echo "== console (C++) =="
  build="$(mktemp -d)"; trap 'rm -rf "$build"' EXIT
  g++ -std=c++17 -I "$root/src" "$root/tests/bdd/steps/console/graph_steps.cpp" "$root/src/graph_logic.cpp" -o "$build/bdd_console"
  "$build/bdd_console" "$root"/tests/bdd/features/console/*.feature || status=1
fi

if [[ "$suite" == all || "$suite" == designer ]]; then
  echo "== designer (Cucumber) =="
  if [[ -z "${DATABASE_PASSWORD:-}" && -z "${DATABASE_URL:-}" ]]; then
    echo "warning: DATABASE_PASSWORD is not set; the designer scenarios need the PostgreSQL password (see app/backend/README.md)" >&2
  fi
  (cd "$root/app/backend" && bundle exec cucumber) || status=1
fi

exit "$status"
