# G3 initial validation

Focused installer regression: 84/84 PASS (OS/plugin effects mocked; not native Windows). Includes unchanged current-user dependency-first/retry/UNKNOWN guards, machine-owner mismatch/unknown/partial cases, explicit elevated-path rejection and confirmed uninstall failure/cancel/repeat boundaries. The former all-users success scenario is replaced by explicit BLOCKED assertions, not hidden or reported compatible.

`npm run typecheck` PASS; `npm run compile` PASS (Desktop JS/assets only). Actual installed NSIS compiler compiled both dummy install/uninstall fixtures with the new customHeader section PASS. Fixtures contain non-executable dummy dependency bytes and are never run/distributed; one unused mock installMode warning. No formal/commercial installer generated.

P1/P3 eight exact paths and nine original guard/config paths verified unchanged fromG2 product (see PRESERVATION.json). P1–P3 *runtime source* unchanged; G3 deliberately restricts unsafe elevated installer maintenance, so universal P2/all-users behavioral compatibility is NOT claimed.

Current all-users owner disposition is fail-closed: existing unknown-owner installation is refused, an existing HKLM OwnerSid/DesktopPath must match. No legacy SID adoption, owner writer, migration or cleanup route is fabricated. All elevated combined install/uninstall is BLOCKED before dependency effects; full all-users owner provisioning/cleanup remains unimplemented. A safe synchronous unelevated child execution route and native Windows verification are required for a usable all-users successor.
