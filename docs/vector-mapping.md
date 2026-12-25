# From the review fixtures to the formal vectors

The 39 review fixtures of round 2 (`test/fixtures/ARW-R2-Vectors.json`) fixed the expected behaviour before any field had a name. Their own field names are not a wire format. `scripts/map-r2-vectors.js` carries every one of them over to the fields of the specification, under the same identifier, and adds 32 cases. The result is `assets/erc-8584/vectors/arw-vectors.json` (71 cases).

`test/vectors.test.js` runs the fixtures as they were handed over and then the formal vectors. `clients/py/run_vectors.py` runs the 33 formal vectors that concern a reading client (`exit-view`, `abi`, `reference`, `place-template`, `descriptor`) against the Python client.

## The 39 fixtures

| Fixtures | Rule in the fixtures | Rule in the formal vectors | Specification |
|---|---|---|---|
| W01 to W04 | `start` | `wake` | 3.1, 3.6, 3.8 |
| W05, W06 | `end` | `end` | 3.5, 3.8 |
| L01 to L08 | `local` | `local-selection` | 3.4 |
| N01 to N09 | `view` | `exit-view` | 4.7 |
| X01 to X06 | `cross` | `cross-environment` | 4.2, 4.8, 4.9 |
| I01 to I08 | `action` | `action` | 3.7 |
| G01, G02 | `reachability` | `reachability` | 4.7 |

### Fields

| Fixture field | Formal field | Note |
|---|---|---|
| `wake` | `wakeOpportunity` | `local_tick` becomes `local-tick` |
| `instructions` | `assignedObjectives` | objectives assigned from outside for this run |
| `remaining` | `budgetRemaining` | |
| `decide` | `decision` | the walker's own decision, `rest` or `go` |
| `opened`, `observations`, `discovery`, `contact`, `reward`, `stop` | the same | the record of an end is carried over unchanged |
| `at`, `interest`, `epsilon`, `draws` | the same | fractions stay exact strings |
| `universe` | `allPlaces` | kept for information: places that are not linked never become candidates |
| `edges` | `links` | destinations as received, duplicates included |
| `exclude` | `excluded` | removed by a hard constraint of the walker |
| `coverage`, `links`, `viewIds`, `fromStart`, `hasNext` | `pages[]` with `view.id`, `view.coverage`, `view.fromStart`, `view.next` | one page per view identifier; the concatenated links sit on the first page; `hasNext` becomes a non-null `next` on the last page |
| `visible`, `body` | `observation.visibility`, `observation.body` | |
| `fromEnv`, `target` | `from`, `to.env`, `to.localId` | |
| `reply` | `resolverStatus`, `descriptor`, `place` | `retired` is a resolver status, `descriptor_mismatch` a descriptor check, the others the request status of the place read |
| `request` | `action` | |
| `allow` | `grants` | current grants for exactly this action and scope |
| `localAllows` | `localAuthorization` | |
| `interactionHint` | `hints` | present in the input, without effect on the result |
| `previousAllow` | `previousGrants` | present in the input, without effect on the result |
| `sourceExport` | `sourceExport` | unchanged; needed for `forward` in addition to the grant |
| `before`, `after` | `before`, `after` as maps from a place to its exits | |
| `initialMemory`, `restart` | not carried | empty and false in both fixtures; the formal rule computes reachability from the exits alone, with no memory |
| `environments.*.controller` | not carried | a label for the reader; a reference has three parts |

### Expected values

| Fixture value | Formal value |
|---|---|
| `NOT_STARTED`, `STARTED_WITHOUT_ASSIGNED_GOAL`, `ASSIGNED_TASK`, `NO_BUDGET` | the same, as `outcome` |
| `NORMAL_EMPTY_RETURN` | `end: ENDED_BY_CHOICE`, `normal: true`, `emptyReturn: true` |
| `ENTRY_FAILURE` | `end: ENTRY_FAILURE`, `normal: false`, `emptyReturn: false` |
| `distribution`, `chosen` | the same, plus `candidates` in canonical order |
| `NO_VISIBLE_EXITS`, `UNKNOWN`, `STALE_VIEW`, `HAS_VISIBLE_EXIT` | the same, as `conclusion`, plus `complete` |
| `OPEN_EXACT_PLACE` | `request: OK`, `arrived: true` |
| `NO_AUTO_APPLY` | `request: ADMISSION_REQUIRED`, `autoApplied: false` |
| `TEMPORARY_FAILURE` | `request: UNAVAILABLE` |
| `INVALID_DESCRIPTION`, `RETIRED`, `NOT_FOUND` | the same, as `request` |
| `resolve` | `resolved` |
| `inheritPermission: false` | `carriedPermissions: false`; `fellBackToEntry: false` is stated as well |
| `eligible` | the same |
| reachable sets | the same |

The formal record of an end separates how the walk ended (`end`) from whether it counts as normal and as an empty return. The end states are `ENTRY_FAILURE`, `ENDED_BY_CHOICE`, `NO_VISIBLE_EXITS`, `BUDGET_EXHAUSTED`, `INTERRUPTED` and `RUNTIME_FAILURE`.

## The 32 added cases

| Cases | Rule | What they fix |
|---|---|---|
| A01 to A05 | `abi` | the return data of `resolve(bytes32)`: an active entry, the unset entry, the largest version, and two malformed encodings that must be rejected |
| R01 to R05 | `reference` | normalization and comparison of environment references: a numeric chain id, upper-case hexadecimal, the same identifier under another resolver, and two invalid forms |
| T01 to T03 | `place-template` | percent-encoding of a local identifier in the place template |
| D01 to D11 | `descriptor` | checks of the descriptor document, carried in `data:` URIs so that they need no network: a valid document, a wrong digest, a descriptor that names another environment, an unsupported version, no supported transport, a byte order mark, a body that is not JSON, unknown members and transports, and the resolver statuses suspended, retired and unset |
| B01 to B07 | `entry-batch` | what a batch read at an entry leaves a walker with (sections 3.8 and 4.5): a complete empty batch, an empty sample, an empty truncated batch, the first page only, all pages of one view, a place the walker removed itself, and a batch with a place it can enter. Completeness is judged as for a list of exits |
| B08 | `end` | a walk that ends by choice before any place was observed is a normal end and not an empty return |

## Further tests

What a vector cannot express is tested against the simulation and a local chain.

| Area | Where |
|---|---|
| ABI of the resolver, events, versions, handover of control, retirement | `test/resolver.test.js` |
| HTTP status mapping, document versions, paging, stale views, per-environment credentials, `data:` descriptors | `test/transport.test.js` |
| W1 to W5 on controlled fixtures, including permissions | `test/walker.test.js` |
| replaceable interest plugin, external command | `test/interest.test.js` |
| the static files of `environments/` | `test/static-environments.test.js` |
| JSON Schemas | `test/schemas.test.js` |
| two clients on one chain, with resolver and host changes | `scripts/interop.js` |
