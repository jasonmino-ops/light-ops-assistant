# Proposed private DefaultDacl test — NOT AUTHORIZED / NOT EXECUTED

The approved h249 private object-DACL test actually failed: child fresh-open ADJUST_DEFAULT and ALL_ACCESS remain denied5. Non-elevated SID/session/Medium/admin-deny-only/removed-privilege/HKLM-write-denial checks passed; task removed. Do not call this a successful harness or installer test.

New exact proposal:

- harness: v727-rc2-harness-private-default.cs.txt
- SHA-256: 647f3c3ee4d1a0514b7c230380dad6f81e5cc0d4cc05a73b9cb2b7640c8a1b0d
- embedded class: v727-rc2-private-token-defaults.cs.txt
- class SHA-256: 29198a6ae166f38843f9ce13e59ef71f0e22dac7fd4b86dc19bebb9285f4f746

Sole write: SetTokenInformation(TokenDefaultDacl=6) on a newly created, proven distinct private restricted token, before child creation. Adds current SID500 GENERIC_ALL non-inheriting ACE while preserving all original default ACE bytes and order. Does not write any existing object's DACL, high token, owner/MIC, account/UAC/system/profile ACL, groups/privileges or Chromium sandbox targets/configuration.

This default applies to future objects that use default security descriptors, **not only tokens**. This is a different permission scope from the previously approved unchanged-defaultDACL h249 candidate. No inheritance of that narrow approval is claimed. New SOURCE review PASS/noP0/P1, but EXECUTION NOT AUTHORIZED, native compilation/compatibility/complete Chromium isolation UNKNOWN.

Requested test, after explicit new approval: unique scratch/hash-pinned one-use/no-trigger temporary task; run token-only first, verify actual child fresh access plus all prior restriction/HKLM-denial assertions; no installer/helper/printing at this gate. Preserve before/after and cleanup evidence. Failure remains FAIL; no fallback that enables privileges, changes system security or disables sandbox. New low-risk wrapper/source-review binding is routine preparation within exactly approved scope, not extra authority.

Basis for specific decision: prior Founder approval explicitly retained defaultDACL; AGENTS§3 and WorkflowV1§6.1/6.2 do not allow assuming a different permission write. Other already-authorized engineering continues.
