# G4-PACK independent metadata review

Verdict: **Metadata-source PASS; build admission FAIL / BLOCKED.**

Reviewer: fresh-context Codex subagent `/root/g4_pack_metadata_review`, not Claude. Received the bounded brief, not implementer conversation or prior verdicts. Read-only; no changes, commits, builds/tests, devices or external mutations.

Base: `24371d58f5774ecd49334b1d263ad4f1947f9b3a`. Scope: four working metadata files only. Reviewer inspected actual diff/source, package/lock/build/verifier/config/packaging tests, AGENTS, Workflow V2/V1, ES-GOV-001, ES-ENG-001, task state, actual Foundation policy/test/workflow, raw baseline/lineage/typecheck/policy logs and archived Add-on manifests.

No blocking source defect, non-blocking defect or boundary violation in this diff. Each file differs from base only by replacing `0.2.0-pilot.2` with `0.3.0-rc.1`. All five version positions agree. No dependency, script command, Add-on tuple, manifest schema, signature check, Runtime, permission model or guard change. Source/hash/TEST-only/manifest/clean-source/lineage checks preserved. No architecture change introduced. Read-only JSON/hash comparison and diff-check passed. Reviewer did not run Scope Guard or tests.

Separate blocker independently read from raw actual command log: `unsupported prerelease channel for Desktop version 0.3.0-rc.1`. `release-foundation.mjs:168–173` admits only stable/pilot; `:387–388` also fixes Phase1 `0.2.0-pilot.2`. Normal Windows workflow invokes this policy. Metadata consistency cannot supersede this failure; accepting metadata is not build admission.

Missing evidence: no Desktop build/package/Windows acceptance exists. Reviewer observed the typecheck log's error-free invocation but no embedded exit code, so did not independently certify it; executor separately observed actual tool exit 0. Provider and Add-on existing results do not supply missing Desktop acceptance. No Claude PASS, Commercial READY, FIELD VERIFIED or CLOSED claimed.

Acceptance recommendation: accept exact metadata diff only; preserve policy BLOCKED pending applicable authorized resolution. Do not skip or silently weaken the guard.

Reviewed SHA-256:

```text
080877897f7d9df9acfc616c71fb9bcda55634fef0f7525b368f9757cef01d01  desktop/package.json
7e38d87493e1228c879fab232ad933d07598c89a47144c911ec48cd99b08c8a5  desktop/package-lock.json
7099b93ef6f82b7543f89b9827a27cb562468a4ece89802f1a27a1d4f6ea6101  desktop/scripts/single-installer-contract.mjs
03566e26ccde11f792fd8e3b4803a97a30184256cef6427079ae972186f51572  desktop/scripts/verify-single-installer.mjs
1cc3c54a43af5d0a2ea9e487ac4459197f23a240c6983c2d3f4d110daf670d19  FOUNDATION-POLICY.log
```
