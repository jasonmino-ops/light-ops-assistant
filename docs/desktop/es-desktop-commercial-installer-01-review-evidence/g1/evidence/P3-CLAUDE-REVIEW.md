# Independent Review — ES-DESKTOP-COMMERCIAL-INSTALLER-01, BATCH P3

## Reviewer Declaration
Fresh-context, read-only, independent Claude review. I did not implement, modify, advise on, or execute any part of this candidate. No tools, no edits, no commands, no prior chat history. I reviewed **only** the immutable source, diff, and test sources supplied in this message. All pass/fail counts, typecheck/compile results, and frozen-group results are **implementer-reported evidence I did not reproduce or verify**. No Windows, DPAPI, packaging, installer, signing, or physical FIELD execution was performed or observed by me. This review cannot and does not grant FIELD, acceptance, freeze, release, or commercial approval (ES-ENG-001; WorkflowV1 §5).

## Scope
Bounded subset only: `desktop/src/main/managedPrintChildHandoff.ts` (writer), `e-shop-tray/src/managedPrintChildIdentity.ts` (consumer), the supplied diff, two test sources, and the unchanged `network-addon/main.ts` excerpts. Out of scope: NSIS/installer, Windows runtime behavior, server `/api/desktop/print-child`, V3 Ledger/Outbox, Owner/Lease/Fence, USB probe, cashier/customer/Activation, test execution.

## Verdict — SOURCE REVIEW ONLY: **PASS (bounded subset)**
No blocking code defect identified in the reviewed files. Runtime behavior remains **UNKNOWN** pending native Windows execution. This is not a whole-candidate PASS.

## Blocking findings
**None identified in this subset.** Specifically verified fail-closed:
- Corrupt/oversized/non-regular identity file does **not** regenerate a fresh identity (`readLocalIdentity` ≈L88-106 throws; `localIdentity` ≈L109 propagates).
- Prior handoff is unlinked *before* session validation and fetch (≈L136), so a rejected/expired refresh cannot leave a stale capability.
- Handoff lifetime is clamped to `min(session, credentialExpiresAt, now+60s)` (≈L166) and re-checked by the consumer with both lower and upper bounds (consumer ≈L50-51).
- Consumer claims by `rename` to a random-UUID name *before* reading (≈L71-82), then `unlink`s in `finally` — single-consumer semantics hold even on parse failure.
- No session token / `browserDeviceId` is persisted; handoff key set is closed-world on both write (explicit 8 fields) and read (sorted-key equality).
- Server error strings are no longer propagated into thrown errors (removes reflected-message channel present at baseline).
- `openCashier` hard-rejects `managedPrintChild` (caller excerpt L450), preserving the print-only capability boundary.

