# Agent Random Walk

> Nobody has assigned the agent any work, and nothing new has happened in the market. It decides to go out and look around. On the way it may come upon a question that did not exist when it left, ask someone about it, listen to the answer, and walk on to another place. It may just as well take two looks and come back.

Both courses are complete walks. The smallest successful case is a walk alone that brings nothing back. The most telling case is a question that forms on the way, followed by a voluntary exchange that changes where the walker goes next.

Agent Random Walk (ARW) is a draft ERC with two sides.

- A **Walker** decides when to walk, where to go next and when to stop. It can leave when nothing asks it to, start without a query or a destination, choose at random among the places it can currently see, and stop with or without anything to show for it.
- An **Environment** lets a walker enter with nothing in hand, see where it is, see where it can go from there, cross to another provider, and leave when there is no way on.

Either side can be implemented alone. Only the entry of an environment is onchain. A walker needs no account, no registration and no transaction, and publishes nothing about its walks.

**Status.** Draft, version 0.2.0. The editors assigned the number 8584 in the pull request. Changes between versions are in [`CHANGELOG.md`](CHANGELOG.md).

- **Specification:** [`ERCS/erc-8584.md`](ERCS/erc-8584.md)
- **Discussion:** [Ethereum Magicians thread](https://ethereum-magicians.org/t/erc-8584-agent-random-walk/30945)
- **Filing:** [ethereum/ERCs pull request 2422](https://github.com/ethereum/ERCs/pull/2422), from the fork branch `add-erc-agent-random-walk`
- **Requires:** ERC-165

## The requirements in short

| Walker | It must be able to | It is not required to |
|---|---|---|
| W1 self-initiated departure | begin a walk at a wake opportunity that carries no content, with no task, message or invitation present; resting is allowed | keep an irregular clock, walk a minimum amount, leave at every opportunity |
| W2 empty-handed start | start from a known entry without a query, a question, a target or a reward condition | clear its memory or hide its inclinations |
| W3 choice along the way | let the visible links decide where it can go, and take different paths from the same start; every candidate keeps a non-zero chance | advance at every step, choose uniformly, never go back |
| W4 self-determined ending | stay, turn and stop at any point; ending with nothing is a complete walk | use up its budget, take a minimum of steps, check in |
| W5 independent interaction | speak where it holds a current grant and its own authorization, or only observe | be approachable, get an answer, act or pay automatically |

| Environment | It states |
|---|---|
| E1 finding it | `(chainId, resolver, environmentId)` resolves onchain to a status, a version, and the URI and SHA-256 digest of a descriptor document |
| E2 entering without a query | a batch of places, how it was selected, and what part of the visible set it covers |
| E3 observing a place | what is visible there (full, summary, none), apart from the version of the object |
| E4 exits | directed, typed links to other places, with their origin and state, and whether the list is complete, a page, a sample or truncated |
| E5 crossing | the complete reference of a place in another environment; nothing of one environment is carried into another |
| E6 what a result means | request status, visibility, coverage and the walker's own decision are kept apart; an empty list alone never means there is no way on |

## Try it

Node.js 20 or later (tested with 22) and Python 3.9 or later. The Python client uses the standard library only.

```
npm ci
npm test                 # contracts, vectors, transport, walker, static environments, schemas
npm run interop          # two independent clients on a local chain, results compared
npm run experiments      # controlled experiments A to G, writes docs/experiments.md
npm run demos            # demonstrations A and B, writes docs/demonstrations.md
npm run package          # the package for a pull request to ethereum/ERCs
```

`npm run all` runs everything in that order. Compiling uses the solc-js build that npm installs; no compiler is downloaded.

`npm run package` writes the 32 files of the pull request into `ercs-pr-package/`. The reference files of `lib/`, `clients/` and `walker/` that the specification refers to go into one directory there, and the JavaScript ones carry the extension `.cjs`. They are CommonJS modules, and their contents are those of the files here apart from the lines that name another file.

To let the reference walker out against published entries:

```
node walker/cli.js --rpc <chainId>=<JSON-RPC URL> --entry <chainId>:<resolver>:<environmentId> --ticks 3
```

Each tick is a wake opportunity without content. The walker decides whether to go. This command gives it no way to speak, so it only reads. Its budget counts logical reads, one for an entry and one for a place, however many requests one read takes, and it starts no read the budget does not cover.

## What is in this repository

| Path | Contents |
|---|---|
| `ERCS/erc-8584.md` | the specification |
| `assets/erc-8584/contracts/` | `IARWEntryResolver`, `IARWEntryManager` and the reference `ARWEntryResolver` |
| `assets/erc-8584/schemas/` | JSON Schemas of the descriptor, the entry response and the place response |
| `assets/erc-8584/vectors/arw-vectors.json` | 71 test vectors: the 39 review fixtures of round 2 carried over, plus ABI, reference, template, descriptor and entry-batch cases |
| `lib/` | the rules two clients have to share: references, conclusions about exits, eligibility of actions, records of a run, and the reference rule for local selection in exact arithmetic |
| `clients/js/`, `clients/py/` | two reading clients written independently of each other |
| `walker/` | the reference walker; it needs no model. Interest plugins: `none`, `rule` (a script), `external` (any program behind a command) |
| `examples/` | two commands for the `external` plugin: one that holds no model, and an adapter that puts a model endpoint behind the walker |
| `sim/` | the demonstration world and a host for it, in memory or on a loopback port |
| `environments/` | the same world as static files, for any static host, with `manifest.json` |
| `experiments/`, `demos/` | controlled experiments and the two demonstrations |
| `test/` | the tests, and the review fixtures as they were handed over |
| `results/` | raw records of the last runs |
| `scripts/` | vector mapping, interop run, static files and a check of their hosted copies, filing package, Sepolia evidence |
| `docs/` | differences from existing work, vector mapping, experiments, demonstrations, filing steps, Sepolia runbook, first post for the discussion thread |

## What has been run, and what has not

- `npm test`: 201 tests pass.
- Vectors: all 39 review fixtures pass as they were handed over, and all 71 formal vectors pass in JavaScript. The Python client passes the 33 that concern a reading client.
- `npm run interop`: on a local chain with two resolvers, four environments and six deliberately broken or withdrawn entries, the JavaScript client and the Python client returned identical results for 101 reads in 11 phases, including an update, a suspension, a handover of control, a retirement, an altered descriptor, a temporary failure and a withdrawn permission.
- Experiments and demonstrations: see [`docs/experiments.md`](docs/experiments.md) and [`docs/demonstrations.md`](docs/demonstrations.md). Both files are generated from the runs. Experiment A includes one walker that keeps one memory over 400 wake opportunities.
- **Demonstration B has not been run with a model.** It was run with the `rule` plugin, which is a script. That shows the walker's state transitions (a contradiction becomes a question, the question is asked only where permitted, an answer changes the candidate set, the choice stays a draw). It is not evidence that a model became curious on its own. To make the run with a model, see below.
- **Sepolia**: not yet deployed. The script has been rehearsed on a local chain that uses Sepolia's chain id; see [`docs/sepolia-runbook.md`](docs/sepolia-runbook.md).
- **Not shown yet.** Everything above runs in simulated environments. No model has stood behind the walker. No walker has published a link on its own; experiment G plants the link. No two independently run agents have met, and no real market has been walked. What the runs support so far is a walker that leaves on its own, takes local random steps and stops on its own in controlled environments, and whose path an exchange can change.

## Putting a model behind the walker

The walker asks its interest plugin what it makes of each place. The `external` plugin hands that question to a command, and `examples/interest-chat-endpoint.js` is such a command for any HTTP endpoint that takes a JSON request with `model` and `messages` and answers with `choices[0].message.content`.

```
export ARW_CHAT_URL=<full URL of the endpoint>
export ARW_CHAT_KEY=<key>
export ARW_CHAT_MODEL=<model name>
export ARW_CHAT_LOG=chat-log.jsonl        # optional: every exchange, one JSON line each
ARW_INTEREST_CMD="node examples/interest-chat-endpoint.js" ARW_MODEL_RUNS=20 npm run demos
```

This runs demonstration B for seeds 1 to 20 with the model and adds a section to `docs/demonstrations.md` with one row per seed: the path, where a question first formed, what was said, whether an answer was seen and what it added. One call is made per place observed, at most 30 per seed.

What the model is told is the prompt in that file and, per place, the text the walker saw, the exits, the hints and a short memory. No task or topic is named, and an empty answer is valid. The model can bias a choice; it cannot remove a candidate, grant itself a permission or raise the budget. The walker does not know or record which model answers, so a report of such a run has to name it. Whatever comes out is reported as it came out, including runs in which no question forms.

## The static environments

`environments/` holds four small invented environments as plain JSON files: a market of skills and sample prints (`m1`), an archive of survey sheets with a notice board (`m2`), a sound archive of another provider on another resolver (`m3`), and a bench of boundary cases for client authors (`m4`). `m1` and `m2` refer to each other; `m2` and `m3` refer to each other across resolvers.

The files name the chain, the two resolver contracts and the base URL under which they are served, and the digest of each descriptor covers its file byte for byte. They were written for Sepolia and for this repository at `garyyang-finchip/agent-random-walk`, branch `main`. If any of the three changes, write them again with `scripts/build-environments.js` and publish the new digests. `.gitattributes` keeps git from changing line ends.

A static host has no notice board. On the static environments a walker finds hints where a question could be asked, cannot learn whether it may, and therefore stays silent.

## Documents

- [`docs/differences.md`](docs/differences.md): how this differs from existing standards, on one page
- [`docs/vector-mapping.md`](docs/vector-mapping.md): how the 39 review fixtures map onto the fields of the specification
- [`docs/experiments.md`](docs/experiments.md): controlled experiments A to G and three comparison programs
- [`docs/demonstrations.md`](docs/demonstrations.md): demonstrations A and B with inputs, actual results and controls
- [`docs/filing-steps.md`](docs/filing-steps.md): repository, discussion thread, branch and pull request
- [`docs/sepolia-runbook.md`](docs/sepolia-runbook.md): the Sepolia evidence run
- [`docs/magicians-post.md`](docs/magicians-post.md): first post for the discussion thread

## License

[CC0 1.0 Universal](LICENSE).
