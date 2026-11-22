# Conditional Main Admission — result

Client date: 2026-11-23. Task: ES-DESKTOP-COMMERCIAL-INSTALLER-01. L3 governance admission and INTERNAL TEST ONLY build; no Docs-only Exception used.

## Admission and verification

- Exact independent governance review: PASS, fresh-context Codex reviewer `/root/independent_auth_review`, not Claude. No candidate edits or implementation participation. Earlier Claude timeout remains UNKNOWN. See INDEPENDENT-REVIEW.md for scope, evidence and limitations.
- Product `9895dc64c7c2db2ef837bc35b7cbe7777c68e20f` descends through supplied P1–P3/G2/G3 anchors from `ce7df582dbbd3b8ac9d776b95c06011f8153dcec`. All 43 Add-on input bytes match Product and actual build source. Mapping SHA `0df2579eb50b594240dbad56838d6f8b6a8df58435992c5409e66f5bc022587b`.
- Sole main change: exact authorization commit `5938499bfa582828ebfa3e7fb302940d6c3df462`, one JSON, 140 additions, zero deletions. Original root grant and 27 additional grants unchanged. No source, guard or input-range expansion.
- Uploaded only that commit to audit ref `codex/es-desktop-rc1-test-build-auth-main-admission`, then fast-forwarded main to the exact same commit. GitHub connector ref update was denied by integration permissions and made no mutation; existing Git transport succeeded without force. Product branch and governance evidence HEAD were not pushed or merged.
- Fresh GitHub readback and fetch confirmed actual trusted main `5938499b…`; registry SHA `65633f6e69d7865c6e9e50b9e9a2859c1f058930e084a5320b10044e09f2ffbe`. Synchronized only this trusted JSON into isolated Product branch, local commit `fadad0343ea5930c8dbce98da0a0f93c86909710`.
- Existing Scope Guard accepts all 43 inputs using the newly trusted exact grant. Guard tests rerun: 70 PASS, zero FAIL/SKIP. Local authorization validation also passed 12 negative cases. No non-doc source/test/config difference from Product 9895dc64 at build time; P1–P3 unchanged.
- Actual lineage: CONTENT_SUBSET PASS, STRICT ancestry NO; proof is provenance, not deployment authorization. Production read before and after admission remains `b36c47e137693e067a7d26d40706df8f89610f29`, deployment `dpl_Enq3R1v2BezAHNh7G1mW6KYdj53g`, READY on release. Project productionBranch is release, main deployment disabled. Main classic protection returned 404 Branch not protected; effective rules returned []; required checks were not bypassed or relabelled PASS.

## Canonical Add-on build — PASS

Original command: `node e-shop-tray/scripts/build-network-addon.mjs --candidate`. Removed only inherited launcher GIT_PAGER; no source/compiler/signing overrides. Actual exit 0, 32.71 seconds. Trusted authorization and exact inputs accepted. Builder verified ASAR payload and embedded application/executable hashes, unsigned x64 PE, NSIS/uninstaller structure and CRC. Runtime version is recipe-pinned Electron 44.3.0; manifest retains `electronRuntimeVersionVerified:false`, so no runtime execution/version acceptance is implied.

Verified component archive:

`/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.1/partial-add-on/E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe`

SHA-256: `0ffe545b77813c2f13f9ccd497baa460d3fed445d2e7ecd48e80853635c0046b`.

Actual implementation/build commit: `fadad0343ea5930c8dbce98da0a0f93c86909710`. The existing recipe preserves legacy `sourceCommit:e4563bbf0dd0e61606dcd6bcb37cc83862abdb30` and separately records real head/implementation, source snapshot and trusted grant in candidate-build-manifest.json. No claim that e4563bbf contains current implementation. Source snapshot SHA `ac2dcbe8f30b595bb4343608cb674db668def2fddc6d49c3e898a11e4ec38188`.

Final manifest, embedded manifest, installer/uninstaller, original builder log and subset archive hashes retained in partial-add-on. Original full artifact inventory remains in source stage; the archived subset is explicitly labelled and is not represented as a full stage copy.

## Full Desktop RC1 — NOT GENERATED

Stopped at read-only outer packaging preflight under Founder's instruction to stop on a new blocker. **The Desktop builder was not invoked and no canonical Desktop builder rejection is claimed.**

Configured Provider resource directory does not exist:

`/Users/jason/.codex/worktrees/99a3/eshop-windows-provider/artifacts/eshop-windows-provider`

Another clean Provider checkout at `/Users/jason/eshop-windows-provider` has artifacts, HEAD `c5cc86b35fa185aac795d0e141de549858b81f8b`; those artifact bytes/provenance are not yet bound to this candidate and were not copied, modified or consumed. Presence is not trusted build evidence.

Desktop package, single-installer contract and verifier still bind `0.2.0-pilot.2`; requested unique Desktop `0.3.0-rc.1` has not been prepared. No RC1 version override, renaming of an old Desktop installer or guard edit was made. Full Desktop filename/path/SHA: N/A. Desktop/Provider/Add-on combined completeness and Windows install acceptance: NOT VERIFIED. The Add-on component above is not a Desktop RC1 installer and must not be used as one.

## Next minimum scope and stop

Next Founder decision: continue only the outer RC1 packaging closure—bind a verified Provider artifact into the isolated recipe and align the exact Desktop RC1 version metadata, preserving signature/manifest/validation logic; then retry the existing single-installer route. No P1/P3 redevelopment or architecture change is needed. Whether subsequent checks pass remains unknown.

The exact grant remains ACTIVE on trusted main. This one successful Add-on build is recorded; no second build invocation is made. Its single-artifact limit is operational, not an automatic counter. A CLOSED successor through trusted governance must be prepared/reviewed and separately admitted; this run does not mutate or close the just-approved record beyond its exact authorized commit.

Formal signing route and exact release manifest remain unconfigured; releaseReady/published remain false. No Windows install, print, device connection, Production change, DB/migration, deployment, formal Release, FIELD VERIFIED, Commercial READY or CLOSED. Diamond and V727 untouched. Obsidian not synchronized. Stop and wait for Founder.
