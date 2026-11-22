# Build and CI evidence

Desktop and Add-on typecheck and TypeScript compilation PASS. Existing Add-on `--bundle` succeeds as `draft-js-only`, source-bound to the Product Candidate, with real dependency/input/output SHA-256 mapping. This output contains no Electron runtime and is not an installer.

The unchanged `--release` gate fails with `LEGITIMATE_SIGNING_ROUTE_NOT_CONFIGURED` and `TRUSTED_EXACT_RELEASE_MANIFEST_NOT_CONFIGURED`, even from clean committed source. It was not bypassed by renaming RC10, flipping flags, self-signing or weakening checks. Desktop retains its old version until a legitimate complete commercial packaging successor exists; no unique new installer version/SHA is claimed.

Current local Windows VM is stopped, ARM64, bridged Wi-Fi with a shared user profile. No qualified isolated native Windows x64 target was identified. Installation, upgrade, uninstall, configuration retention and rollback NOT RUN. No VM or merchant modified. Local macOS codesigning query found zero valid identities; a legitimate Windows signing route is not configured. Hosted CI was not dispatched and no branch was pushed.
