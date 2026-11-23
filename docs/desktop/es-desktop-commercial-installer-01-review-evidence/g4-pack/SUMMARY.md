# G4-PACK — stopped at actual Foundation guard

Task type: L3 internal installer engineering. Founder authorized original Provider rebuild and RC1 packaging, not guard weakening, remote mutation or real-device work. Client task date 2026-11-23.

## Actual blocker

With the four authorized version metadata files consistently set to `0.3.0-rc.1`, actual command `npm run release:foundation:policy` exited **1**:

```text
unsupported prerelease channel for Desktop version 0.3.0-rc.1
```

The unchanged `desktop/scripts/release-foundation.mjs` admits only stable/pilot channels and separately requires exact Phase1 `0.2.0-pilot.2`. The normal Windows workflow calls this policy. This is an existing policy restriction exposed by the requested RC1 version, not a missing Provider artifact or a failed Add-on authorization. Changing only the channel parser would leave the second exact-version restriction and would not constitute an approved release-policy successor.

Minimal unblock: a formally approved and independently reviewed, exact-candidate INTERNAL TEST ONLY RC policy successor that preserves the original Phase1 policy, signature/trusted-manifest/frozen-boundary checks and formal release gates. No parser-only relaxation, version disguise, manual packaging bypass or signature/manifest flag change was made.

## Authorized preparation completed

- Initial Product workspace clean at `24371d58f5774ecd49334b1d263ad4f1947f9b3a`; same Founder-designated isolated branch/worktree. Fresh fetched main `5938499bfa582828ebfa3e7fb302940d6c3df462`, trusted authorization byte-equal, 43 Add-on inputs match Product `9895dc64c7c2db2ef837bc35b7cbe7777c68e20f`. Existing Add-on implementation `fadad0343ea5930c8dbce98da0a0f93c86909710` and installer SHA reverified; no new Add-on build invoked.
- No fetched 0.3.0 tags or release collision. Actual Release collection contains Desktop pilot.1/pilot.2 only. Prior rc.1 archive holds only partial Add-on; no historical artifact overwritten.
- Provider GitHub connector lacked access; real SSH clone from `git@github.com:jasonmino-ops/eshop-windows-provider.git` succeeded at the canonical sibling location. Existing approved pin `7785be145d5259991038d17839d322e2694e338c`, source tree `8996d7e44e74a4264d0655c7860103ce4b2c238f`, is ancestor of fresh remote main `b9dbdbf761288c72262fcc93cad81f591a876a78`. No Provider source changes or unknown old binary reuse. Original separate Provider checkout remains unchanged.
- Original locked `npm ci`, typecheck, tests and `npm run package` succeeded. Provider tests **21 PASS / 5 Windows-specific SKIP**; no printer execution. All 33 tracked source files match exact pin; 79 output files and configured embedded subset mapped in PROVIDER-BUILD-MANIFEST.json. Build/test exit results were observed from the original tool output; raw Provider console was not written to a log and is not invented. npm ci reported inherited 4 moderate/3 high/2 critical dependency findings; no dependency updates performed.
- Only four Product files changed: desktop package and lock, exact single-installer version constant and verifier version expectation; five literal replacements. Dependency contents and all validation logic unchanged. Independent fresh-context Codex metadata review PASS; separately build admission BLOCKED. No Claude result relabelled.
- Desktop typecheck observed exit 0. Focused installer/P1/P3 tests **153/153 PASS**. All 168 runtime/NSIS/config/test paths byte-identical to original Product; frozen V3/UNKNOWN/Owner/Lease/Fence and P1–P3 behavior not changed. Guard/config/authorization bytes equal trusted main.
- Fresh Production read `b36c47e137693e067a7d26d40706df8f89610f29`, READY, release. Actual lineage CONTENT_SUBSET PASS, STRICT ancestry NO. This is development provenance, not deployment approval. Docs-only Exception not used.

## Stop

Desktop builder not invoked after actual guard rejection. No complete RC1 installer, outer Build Manifest or Installer SHA exists. Full Desktop regression/build/Windows lifecycle acceptance not claimed. Prepared Provider manifest is a component-build receipt, not a complete Desktop Build Manifest.

No Diamond/Production/V727 modification or connection, real printing, installation, push, merge, deployment, migration, formal Release, FIELD VERIFIED, Commercial READY or CLOSED. Obsidian not synchronized. Product changes and evidence retained locally; wait for Founder. No fresh main admission or exact grant closure attempted.
