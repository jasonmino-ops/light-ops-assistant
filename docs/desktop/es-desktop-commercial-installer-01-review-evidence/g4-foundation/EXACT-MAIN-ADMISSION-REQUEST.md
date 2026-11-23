# Exact RC1 Foundation main admission request — NOT AUTHORIZED / NOT EXECUTED

Preparation main baseline `5938499bfa582828ebfa3e7fb302940d6c3df462`; rule candidate `26dbd2c27264d961f91308dd31c2ec8bead15bda`. Separate Founder exact formal signing and remote authorization are required. Do not merge the Product branch.

## Seven sealed paths

1. desktop/scripts/build-single-installer.mjs
2. desktop/scripts/rc1-foundation-policy.mjs
3. desktop/scripts/release-foundation.mjs
4. desktop/tests/rc1-foundation-policy.test.ts
5. docs/desktop/es-desktop-commercial-installer-01-rc1-foundation.json
6. docs/desktop/es-desktop-commercial-installer-01-rc1-foundation-approval.json
7. docs/desktop/es-desktop-commercial-installer-01-rc1-foundation-build-inputs.json

EXACT-MAIN-PATHS.json is the machine list. CANDIDATE-BINDING.json gives code and record hashes. Exact patch against main is EXACT-MAIN-ADMISSION.patch, SHA-256 `45ae17fff626d15d2e8556ff46c50099aaf9a47fba25c84fb904c052b2cf9b89`. It includes only rule code/tests and these records, not Product runtime/installer/identity changes or RC version metadata. Never push or merge a broader Product/evidence HEAD under this request.

## Minimum future controlled operation

1. Founder formally signs the exact source/payload/frozen snapshot in SIGN-OFF-REQUEST.md and disposes any applicable mandatory raw baseline failures. Not done this turn.
2. Start a governance-only codex branch at freshly fetched clean main. Recheck Production lineage, platform rules/checks and the exact patch; stop/revalidate on drift. Apply only the seven-path preparation patch.
3. Verify the original signature, then finalize only receipt status and formal fields: ACTIVE, real approvedBy/signedAt/sourceReference, candidateCommit26dbd2c2. Payload and frozen digests stay sealed. ACTIVE receipt bytes differ from this PENDING draft and require exact review before admission, not an unattended status flip.
4. Obtain separate Founder Push/Merge approval bound to that final governance commit and exact paths. Only then perform controlled admission/readback. This document authorizes no remote action. PENDING records on main still reject.
5. In the Product worktree, synchronize only needed trusted records and commit locally for clean-source checks; revalidate all source/component bindings. No Add-on rebuild is needed. Other mandatory NSIS/frozen/regression gates are not waived.
6. Under the applicable next build authorization, run the original Desktop installer command with the same exact verified Add-on installer/manifest arguments. The new wrapper checks policy before staging/compile. Only inherited launcher GIT_PAGER removal is necessary if present; no signing/source overrides.

## Source/object/input and CI prerequisites

The review/build host must have exact source-base/Product/Addon Git objects and the candidate commit, the fixed Add-on installer/manifest, and pinned sibling Provider source/artifacts. Tests use real byte-pinned local inputs; they are not self-contained generic CI fixtures. CI/Windows were not executed. Supplying trusted objects/inputs elsewhere must preserve provenance and requires any applicable separate ref-push approval. Do not merge Product source into main merely to supply objects.

## Risk and independent gates

Formal write/verify continue rejecting RC1. Active internal policy accepts only the exact task branch/source. Trust uses existing origin/main metadata and human-verified formal approval; no new signing certificate or machine invocation counter exists. Close/revoke through separately authorized trusted governance when appropriate; no additional Add-on build occurs here.

Formal signing, actual build/output inspection, Windows installation and FIELD remain independent. No deployment, credential use or hardware effect is part of this seven-file admission. All remote actions remain prohibited this turn.
