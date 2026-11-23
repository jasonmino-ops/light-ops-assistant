# Independent governance review — exact RC1 Foundation successor

Reviewer: fresh-context Codex subagent `/root/rc1_foundation_governance_review`, not Claude. Source candidate `26dbd2c27264d961f91308dd31c2ec8bead15bda`.

## First verdict: FAIL — retained historical finding

The initial policy reused only `assertSafeBuildEnvironment`, which rejects Git/loader overrides but not signing/builder variables. The original packaging child inherited the full environment. With an otherwise activated exact candidate, signing credentials could trigger signing activity before the existing verifier rejected signed output. This was a **pre-build side-effect boundary defect**, not signed-output acceptance or a publish bypass. Minimum correction: reject those variables before any child/staging and provide explicitly unsigned child environments.

## Corrected verdict: PASS — source/governance candidate only

Reviewer independently inspected the corrected actual diff and reused `candidateEnvironment()` implementation. The RC1 wrapper validates the parent environment before any build child/staging, the policy independently checks the raw environment, and compile/packaging receive the sanitized TEST ONLY environment. Non-RC defaults and final unsigned output verification remain unchanged. Added signing/loader/builder negatives pass. No remaining implementation blocker or boundary violation identified.

Other verified boundaries: exact rc.1 dispatch; trusted-main byte-equal records; ACTIVE Founder receipt plus payload/frozen hashes; branch, candidate ancestry and clean-source requirements; exact four source paths with no unknown source changes; all twelve frozen snapshots; original Add-on Scope Guard/ACTIVE grant; fixed Add-on and Provider inputs. Legacy frozen evaluator body is preserved. Phase1 channel/version rules and formal write/verify are retained; no general RC admission.

Reviewed SHA-256:

```text
fdf44c8ac95de379d85aa6862dfc52e726c4e194230fe3f97377c596fdd93e6b  desktop/scripts/build-single-installer.mjs
f320c2201724822003cb800b4f84f4ca117c0fb9f961c0f1fabaf6313e516872  desktop/scripts/rc1-foundation-policy.mjs
fccf95d79a2bd69e6c71900528135d0e85051fef3f0731326b9b816ec0a4d36d  desktop/scripts/release-foundation.mjs
b91f32495cfc093ff4547e581dca6437c6ca8da283fdf3ae7e4037f9f723d10a  desktop/tests/rc1-foundation-policy.test.ts
```

## Final evidence qualification

Reviewer read raw dedicated 59/59 PASS, then the final complete regression JSONs after the executor repaired the locked Electron development dependency and committed evidence to satisfy clean-worktree checks. Baseline: 583 PASS / 9 FAIL / 1 SKIP, total593. Candidate: 642 PASS / 9 FAIL / 1 SKIP, total652. Zero collection errors. All593 existing assertion occurrences retain their statuses; 59 added assertions PASS. Both complete suites remain FAIL. First two Foundation diagnostics differ intentionally (unsupported RC vs missing exact pinned input arguments); failure fingerprints are not identical and no failure waiver follows.

Final raw JSON SHA-256 independently checked by reviewer:

```text
b34db7eca68c9c62e5c7e32889dacb2a863c0bb57ca54dadd1c780be018efad5  FULL-BASELINE.json
b563e3f6f6dca79e79356808586858a2d4c663486e3745f1568383adea1c95b4  FULL-CANDIDATE.json
```

Initial four Electron-load collection errors and the later two dirty-evidence failures are separately retained; they are not hidden or counted as executed PASS. Local fixtures require pinned Git objects, previously verified Add-on/Provider artifacts and development dependencies. No CI or Windows result is inferred.

Nonblocking provenance convention: the existing single-installer contract retains historical `productCandidateCommit=60209a…` and Add-on compatibility source `e4563bbf…`; current Foundation reference is Product `9895dc…`, actual Add-on implementation `fadad034…`, and this rule implementation is26dbd2c2. These roles must remain distinct in eventual build evidence; no established contract was silently rewritten.

Recommendation: retain source/governance PASS, preserve raw regression FAIL and pending receipt, obtain the applicable exact formal signature and separately authorized trusted-main registration. This is not formal Freeze acceptance, signing approval, live activation, installer approval, FIELD or closure. A specifically required Claude review is not relabelled or supplied by this Codex review.

## Reviewer declaration

The reviewer received the bounded task brief without implementer conversation/history. Inspected actual source/diff, new records/tests, original Foundation and installer paths, Add-on environment/guard/verifier implementation, AGENTS, Workflow V2/V1, ES-ENG/ES-GOV, task state and raw evidence. Read-only JSON parsing, hashing and Git state inspections only; no edits, ref mutations, commits, test/build/package execution, service/device access, deployment or migration. Follow-up correction and evidence notices were supplied as review briefs. Source hashes remained identical through final evidence review.
