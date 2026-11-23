# RC2 rebuild.1 exact frozen-successor adoption request

Status: PENDING_FOUNDER_SIGNATURE. No ACTIVE receipt or new main registration is claimed.

The prior RC2 package ccbe2ebd122078ec4d900f7d7c97099133ee4e94842974b319303e17cec4205a failed native clean installation with Exit34: outer NSIS checked three shortcuts in the parent directory, while the real Add-on creates them under 店小二/管理与维护. Product correction changes only those three path literals and their regression contracts; actual cross-component lifecycle tests first failed twice, then passed. No P1/P3/V3/identity changes. Failed package and evidence remain immutable. Corrected output uses separate rc.2/rebuild.1 directory and new Product/Build/Installer SHA.

| Binding | Exact value |
|---|---|
| Product | 3323419217cccd614a40b01976dbf6b27f29c6fe |
| Frozen successor source candidate | 7d51667f3ebe81f3878d14ab9d16f6585bb8db13 |
| Source base | b82053b0749c432666c884568b818751ed95268f |
| Trusted main base | 677ac38f95f23aab1f9ec9d9ed2577210ccbabc0 |
| Payload SHA-256 | 7dc8ab29cf784fabec8469fa219bb4146e52a7b1bb396559d307b02e6c4253e2 |
| Frozen snapshot SHA-256 | 14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462 |
| Build inputs SHA-256 | 3a1c4882a78f5f942ff678ade42aaf9c91468edbc706b27a4cfe891688b2e1b1 |
| Add-on actual source | f06fd26cb2075accb92d5e1e664dfd89e840b74e |
| Add-on rc11 Installer SHA-256 | f2a38860b570e9be7b6ddc9357310cfb4727a83ea43cf1bc135c24dd6f22c25b |
| Provider actual source | 7785be145d5259991038d17839d322e2694e338c |

Independent Codex Product and policy reviews PASS; original five-suite regression 224/224 PASS, no skips; independent policy rerun131/131 PASS. Provider33 source/79artifact hashes match exact sealed manifest. Full existing desktop9 failures and CORE inventory blockage remain documented, not waived. Native repaired package has not been built or tested.

Requested scope: exact 0.3.0-rc.2/rebuild.1 Windows x64 current-user non-elevated INTERNAL TEST ONLY; reuse exact rc11 component and existing43-input authorization, no generic RC channel, no stable/pilot/Phase1/signature/Manifest guard weakening. Controlled registration updates only the established eight policy/record paths below. Product branch, NSIS and runtime are not merged into main.

- desktop/scripts/build-single-installer.mjs
- desktop/scripts/rc2-foundation-policy.mjs
- desktop/scripts/release-foundation.mjs
- desktop/tests/rc1-foundation-policy.test.ts
- desktop/tests/rc2-foundation-policy.test.ts
- docs/desktop/es-desktop-commercial-installer-01-rc2-foundation.json
- docs/desktop/es-desktop-commercial-installer-01-rc2-foundation-approval.json
- docs/desktop/es-desktop-commercial-installer-01-rc2-foundation-build-inputs.json

Workflow V2 §6: 新 L3 冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继。Prior source686 personal adoption cannot authorize new NSIS bytes. After actual personal adoption: record accurately, independent receipt review, fresh trusted-main/Production/lineage/platform check, controlled exact-path admission/readback, canonical internal build and already-authorized V727 clean-install validation. No commercial release, deployment, printing or real merchant data authority is requested.
