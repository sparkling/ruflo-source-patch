# ADR-041. Exact Codex model mappings in 9Router

Implemented and verified on 11 December 2026.

## Context

The Mac runs the shared gateway. Hetzner reaches it through a relay.
9Router 0.6.1 omitted Astra 6.3 from its built-in Codex list. Adding the exact
model to the router catalogue made it visible in `/v1/models`, but the first
request returned HTTP 503 with an upstream 400 for an unsupported model.
The provider catalogues on two sampled accounts also omitted the model.

## Decision

Keep the user's model choice intact. Use the existing Codex connection and
9Router's authenticated model settings. Check the current entries before
writing. Preserve other aliases, defaults and account order.

1. Register `gpt-6.3-astra` as an LLM under provider alias `cx` through
   `POST /api/models/custom`.
2. Map the bare name to the same model with `PUT /api/models/alias` and
   `{"alias":"gpt-6.3-astra","model":"cx/gpt-6.3-astra"}`.
3. Align the gateway's Codex catalogue and request headers with the installed
   Codex CLI version. The [patch](../../scripts/patches/9router-codex-client-6061.patch)
   changes the 9Router registry constant from 0.167.1 to 0.177.1 and updates
   its tests and baseline. It applies to 9Router 0.6.1 at
   `d70dace44f86d7bb7d0c8712ab706c1a58afe8ba`. The running gateway uses
   the matching change in four compiled registry copies. Codex is unchanged.

## Verification

Both sampled provider catalogues went from 23 to 25 entries, adding Astra 6.3
and its review variant. The bare name completed a nonstreaming request. The
qualified name completed a streaming request that returned `gpt-6.3-astra`.
Both went through Hetzner, returned HTTP 200 and supplied the expected text.
Review mode was only listed. Five focused suites passed all 56 tests.

Clearing the failed probe's cooldown on an unavailable account also cleared
unrelated model locks. We restored 56 exact timestamps, including three live
cooldowns, and verified them through 9Router. Avoid the reset action on this
version. See [#4250](https://github.com/decolua/9router/issues/4250#issuecomment-7635891195).

## Retirement

After [#6061](https://github.com/decolua/9router/issues/6061#issuecomment-7635890571),
test an unmodified release against the provider catalogue and both request forms.
Retire the version adjustment once those checks pass. Remove the custom entry
only when the native catalogue supplies it. Keep the bare alias until that name
routes to the exact model without it.
