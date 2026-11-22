# Independent Review — ES-DESKTOP-COMMERCIAL-INSTALLER-01 (Batch P1)

## Reviewer Declaration
Fresh-context, read-only independent Claude review. I did not implement, modify, advise on, or previously see this candidate. No tools, no filesystem access, no execution, no edits, no chat history. My conclusions derive **solely** from the immutable text supplied in this prompt (two complete sources, exact diff, test names + SHA256). All cited test/typecheck/suite counts are **implementer-reported evidence that I did not independently execute or verify**. Per ES-ENG-001 and WorkflowV1§5, this review is advisory input to acceptance only; it grants no FIELD, no acceptance, no freeze, no release, no merchant/production action.

## Scope
Bounded subset only:
- `desktop/src/main/provider/providerSupervisor.ts` (complete source + diff)
- `desktop/src/main/provider/namedPipeClient.ts` (complete source + diff)
- Focus: cancellation, single-flight start/stop, late/retired-socket events, bounded ENOENT startup retry, health-state transitions.

Explicitly **out of scope / not reviewed**: NSIS/installer, signing, `providerProcess.ts`, `providerPipeName.ts`, framing/compatibility modules, HRT contract, runtimeHealth, add-on/CORE suites, V2/V3 frozen domains (inspected only for absence of modification), and `desktop/tests/provider-startup-retry.test.ts` whose body was **not supplied** (names + hash only).

## Verdict — SOURCE REVIEW ONLY
**PASS (bounded subset, static source review only).** No code-level blocker found in the two reviewed files. This is **not** a candidate-level PASS and carries material residual runtime uncertainty (see Missing Evidence). Windows named-pipe behaviour remains **UNKNOWN**.

## Blocking findings
**None proven** in the reviewed subset.

Traced invariants that hold on static reading:
- Single-flight: `start()` (~l.41) reserves `startPromise` *before* any await/spawn; `stop()` (~l.100) memoizes `stopPromise` and sets `stopping` first; post-`stop()` `start()` is permanently refused. No restart path exists after `stopping`.
- Cancellation: every exit route (`stop`, child `error`, child `exit`) sets its guard flag *before* `startupAbort.abort()`, so `connectAtStartup`'s catch (~l.206) correctly returns silently instead of writing a spurious `CONNECT_FAILED`.
- Late events: `current()` in both files (`this.client === client`; `!disposed && this.socket === socket`) retires superseded clients/sockets; `fail()` nulls `this.socket` before `destroy()`, so the subsequent `close` is swallowed — no double-settle, no post-success health overwrite.
- Deadline: `deadlineAt` is checked at loop top, inside `connect()` entry, and again in the `connect` event (`expired()`, namedPipeClient ~l.69) — the stall case is covered; `clearTimeout(deadline)` in `finally` prevents a lingering timer.
- Bounded retry: delay 50→500ms capped, clamped to `remaining`; initial delay counted inside the budget; no attempt is dispatched at/after the deadline; `return` after first success prevents reconnect.
- `write()` is now gated on `connected && !disposed && !socket.destroyed`, eliminating writes to retired sockets.

## Nonblocking findings
1. **Medium — retry predicate is ENOENT-only.** `providerSupervisor.ts` ~l.192: any non-`ENOENT` error terminates startup. On Windows, a startup race can surface `EBUSY` (ERROR_PIPE_BUSY) or `EPIPE`/`ECONNRESET`, and the pre-connect `close` path raises synthetic `PIPE_CLOSED` (namedPipeClient ~l.86) — all terminal. Plausible but **unproven without native Windows**; recommend widening the retry set or testing on Windows before FIELD.
2. **Medium (design/pre-existing) — no restart is implemented.** `handleExit` computes `decision.restartAllowed` and reports `restartAttempts`, but nothing respawns; the app stays `degraded`/`error` until relaunch. Health semantics therefore imply a recovery that does not occur.
3. **Low — health flap on handshake-write failure.** namedPipeClient ~l.76 `destroy()` fires `onClose` (`wasConnected`), writing `closed/PIPE_CLOSED` before the supervisor's final `error/CONNECT_FAILED`. Transient misleading state.
4. **Low — a `requestHealth()` synchronous throw demotes a healthy session.** Supervisor ~l.185–190: the error is rethrown with `connected=true`, nulling and destroying a connected client and writing `CONNECT_FAILED`. Narrow (socket errors are normally async), but behaviourally wrong.
5. **Low — memoized rejected promises.** `connection` (rejected) and `startPromise` (rejected on synchronous spawn failure) are retained; a caller that ignores the returned promise risks an unhandled rejection. Pre-existing pattern, unchanged risk class.
6. **Low — provider `stdout`/`stderr` logged verbatim (500-char slice).** Pre-existing; provider-side content is unclassified for log hygiene.

## Frozen / security violations
**None observed.** The diff is confined to the two provider transport files. No change to V3 Ledger/Outbox, Owner/Lease/Fence, UNKNOWN-no-replay, USB 5s probe, cashier/customer/Activation, or V2 frozen groups. Secret handling is sound: `supervisorToken` is generated per start, carried only in the envelope, never logged; all logs use `safePipeIdentifier(pipeName)` rather than the raw pipe path. No new IPC surface, no privilege change, no network use.

## Missing evidence
- No Windows execution: named-pipe `ENOENT` vs `EBUSY` mapping, whether `socket.destroy()` actually cancels an in-flight Windows pipe connect (handle/thread leak on abort), and real wall-clock behaviour of the 5s budget are **unverified assumptions**, not proven defects.
- Test file body not supplied (SHA only) — I cannot confirm the 14 named tests assert what their titles claim, nor that fakes model Windows pipe errors.
- All suite counts (Desktop 456/2/1, Add-on 671/0/1, Focused 88/42, typecheck/compile, V2 3/3) are implementer-reported; the two identical Foundation failures were not inspected.
- No installer artifact, no signing, no physical FIELD, no CORE execution (blocked, unassigned test).

## Recommendation
Accept this bounded subset as **source-clean**: the cancellation / single-flight / late-event / bounded-retry rework is coherent and I identify **no code blocker**. Do **not** treat this as candidate approval. Before any FIELD or commercial-approval decision, require: (a) native Windows execution of the startup matrix incl. non-ENOENT pipe errors and abort-during-pending-connect handle cleanup; (b) independent re-execution of the cited suites by a non-implementer; (c) a decision on finding 2 (restart vs. documented manual recovery); (d) review of the remaining P2–P3 batches and the withheld test source. Candidate remains NOT commercial approved.
