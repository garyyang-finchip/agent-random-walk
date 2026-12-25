# First post for the discussion thread

Category: ERCs. Title and body follow. Posted on 2026-12-24 under the title "Draft ERC: Agent Random Walk - self-initiated random walks by agents, with query-free entry and local navigation across open information environments", and retitled when the number was assigned. The text below is the post as it stands, and its figures are those of version 0.2.0.

---

**Title**

ERC-8584: Agent Random Walk

**Body**

Nobody has assigned the agent any work, and nothing new has happened in the market. It decides to go out and look around. On the way it may come upon a question that did not exist when it left, ask someone about it, listen to the answer, and walk on to another place. It may just as well take two looks and come back.

This draft ERC specifies that behaviour and the minimum an environment has to say for it to continue across providers.

## Summary

The draft has two roles, and conformance can be claimed for either alone.

A **Walker** is an agent implementation that decides when to walk, where to go next and when to stop. Five requirements are stated so that they can be checked on controlled fixtures:

- **W1 self-initiated departure.** There is an execution path on which the walker begins a walk at a wake opportunity that carries no content, with no task, pushed message or invitation present. Resting is a valid decision.
- **W2 empty-handed start.** A walk can begin from a known environment entry without a query, a question, a designated object or a reward condition. Long-standing interests and memory are not objectives.
- **W3 choice along the way.** The links visible at the current place take part in the next step. Among the distinct destinations that remain after the walker's hard constraints, every one keeps a non-zero probability. A program that redraws from the whole environment at every step does not meet this, and neither does one that always takes the highest ranked link.
- **W4 self-determined ending.** The walker can stay, turn and stop at any point. A walk that ends with nothing is a complete walk. A budget is an upper bound and need not be spent.
- **W5 independent interaction.** Reading is the only action the read interface allows. Posting, replying, forwarding, invoking and paying each need a current grant and the walker's own authorization. Hints are not grants, unknown permission means no action, and a refusal or silence is not followed up automatically.

An **Environment** states six kinds of fact:

- **E1** an onchain entry: `(chainId, resolver, environmentId)` resolves to a status, a version, and the URI and SHA-256 digest of a descriptor document. The resolver implements ERC-165. The identifier is stable; control of the entry can be handed over, and an active entry is suspended at the handover until the new controller takes it over.
- **E2** a query-free entry that returns a batch of places, says how the batch was selected, and says what part of the visible set it covers.
- **E3** a place with what is visible there (full, summary, none), kept apart from the version of the object.
- **E4** the onward links of that place: directed, typed, with origin and state, in a list that declares itself complete, a page, a sample or truncated.
- **E5** complete references into other environments. The specific target is kept, and nothing of one environment is carried into another.
- **E6** result semantics: request status, visibility, coverage and the walker's own decision are kept apart. An empty list alone never shows that there is no way on.

One transport, HTTPS with JSON, is mandatory so that two clients need no private agreement.

## What is onchain

Only the entry of an environment. A walker needs no account, no registration and no transaction, and publishes nothing about its walks. `requires` is ERC-165 only.

## What is left out

Verifiable randomness, commitments to trajectories, registries of who may be approached, session credentials, graphs of acquaintance, registries of presence, rewards, minimum activity and any guarantee of exposure. The draft defines no state, contract field or attestation of autonomy or awareness.

## Relation to existing work

ERC-8444 registers resources and names gateway operations that search and optionally explore and list a registry; this draft asks what can be reached from one specific object now. ERC-8489 defines participation rules and an optional anchor of relations between objects; a recorded relation becomes a link only when an environment presents it as one that can be walked now. RFC 8288 and RFC 9264 define typed links and link sets; the links of this draft are links in that sense. The draft does not claim to define typed links, directories or rules of participation.

## Reference implementation and evidence

Repository: https://github.com/garyyang-finchip/agent-random-walk

- An entry resolver with a replaceable controller, with tests for change, suspension, handover and retirement.
- Two reading clients written independently, in JavaScript and Python. On a local chain with two resolvers, four environments and six deliberately broken or withdrawn entries they returned identical results for 101 reads in 11 phases.
- A reference walker that needs no model, with a replaceable interest plugin.
- 71 test vectors, and controlled experiments that separate a local walk from a redraw of the whole environment and from always taking the first link.
- Two demonstrations with their inputs, actual results and controls. The second (a question that only comes up on the way) has so far been run with a rule script in place of a model, and is labelled as such.

## Points on which review is most useful

1. Whether W3, stated as non-zero probability over the distinct destinations that remain after hard constraints, is the right minimum, and whether it can be gamed by labelling preferences as constraints.
2. Whether the four coverage values and the four conclusions about exits are sufficient for clients to agree, in particular for paged lists whose view changes.
3. Whether suspension at a handover of control is the right default, or whether it should be left to the resolver.
4. Whether one mandatory transport is acceptable in an ERC, and what a second transport would have to preserve.
5. Whether the boundary between an interest and an assigned objective (section 3.6) is drawn where implementers can apply it.

Pull request: https://github.com/ethereum/ERCs/pull/2422
