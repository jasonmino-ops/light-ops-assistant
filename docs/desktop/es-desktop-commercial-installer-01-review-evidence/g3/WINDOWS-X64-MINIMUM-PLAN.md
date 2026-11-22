# G3 native Windows x64 minimal validation — NOT RUN / NOT AUTHORIZED

Prerequisite: Founder confirms an identified non-business **native x64** test host, OS/build, console cashier SID A, separate administrator SID B, snapshot/restore authority, isolated network and no live merchant credentials/printers/jobs. Diamond and V727 are excluded. Existing stopped Windows11 VM is ARM64/bridged; not a substitute. Hardware identity/isolation must be read back before any install approval. This list is a plan, not evidence or install permission.

Bind every run to Product e6da0c2870b65f07312d3286db4c172d74eef1f0, exact eventually authorized signed installer SHA, release manifest/dependency hashes, signing certificate/publisher and a retained signed predecessor. No TEST ONLY installer used for commercial delivery. OS UAC/ACL/process integrity outcomes are not inferred from NSIS fixtures.

| Case | Minimal observable result |
| --- | --- |
| A clean current-user, unelevated | single Desktop/Add-on/one HKCU Run; A's AppData only; no HKLM identity copy |
| A current-user overwrite / same candidate repeat | original configuration retained; one dependency/Run ownership; exact retry binding |
| A -> B over-the-shoulder UAC | fail before per-user effects; no B identity/config, no predecessor removal |
| A already elevated (current-user or machine), plus all-users fresh | explicit safety BLOCKED before child ExecWait or writes; do not count as all-users success |
| Existing HKLM unknown/partial SID/path or another console account | error42 before Add-on/Run/file change; no automatic adoption. No artificial marker injection counted as real owner provisioning |
| Assisted uninstall: Cancel and window close | no Add-on stop/removal, Run/registry/file changes; resident remains healthy |
| Confirmed current-user uninstall and explicit /S | removal section precedes Desktop file removal; no orphan Run/marker; AppData retained; repeat fails safely |
| --updated predecessor handoff | dependency/config retained; no user data deletion; cancellation/failure before handoff leaves predecessor |
| Child uninstall missing/nonzero/process timeout, install/shortcuts failure | fail closed; no force kill or duplicate effect; preserve predecessor/Run where still present; partial state logged without fictitious rollback |
| Exact retry / other SHA/path/version/mode | only matching bound attempt admitted; changed tuple refused; no cross-user recovery |
| Actual rollback | retained authorized predecessor + config backup restore procedure; unsupported older owner-unaware installer refused from automated rollback plan; demonstrate version/identity/config result. No claim of atomic OS/disk/power rollback |
| P1/P3 runtime smoke | actual cold start/ENOENT cancel/single flight and identity/DPAPI/permissions remain separate required evidence; no merchant jobs, no physical print under G3 |

Capture before/after SID, hive keys, files/ACL and reparse-point status for TEMP/PLUGINSDIR/LOCALAPPDATA, process token integrity/child lineage, exit code, installer log and snapshot. Redact secrets. Stop on unexpected effect; no replay of ambiguous print/business jobs.

Full all-users successful provisioning/upgrade/uninstall cannot be tested as PASS with this source: owner writer/cleanup and a safe synchronous unelevated child route are not implemented. A future authorized source successor and independent review are prerequisites for those success cases.