## Non-blocking findings
1. **Low — temp filename not random.** Writer ≈L73: `.tmp-${pid}-${Date.now()}` with `wx`. Intra-process collisions are prevented by the `pending` serializer; cross-process same-ms/same-pid collision is implausible. Correctly, `open` sits *outside* the try, so an `EEXIST` loser cannot unlink the winner's temp. Residual: a same-user actor can pre-create the name to cause a denial of provisioning. Prefer a random suffix.
2. **Low — `mode: 0o700` applies only to newly created directories** (≈L68). A pre-existing `E-Shop-Network-Print-Addon` directory retains its ACLs; POSIX mode is largely inert on Windows regardless. Protection rests on user-scoped DPAPI, which I could not verify.
3. **Low — error-code mislabeling.** Writer: `PRINT_CHILD_IDENTITY_INVALID` thrown inside the lstat try is re-mapped to `PRINT_CHILD_IDENTITY_UNAVAILABLE` (≈L97-99). Consumer: any non-ENOENT `rename` failure (EACCES/EPERM/EBUSY — plausible under Windows AV/file locking) is reported as `PRINT_CHILD_HANDOFF_REPLAYED` (≈L74). Both fail closed; diagnosability suffers in exactly the field conditions that matter.
4. **Low — `browserDeviceId`/`token` are truthiness-checked only** (≈L137) while `storeCode` is regex-bounded. Spec-compliant `fetch` rejects invalid header values, so I found **no proven injection**; this is hardening, and depends on `fetchImpl` always being Node/undici.
5. **Low — `options.baseUrl` has no scheme/host validation**; an `http://` override would transmit `deviceSecret` in clear. Default is HTTPS and the option appears test-only in supplied material.
6. **Low — unbounded response body.** `response.json()` (≈L159) has no size/content-type guard; a compromised or hostile endpoint could force large allocation.
7. **Low — TOCTOU between `lstat` and `readFile`/`open`** (writer ≈L92-94, ≈L69-74; consumer ≈L79-81). Exploitation requires same-user code execution, which already defeats the model. `open`+`fstat` would close it.
8. **Low — orphan files.** A crash between `rename` and `unlink` leaves `*.consumed-<uuid>`; a kill mid-write leaves `*.tmp-*`. Neither is readable by path-based logic, so **no replay path**, but the long-lived `deviceSecret` persists in additional at-rest copies. No sweeper exists. Equivalent protection to `managed-print-child.bin` in the same directory, so exposure is not increased.
9. **Medium (field risk, not a code defect) — the 60 s handoff window is wall-clock from Desktop write to add-on consumption.** It must cover process spawn, Electron/Chromium cold start, and AV scanning on low-end Windows hardware. The caller excerpt states binding failures are **not** retried automatically. If cold start exceeds the window, the managed child fails `PRINT_CHILD_HANDOFF_UNAVAILABLE` and requires explicit user action. **This cannot be settled by source review; it requires measured native Windows cold-start timing on target-class hardware.**
10. **Low — cross-process serialization is unproven.** `pending` (≈L13) is per-process only; concurrent Desktop instances could interleave `unlink`→write on the destination. Worst case is last-writer-wins among freshly server-verified handoffs — no privilege gain. Single-instance locking was not supplied for review.
11. **Low — silent `require` swallow** (caller L31-35): a genuine module load error is indistinguishable from the harness-compat path, producing a permanently non-functional settings-only mode with one generic error.
12. **Low — schema is duplicated, not shared**, across `desktop/` and `e-shop-tray/`. Current definitions agree; future drift is unguarded by any cross-package test.

## Frozen / security violations
**None observed in this diff.** The change is confined to the dedicated child directory and its two modules; no V3 Ledger/Outbox, Owner/Lease/Fence, UNKNOWN-replay, USB probe, cashier/customer, or Activation surface is touched. No Desktop CredentialStore path is read or exported. No secrets are logged. No installer, signing, or release artifact is produced by this code. Assessment limited to supplied material.

## Missing evidence
- No independently executed tests; all counts are implementer-reported. CORE reported blocked.
- No end-to-end Desktop→tray integration test; both test suites stub `safeStorage` with an identity transform, so **real DPAPI encrypt/decrypt, base64 round-trip of a real DPAPI blob, and cross-user decryption refusal are unproven**.
- No Windows execution: file locking, AV interference, `rename` atomicity over the destination, ACL inheritance on `E-Shop-Network-Print-Addon`, cold-start latency vs. the 60 s bound.
- No tests for symlinked directory/file rejection, invalid header characters, `http://` baseUrl, or orphan-file accumulation.
- Server contract for `/api/desktop/print-child` (parent/store authority, revocation) not supplied; client-side checks assume it is authoritative.

## Recommendation
Accept this bounded subset as **source-clean** for continued P1-P3 audit. Do **not** treat it as acceptance, freeze, FIELD, or commercial approval. Before any such step, require: (a) independent re-execution of the cited suites, (b) native Windows DPAPI and cold-start timing evidence against finding 9, (c) resolution of CORE's blocked execution, and (d) a separate review of the NSIS successor DRAFT under a fresh Founder signature. Findings 1, 3, 4, and 5 are cheap hardening worth scheduling, but none justify blocking this subset.

*(~980 words)*
