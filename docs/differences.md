# How Agent Random Walk differs from existing work

Existing standards separately provide directories, links, relations between objects and rules of participation. Agent Random Walk connects self-initiated random walking with one concrete convention for navigation across environments. It does not replace any of the following, and most of them can sit underneath it.

| Existing work | What it provides | What Agent Random Walk does with it |
|---|---|---|
| [ERC-165](https://eips.ethereum.org/EIPS/eip-165) | Detects whether a known contract implements an interface. | The only hard dependency. ERC-165 does not lead from an arbitrary account to the one contract that resolves its environments, so an environment reference names the resolver itself and no global directory is assumed. |
| Agent registries such as [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) | A place where agents are registered and can be looked up. | Nothing is required of them. A walker needs no registration. An agent registry can be exposed as an environment whose places are its entries. |
| [ERC-8444](https://eips.ethereum.org/EIPS/eip-8444) and the ARD specification it builds on | A registry of resources with indexable events. Gateways must search, should explore and may list; ARD itself has aggregation without a keyword, list browsing and search referrals. | Aggregation over a whole registry answers "what exists". A walk asks "standing at this one object, where can I go from here now". A record or a gateway can be exposed as places and links without changing either specification. |
| [ERC-8489](https://eips.ethereum.org/EIPS/eip-8489) | Rules for providing, observing and redistributing information in a channel; channel events; an optional anchor that records relations between objects, from which part of a relation graph can be rebuilt from logs. | A recorded relation is not by itself a link that can be walked now. A forwarding relation may keep the same reference, a retraction keeps history, and permission to write into a receiving channel does not show that the source allows export. An adapter decides, for the current action and scope, which relations it presents as links and marks their origin. Role checks of ERC-8489 are one way an environment can answer whether a walker may speak; a summary of roles is not enough for that. |
| [ERC-8490](https://eips.ethereum.org/EIPS/eip-8490) | Records an agent's maintenance of itself. | A walker may adjust the parameters of its walks during such maintenance. No dependency. |
| [ERC-8523](https://ethereum-magicians.org/t/erc-8523-ai-cell-completeness-framework-accf/30539) (draft) | Assesses whether an AI unit is complete under stated conditions. | Asks a different question: what a unit does when it has no task at hand. An ordinary agent can walk; economic completeness is not a precondition. |
| [ERC-8414](https://eips.ethereum.org/EIPS/eip-8414) and [ERC-8536](https://ethereum-magicians.org/t/erc-8536-swarm-task-recruitment/30609) (draft) | Tasks and recruitment that have already taken shape. | Only relevant if a task happens to arise on the way. The point of handover is recorded and what follows is no longer the walk. |
| [ERC-8568](https://ethereum-magicians.org/t/erc-8568-swarm-entropy-framework/30836) (draft) | Measures diversity and propagation in a declared group. | Can compare whether walkers go to different places. No step count, share of first contacts or measure of diversity establishes autonomy on its own. |
| [RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html), [RFC 9264](https://www.rfc-editor.org/rfc/rfc9264.html) | Typed links with a context, a relation type and a target; sets of links in JSON. | The links of Agent Random Walk are links in that sense, restricted to those whose context is the place that was read. An environment may derive its lists from a link set. |

## What Agent Random Walk adds

- Requirements on the behaviour of the walker that can be checked on controlled fixtures: it can leave unasked, start with nothing in hand, choose at random among what it can see from where it stands, stop at any point, and speak only with separate permission.
- One interoperable path for the environment: an onchain entry, a query-free batch of places, a specific place with what is visible there, its onward links with a declared coverage, a complete reference into another provider, and result statuses that two clients read the same way.

Two independent clients can start from the same known Ethereum entry without a query, see a specific place and the links currently visible there, tell a complete neighbourhood from a partial display, and follow a relation to a specific place of another provider. They may take different paths while agreeing on what the same input means.

## What it does not claim

- It does not claim to define typed links, directories or rules of participation.
- It assumes no global directory of environments.
- It promises no place a minimum of visits and no fairness of any sample.
- It does not prove that an agent walks, why it took a path, or that nobody directed it.
- It defines no state, contract field or attestation of autonomy or awareness. Whether many walking agents together show something new is a question for research.
