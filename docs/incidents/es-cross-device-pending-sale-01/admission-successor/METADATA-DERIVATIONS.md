# Exact post-approval metadata derivations

These are inactive templates. No new Founder approval or trusted-main contract registration is currently claimed.

The approved executable inputs are the ten exact `contractPathsSha256` entries, the twenty-three exact `productInputsSha256` entries, and the final immutable source/patch identity in `SEALED-CONTRACT-PROPOSAL-MANIFEST.json`. Fourteen product corrections and two fixture successors are distinct sets; their union is the sixteen-entry correction map embedded in the verifier and contract record. No executable path/hash or product behavior may change during metadata completion.

After a real exact Founder authorization, only these metadata derivations may be performed:

1. Record the actual new authorization quote and recording time, with `kind=FOUNDER_EXACT_CONTRACT_AND_PRODUCT_SUCCESSOR` and this task ID. A recording timestamp is not a fabricated message timestamp or signature.
2. Record the actual independent reviewer/result and SHA-256 of `docs/freezes/ES-CROSS-DEVICE-PENDING-SALE-01-CONTRACT-REVIEW.md`.
3. Fill the actual approval's UTC `deadlineExclusive`. Do not inherit a past task's deadline or grant.
4. Finalize the six-path scope record's authorization/status/recording metadata. Preserve its exact path set and approved content digests: four unchanged predecessor paths, the new exact order-cancel digest, and the new exact `/api/sales` digest. Compute the finalized scope bytes' SHA-256 into `scopeSuccessorSha256`.
5. Create the passive archive commit from actual bootstrap `3fd1ceacde11788c0dd0bb71ec3011df479dbffd` in the planned docs-only branch. Fill `preparationArtifacts.commitSha` with that actual immutable commit and `pathsSha256` with every exact changed passive file under `docs/incidents/es-cross-device-pending-sale-01/admission-successor/`. The validator requires only regular `100644` `.md/.json/.log/.txt/.patch/.png` files, exact full-tree delta and no active or outside history. Executable helpers must be archived as `.mjs.txt` / `.py.txt`, not `.mjs` / `.py`.
6. Set approved record status/approver only when that actual authorization exists. Recompute the final JSON cross-hashes and record exact registration bytes; metadata must remain truthful about whether real main registration has happened.

There is no recursive self-hash. The actual contract record is outside the archive and references the passive archive commit/map. The archived record is only the inactive template with null/empty preparation fields. Neither the source code nor an archived template is rewritten to include its own resulting hash.

The exact main registration envelope is the ten executable contract paths plus the scope record, actual contract record and formal review document (13 paths). It contains no business source and need not contain the archive. The feature branch later integrates the exact passive preparation commit and actual governance main, stages the exact approved sources, then rechecks the real Guard, source identities and all required regressions. Current original-main authority blocks the new cancel content and the new sales path; the inactive proposal cannot unlock them.

The one allowed documentary governance-advance field is empty in this proposal. It does not permit arbitrary governance drift, replacement policy, another task, directories or wildcards. Main merge of business code, deployment, migration, Production writes, publishing projections, Desktop releases, FIELD and final product acceptance remain separate and unauthorized.
