# Filing steps

## 1. Repository

Create the public repository `garyyang-finchip/agent-random-walk` with default branch `main` and upload the contents of this package.

The name and the branch matter. The static files under `environments/` are read at

```
https://raw.githubusercontent.com/garyyang-finchip/agent-random-walk/main/environments/
```

and the digests that will be published onchain cover those files byte for byte. If the repository gets another name, run `scripts/build-environments.js` with the new base URL before anything is published onchain.

Two files at the root start with a dot: `.gitattributes` and `.gitignore`. There are no dotfiles in subdirectories. The web upload of GitHub takes at most 100 files at a time, so `environments/` (47 files) goes in a commit of its own and everything else in another.

After the upload, compare what the host serves with the local files:

```
node scripts/check-hosted-environments.js
```

It fetches all 47 files under `environments/`, compares them byte for byte, and checks each served descriptor against the digest in `manifest.json`.

## 2. Discussion thread

Post [`magicians-post.md`](magicians-post.md) in the ERCs category of Ethereum Magicians. The thread URL becomes `discussions-to`.

Posted on 2026-12-24 as topic 30945. When the number was assigned the thread was retitled `ERC-8584: Agent Random Walk`, and its URL is:

```
https://ethereum-magicians.org/t/erc-8584-agent-random-walk/30945
```

The address under the first title leads to the same thread.

## 3. Put the thread URL into the ERC file

Line 6 of `ERCS/erc-8584.md` carries the thread URL, in the repository and on the fork branch:

```
discussions-to: https://ethereum-magicians.org/t/erc-8584-agent-random-walk/30945
```

The EIP linter accepts only a URL of the form `https://ethereum-magicians.org/t/<slug>/<number>`, and `npm run package` checks the line against that form.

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

Discussion: https://ethereum-magicians.org/t/erc-8584-agent-random-walk/30945
Reference repository: https://github.com/garyyang-finchip/agent-random-walk
```

Then add the pull request link to the first post of the thread, by editing that post.

Opened on 2026-12-24:

```
https://github.com/ethereum/ERCs/pull/2422
```

The review bot of ethereum/ERCs sets the title of a pull request itself whenever it runs. For a pull request that adds an ERC it writes `Add ERC: <title>`. If the pull request contains a file ending in `.js`, `.html` or `.css`, it writes `Website: <title>` instead, whatever else the pull request contains. The first package carried eight reference files ending in `.js`, and the bot retitled the pull request `Website: Agent Random Walk`. Since version 0.2.0 the package carries those files as `.cjs`.

A later change to the specification or to the assets goes to the same branch: run `npm run package`, upload the changed files of `ercs-pr-package/` into `ERCS/` and `assets/` of the branch, and check that the pull request still changes 32 files.

## 6. The number

The editors assigned the number 8584 in a review of the pull request on 2026-12-24 (UTC), and asked for the file name and the discussion topic to follow. The pull request had been filed under the placeholder 9999.

On the branch:

1. Delete `ERCS/erc-9999.md`.
2. Delete the directory `assets/erc-9999/`.
3. Upload the folders `ERCS` and `assets` of the filing package, which now holds `ERCS/erc-8584.md` and `assets/erc-8584/`.

The pull request then changes the same number of files as before, 32, all under the new number.

Retitle the thread `ERC-8584: Agent Random Walk`, put the new thread URL into the body of the pull request, and set the title of the pull request back to `Add ERC: Agent Random Walk`. Answer the editor's note inside its review conversation once the checks are green, and resolve the conversation.

`python3 scripts/make-filing-package.py --number <N>` writes the package under another number. That is only of use if the number is ever changed.

## 7. Checks before every upload

```
npm ci
npm run all
```

`npm run package` fails if the package it wrote contains a file ending in `.js`, `.html` or `.css`, CR line ends, CJK characters, an attribution line, a proposal number inside a code span, or an asset link that does not resolve. It also loads the packaged reference code and runs it against the packaged vectors.
