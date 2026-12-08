# Tests

| Directory | What | Run |
| --- | --- | --- |
| `bdd/` | Behaviour scenarios in Gherkin. `features/designer/` and `steps/designer/` are Cucumber for the Rails project designer, including the two scenario projects (`scenario_projects.feature`) and internationalization; the designer suite needs `DATABASE_PASSWORD` set; `features/console/` and `steps/console/` drive the C++ console graph renderer through a small Gherkin runner. `support/` loads Rails for Cucumber. | `tests/bdd/run.sh` (or `designer` / `console`) |
| `sdd/` | Sorrel Driven Development scoring: plain-text facts in `sdd/facts/`, C++ cards in `sdd/cards/` that check the source code (duplication, hardcoded text, placeholders, weak assertions, consistency, internationalization) and score the repository. See `sdd/README.md`. | `tests/sdd/run.sh` |
| `cypress/` | Cypress end-to-end tests for the static demo (`docs/index.html`): its interactions, the app features it previews, and the structural restrictions PR-1, PR-2, AR-1, AR-2. | `npm run cypress:run` |
| `unit/` | Jest unit tests for the TypeScript demo utilities. | `npm test` |
| `unit_tests.cpp` | C++ unit tests for the console renderer. | `g++ -std=c++17 -I src tests/unit_tests.cpp src/graph_logic.cpp -o unit && ./unit` |
| `test_interactions.py` | Python Playwright interaction tests for the demo, served at `http://localhost:8080`. | `python3 -m venv tests/.venv && tests/.venv/bin/pip install -r tests/requirements.txt` once; then `python3 -m http.server 8080 -d docs` and `tests/.venv/bin/python tests/test_interactions.py` |

The designer application's own suites live with it: RSpec in `app/backend/spec`,
Node unit tests in `app/frontend/test`, and Playwright browser tests in `app/frontend/e2e`.
Performance benchmarks (not tests) are `bin/rails scale:benchmark` in `app/backend` and
`node bench/designer.bench.js` in `app/frontend`; see `docs/scaling-assessment.md`. The browser
suite's `large_project.e2e.js` checks the large-project drawing itself.
