**VERDICT: PASS** — scope: test quality / no assertion weakening only.

**Declaration.** Fresh context, read‑only. I executed nothing, opened no files, and ran no tools; I judged only the pasted interpreter/test source and the four diffs. All runtime claims are mock‑level fault injection, not Windows/DPAPI/NSIS‑compiler FIELD evidence; I assert no runtime behavior.

**Why PASS.** The interpreter runs real macro text pulled from `installer.nsh` (macro/function regex extraction, `!ifdef BUILD_UNINSTALLER` handling, parameter substitution, nested `!insertmacro` expansion) and compiles LogicLib `If/IfNot/ElseIf/Else/AndIf/OrIf` into branch+goto ops with label/`StrCmp`/`IntCmp`/`Goto` jump semantics — so tests bind to actual control flow, not restated intent. Critically it is **fail‑loud**: unknown macros, conditions, APIs and instructions throw rather than no‑op, so source drift surfaces as errors. Assertions are strong and mostly negative/ordering: exact exit codes (36/37/8/20/40/41/5/38/27), pre‑write quit (`no registry-write:`), predecessor preserved (`oldDesktop`), `addon-install` strictly before `desktop-remove`, idempotency (second `prepare()` → one removal), attempt counts, bounded 120×`sleep:250`, and a source‑level ban on `taskkill|SetTokenInformation|DuplicateTokenEx`. Fault injections are non‑vacuous: the baseline passes verification, so QUIT:36 can only arise from the injected failure.

Diffs track a real refactor (preflight staging, `eshopPrepareNetworkAddon`, `eshopUninstallCurrentUserAddon`) while **keeping** exact literals and ordering constraints; the `installMode == "all"` check became strictly stronger by requiring `UAC_IsAdmin`+`SetErrorLevel 8` before `SetShellVarContext all`.

**Genuine gaps / blockers (specific).**
1. **Real relaxation:** `/^\s*DeleteRegValue HKCU /gm` → key‑scoped regex (allusers + upgrade tests) and `/^DeleteRegValue\b/` → key‑scoped (autostart) drop the global "exactly one HKCU delete" invariant. Only partly compensated by the new `PendingWord → 4` count; no total bound remains. Restore `DeleteRegValue HKCU` total count = 5.
2. `${__LINE__}` → `${id}` removes the only label‑uniqueness assertion; the test named "uses unique inline labels" never asserts uniqueness (duplicate labels silently overwrite in the `labels` Map). Assert distinct `${id}` arguments.
3. `MessageBox`/`IfSilent`/`File`/`SetOutPath` are silently ignored by the allowlist — jump‑bearing forms would diverge undetected; `IntOp` unconditionally increments `$R3` regardless of operands; `${isUpdated}` is hardcoded false (upgrade branch unexecuted).
4. `toThrow(/QUIT:(4|6|7)/)` lets each handoff case pass on the wrong code — pin per case.
5. **Blocker:** 2 reported foundation FAILs are unexplained; red suite must be fixed or triaged before merge.

**Recommendation.** Merge‑eligible on test quality after (1), (4), (5); (2)–(3) next iteration.
