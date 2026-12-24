# Filing steps

## 1. Repository

Create the public repository `garyyang-finchip/agent-random-walk` with default branch `main` and upload the contents of this package.

The name and the branch matter. The static files under `environments/` are read at

```
https://raw.githubusercontent.com/garyyang-finchip/agent-random-walk/main/environments/
```

and the digests that will be published onchain cover those files byte for byte. If the repository gets another name, run `scripts/build-environments.js` with the new base URL before anything is published onchain.

Two files at the root start with a dot: `.gitattributes` and `.gitignore`. There are no dotfiles in subdirectories. The web upload of GitHub takes at most 100 files at a time, so `environments/` (47 files) goes in a commit of its own and everything else (86 files) in another.

After the upload, compare what the host serves with the local files:

```
node scripts/check-hosted-environments.js
```

It fetches all 47 files under `environments/`, compares them byte for byte, and checks each served descriptor against the digest in `manifest.json`.

## 2. Discussion thread

Post [`magicians-post.md`](magicians-post.md) in the ERCs category of Ethereum Magicians. The thread URL becomes `discussions-to`.

Posted on 2026-12-24:

```
https://ethereum-magicians.org/t/draft-erc-agent-random-walk-self-initiated-random-walks-by-agents-with-query-free-entry-and-local-navigation-across-open-information-environments/30945
```

## 3. Put the thread URL into the ERC file

Line 6 of `ERCS/erc-9999.md` carries the thread URL, in the repository and on the fork branch:

```
discussions-to: https://ethereum-magicians.org/t/draft-erc-agent-random-walk-self-initiated-random-walks-by-agents-with-query-free-entry-and-local-navigation-across-open-information-environments/30945
```

The EIP linter accepts only a URL of the form `https://ethereum-magicians.org/t/<slug>/<number>`. Until version 0.1.0 the line held a placeholder that failed the linter on purpose, so that a pull request could not go green without the real URL.

## 4. Branch

In the fork `garyyang-finchip/ERCs`:

1. On `master`, use "Sync fork", so that the branch starts from the current upstream.
2. Create the branch `add-erc-agent-random-walk` from `master`.
3. On that branch, "Add file", "Upload files": upload the folders `ERCS` and `assets` of the filing package, 32 files in one commit. Commit message: `Add ERC: Agent Random Walk`.

The branch must then hold upstream `master` plus exactly those 32 files:

```
https://github.com/ethereum/ERCs/compare/master...garyyang-finchip:ERCs:add-erc-agent-random-walk
```

## 5. Pull request

Title:

```
Add ERC: Agent Random Walk
```

Body:

```
Adds a draft ERC, Agent Random Walk.

It defines how an agent can begin exploring without an assigned objective, choose among locally available paths at random, and stop without producing a result, and how an environment publishes an onchain entry point and exposes observable places and onward links across providers.

- Walker requirements W1 to W5 and environment requirements E1 to E6; conformance can be claimed for either role alone
- requires: ERC-165 only
- assets: entry resolver contracts, JSON Schemas, example documents, test vectors, two independent reading clients and a reference walker

Discussion: <thread URL>
Reference repository: https://github.com/garyyang-finchip/agent-random-walk
```

Then add the pull request link to the first post of the thread, by editing that post.

## 6. When a number is assigned

```
python3 scripts/make-filing-package.py --number <N>
```

writes `ercs-pr-package/ERCS/erc-<N>.md` and `ercs-pr-package/assets/erc-<N>/`. On the branch, delete `ERCS/erc-9999.md` and `assets/erc-9999/` and upload the new files. Retitle the thread `ERC-<N>: Agent Random Walk` and set `discussions-to` to the new thread URL. Answer the editor's note inside its review conversation once the checks are green, and resolve the conversation.

## 7. Checks before every upload

```
npm ci
npm run all
```

`npm run package` fails if the package it wrote contains CR line ends, CJK characters, an attribution line, a proposal number inside a code span, or an asset link that does not resolve. It also loads the packaged reference code and runs it against the packaged vectors.
