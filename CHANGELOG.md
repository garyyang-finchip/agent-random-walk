# Changes

## 0.2.0 (2026-12-25)

The editors assigned the number 8584 in the pull request. This version carries the number and, together with it, the corrections of 0.1.2, which had not been published before.

- `ERCS/erc-9999.md` is now `ERCS/erc-8584.md` and `assets/erc-9999/` is now `assets/erc-8584/`. Scripts, tests and documents follow the new paths.
- `discussions-to` points to the thread under its new title, `ERC-8584: Agent Random Walk`.
- The filing package carries the JavaScript reference files with the extension `.cjs` instead of `.js`. They are CommonJS modules, and their contents are those of the files in `lib/`, `clients/js/` and `walker/` apart from the lines that name another file. The review bot of ethereum/ERCs retitles a pull request that contains a file ending in `.js`, `.html` or `.css` as a website change, and it had done so with this one. `npm run package` now refuses to write such a file.
- The requirements of the specification, the contracts, the schemas, the vectors and the static environments are those of 0.1.2. The specification gained one sentence in its section on the reference implementation, which says what the `.cjs` files are.

## 0.1.2 (2026-12-24)

Corrections after an independent review of 0.1.1. The architecture of the ERC is unchanged.

Reference walker

- The budget is checked before every logical read. A walker whose first place refused it no longer reads the entry again once the budget is spent: with a budget of two it makes two reads and ends with the budget exhausted. The budget counts logical reads, one for an entry and one for a place, however many requests one read takes.
- An entry batch is no longer treated as a list of exits. A complete, empty batch ends the walk because nothing is offered. An empty sample, an empty truncated batch and pages that were not all obtained leave it unknown what else there is, and a batch whose places the walker removed itself showed places: in these cases the walk ends by the walker's choice, and the record says which case it was (`entryView`).
- A walk can end by choice before any place was observed. That is a normal end and not an empty return.
- The result of a walk lists every question that formed (`questions`), not only the first.

Rule plugin (`walker/interest/rule.js`)

- A question that was answered, refused or given up is filed, and the next question can form, in the same walk or in a later one with the same memory. Before, the first question kept the only slot for good.
- A question that was asked is never formed again, whatever came of it. No follow-up is made on a refusal or on silence.
- The extra weight for relations that tend to explain applies only while a question is open. A link that an answer brought keeps its weight until it was followed or the walk ends.
- New option `remember`: 0 turns the plugin's memory of what it read off.

Specification

- Section 3.8: a record must not say that no exit was visible unless the view was complete.
- Section 4.5: a batch is not a list of exits; what an empty batch shows depends on its coverage.
- Test cases for entry batches; the reference walker's budget is described.

Vectors

- Eight cases added (B01 to B08) for entry batches and for a walk that ends at one: 71 cases.

Experiments

- A: one walker with one memory over 400 wake opportunities, in addition to the 300 single walks.
- D: the condition without memory now has the same start and the same budget as the others and turns off only the plugin's memory of what it read. The looks at a place are named for what they are, a count kept by the walker.
- F: second questions are counted.
- G: the link is said to be planted by the experiment.
- Totals: departures are counted apart for the opportunities at which the decision to leave was the walker's.

Other

- The pull request is linked from the README and the filing steps.

## 0.1.1 (2026-12-24)

- `discussions-to` set to the discussion thread.

## 0.1.0 (2026-12-24)

- First package: specification, entry resolver, two reading clients, reference walker, vectors, experiments, demonstrations, static environments.
