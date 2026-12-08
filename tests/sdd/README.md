# SDD: Sorrel Driven Development scoring

SDD scores the repository's source code against written requirements. It follows the Sorrel
cycle drawn in the demo (Specify → Learn → Observe → Execute → Refine → Research):

| Piece | Where | Role |
| --- | --- | --- |
| **Facts** | `facts/*.fact` | Plain-text empirical requirements: what is checked, in which files, the thresholds, and the weight. |
| **Cards** | `cards/*.cpp` | C++ objects that run a fact's check over the source code and score it 0–100. |
| **Check-ins** | `sorrel_checkins.md` | Each *sip* states an intent and the results expected. |
| **Check-outs** | `sorrel_checkouts.md` | What was achieved. The last section is generated from a real run. |

## Running

```sh
tests/sdd/run.sh               # build (g++, C++17), self-test the cards, score the repository
tests/sdd/run.sh --checkout    # also regenerate the evidence section of sorrel_checkouts.md
tests/sdd/run.sh --card weak_assertions --show 50
```

It prints each card's score, its numeric evidence, and its findings (`file:line [label] text`),
then the repository score and grade. The full results go to `tests/sdd/evidence/report.json`
(not committed). The run exits non-zero when the repository score is below `minimum_score` in
`repository.fact`, or any card is below its `pass_score`.

## Cards

| Card | Looks for | Scored by |
| --- | --- | --- |
| `duplicated_code` | Blocks of N or more significant lines (blank lines, comments, imports, and lone brackets ignored; whitespace normalised) repeated anywhere in scope. | 100 − `penalty` per duplicate block |
| `hardcoded_text` | Credentials and secret fallbacks, local endpoints, machine paths, third-party asset URLs, addresses. | 100 − `penalty` × finding weight |
| `placeholders` | Unfinished-work markers, stubs, pending or empty steps, filler text, debugging leftovers. | 100 − `penalty` × finding weight |
| `weak_assertions` | Assertions in tests, and the weak ones: truthiness, existence only, loose counts, tautologies, C/C++ `assert()` (compiled away under `NDEBUG`). | Share of strong assertions, by weight |
| `consistency` | Lists that must agree across files (catalog, connection types, dependency kinds, rate units). | 100 − `penalty` per mismatch |
| `i18n` | Translation catalogs (flat JSON and nested YAML) that disagree on keys or `{param}`/`%{param}` placeholders, keys used in code but missing from the catalogs, catalog keys nothing uses, and user-facing text in views or backend messages that bypasses the translator. | 100 − `penalty` × finding weight |

Each card reads its patterns from its fact, so the cards' own source never contains the text
they look for. `selftest/card_tests.cpp` checks every card against in-memory fixtures (a card
must find what it claims to and leave clean code alone) and the real facts against known
look-alikes; it runs before every scoring run.

## Fact files

```text
# Comments start with '#'. Keys may repeat.
fact: placeholders
card: placeholders
requirement: Code has no unfinished-work markers ...
weight: 15            # share of the repository score
pass_score: 70        # this card fails below this
penalty: 5            # points per unit of finding weight (penalty-scored cards)
allowed: 0            # finding weight tolerated before penalties start
include: app/frontend/src/**
exclude: ...
pattern: label | weight | flags | regex        # flags: icase, or empty
allow: <glob> | <label or *>                    # findings of that label are fine in those files
```

`repository.fact` holds the repository-wide exclusions (generated, vendored, lock, and data
files), the grade bands, and `minimum_score`. Change a fact only when a requirement changes, and
say why in `sorrel_checkins.md`; a false positive is a pattern bug, fixed by making the pattern
precise, never by raising an allowance.
