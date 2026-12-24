# Sepolia evidence run

Status: not yet run. This page says what the run does and how to make it.

## What the run publishes

Two accounts are used. Their first transactions deploy the two resolvers, so both resolver addresses are known in advance, and the static files under `environments/` already name them.

| Account | Role | Deploys |
|---|---|---|
| A `0x3bc69BDd947B5Dc077B45A1Cfa0F5E83C177E6AC` | controller of `m1` and `m2`; pays for the run and funds B | resolver 1 at `0x13447f88014eCa31b80BCEE9Eb55ae9baa723F40` |
| B `0x6C5A742A86aE71a3033F401511482d435474AE3f` | controller of `m3` and `m4` | resolver 2 at `0x26300ccBe0AD0C2737665013D4241f5956E538Ce` |

Both accounts must be unused when the run starts. Only A needs funding.

Fifteen transactions:

1. A deploys resolver 1.
2. A sends B its share of the cost at the current fee.
3. B deploys resolver 2.
4. A publishes `m1` and `m2` in resolver 1; B publishes `m3` and `m4` in resolver 2. Each entry carries the URI and the SHA-256 digest of its descriptor, as listed in `environments/manifest.json`.
5. One further entry in resolver 1 goes through a whole life: create, update, suspend, resume, handover of control to B (which suspends it), takeover by B, retirement by B. Its versions run from 1 to 7.
6. One further entry is published with a digest that does not match its descriptor, to show a client rejecting it.

The script records every transaction in `deployments/sepolia.json`, together with the state of every entry, the ERC-165 answers of both resolvers and the event history of the entry that went through its life.

On a local chain the fifteen transactions used about 2.9 million gas in total, the largest (a deployment) about 0.75 million. Every gas limit is taken from a live estimate. Before its first transaction the script checks that account A can pay for what is left at the current fee, and stops with the amount if it cannot.

## Order of events

1. The repository is public under the name `agent-random-walk`, so that the descriptor URIs resolve, and `node scripts/check-hosted-environments.js` reports no difference between the served files and the local ones.
2. Account A holds Sepolia ETH.
3. The run:

```
npm ci
npx hardhat compile
SEPOLIA_RPC_URL=<url> DEPLOYER_PK=<key of A> SECOND_PK=<key of B> node scripts/sepolia-evidence.js
```

It can be repeated. Steps that are already on chain are skipped.

4. Both clients read everything from the onchain entries and the results are compared; then the reference walker takes one walk from the published entry of `m1`:

```
SEPOLIA_RPC_URL=<url> node scripts/public-read.js
```

It writes `results/public/summary.json` and exits non-zero if the JavaScript client and the Python client differ in any result.

## Publishing from other accounts

The static files are bound to the two accounts above. To publish from two other unused accounts, or under another base URL, write the files again, upload them, and only then run the evidence script:

```
node scripts/build-environments.js --chain 11155111 --deployer-a <account A> --deployer-b <account B> --base <base URL of the hosted environments directory>
```

## Rehearsal

The whole sequence was rehearsed on a local chain that reports Sepolia's chain id (`HARDHAT_CHAIN_ID=11155111 npx hardhat node`), with the same two accounts and with the static files written for a local static host.

- With account A unfunded the first script stopped before its first transaction. With A funded it made fifteen transactions, both resolvers were at the addresses above, and a second run added nothing.
- `check-hosted-environments.js` found 47 of 47 served files identical to the local ones.
- `ARW_ALLOW_LOOPBACK_HTTP=1 node scripts/public-read.js` made 56 reads with each client and the results were identical: 46 `OK`, 6 `NOT_FOUND`, 1 `ADMISSION_REQUIRED`, 2 `RETIRED` (the entry that went through its life) and 1 `INVALID_DESCRIPTION` (the entry with the wrong digest). The walker then took one walk from the entry of `m1`.

A rehearsal shows that the scripts work. It is not evidence about Sepolia or about the public host.

## After the run

`deployments/sepolia.json` and `results/public/` go into the repository, the addresses into the README, and a short note into the first post of the discussion thread.
