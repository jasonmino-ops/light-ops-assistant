# Claude Review Request

## Review Target
ES-REMOTE-SETUP-V2-01 Windows remote setup v2.0 candidate. Use a fresh context, read-only reviewer_mode. Do not modify files, execute installers, run host mutations, access remote Windows, commit, push or deploy. You have Read/Grep/Glob only.

## Branch / HEAD
codex/es-remote-setup-v2-01, uncommitted exact source atop main c73d7c8922a65b5fadbb0ccf720deddeb42ed706. Product file hashes: PRODUCT-SHA256.txt in this directory. Review real full source, not only summaries.

## Scope / Non-Scope
Founder explicitly authorizes develop standardized v2, reuse original package, preinstalled OpenSSH and AnyDesk (never install/upgrade either), Tailscale install/login/manual authorization, SSH key/ACL/autostart, independently persistent firewall/device host-service isolation, publickey-only/no forwarding, Install/Repair/Diagnose, resumable failure recovery, backups/rollback and structured reports. Candidate ZIP + Chinese docs + automated test/security/field packages. Founder asks Claude review after local tests, then unified FIELD. No per-step permission needed.
No E-Shop business/database/production/deploy/CI/global Tailscale ACL/automatic Tailscale firewall rule mutation/new resident services. No hazardous testing on current healthy Windows endpoint. Existing valid key lines/host identities/default or dedicated path must be preserved; unsupported custom configs safely stop. Existing sessions safely stop installation rather than disconnect.

## Authorities / Boundaries
Read AGENTS.md, docs/workflows/E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V2.md (and referenced V1), docs/governance/ES-ENG-001 Engineering Workflow Baseline V1.0 FINAL.md from the task repo. No frozen/protected assets changed. Scope file paths are new tools/windows/remote-ops/*, tests/remote-ops/*, docs/remote-ops/* only. Main and Production STRICT lineage PASS. No actual FIELD/Acceptance/Closed claims.

## Architecture / Risk Questions
Assess actual PS5.1 behavior, config/Match/key-path preservation, ACL/path/supply-chain trust, independent firewall enforcement and setup-lock sequencing, initial login failure/resume, actual SYSTEM registration/readback, timer/activation/confirmation races, integrity/machine binding, rollback restoration and failure retry, Diagnosis write boundary, authentication/forwarding/protocol verification and source/ZIP provenance. Identify concrete correctness/security blockers and exact paths/lines; avoid gates without an applicable citation. Is the candidate internally ready for isolated FIELD? Which issues are implementation bugs versus explicitly pending FIELD?

## Evidence Pack
Read design/README/FIELD, all product source and all tests, raw test outputs and PS51-READONLY.json. Local unique 568 assertions. Native Windows PS5.1 pure+mock 516 PASS, no host writes. Actual installation, SYSTEM recovery, reboot and independent-device traffic NOT_TESTED. Root npm build BLOCKED (next absent), app code unchanged. Candidate build deterministic, archive integrity verified. No commit/push/merge/release.

## Required Output
1. PASS / FAIL (candidate ready for isolated FIELD, not formal release)
2. Blocking Issues (priority, exact file/line, reproducible cause and minimum fix)
3. Non-Blocking Issues
4. Boundary Violations
5. Missing Evidence
6. Architecture Risks
7. Acceptance Recommendation
8. Reviewer Declaration: received/read materials, no implementation conversation context, no file changes, checks not executed = UNKNOWN.

## Round 2 exact candidate
Review candidate.2; do not inherit round1 PASS. CLAUDE-ROUND1.md is prior review, SHA binding separate. Changes address all self-review notes and prior review nits: extra ports/listeners reject; actual TS diagnostic laddr; snapshot checksum/task/identity binding; parent permissions; atomic commit markers; unchanged cancel instead of destructive recovery; orphan transaction visibility; standard Match admin fallback; repeated pre-activation session check plus residual race explicitly pending isolated FIELD. CHECKSUMS.md, SCOPE-FINAL.txt and actual artifacts are supplied. Verify PRODUCT-SHA256.txt and artifacts/SHA256SUMS.txt using shasum read-only if available. Read latest real code and tests, with particular attention to newly introduced defects. ZIP extraction is included as artifact-extracted; exact entry bytes/manifest checked by build script evidence. No Write/Edit, shell mutations, remote tests, commit or deploy. Only shasum/unzip listing Bash commands permitted. Native TEMP file/ACL restore test passed with actual NTFS and mocked services, no live SSH/firewall/service config changed. Root Next build still environment BLOCKED, CI untriggered, FIELD entirely pending.
