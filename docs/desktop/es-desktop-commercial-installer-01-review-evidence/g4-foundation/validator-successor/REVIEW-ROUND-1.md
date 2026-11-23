# Independent Codex review — round 1 FAIL

Reviewer: /root/qualification_instrument_review; fresh context, read-only, not Claude.

Blocking P2: profile detection required off+28 bytes before recognizing complete NSIS signature, whereas the original recognizes off+20 and then rejects truncated headers. Restore off+20 and add a valid-outer-CRC truncated-extra-block regression. Whole-installer SHA pin prevents this issue from accepting a changed installer through the qualification entry.

Actual artifact independently parsed: 310660008 bytes, SHA2730b85d0e19a496c31d84bf5c090d57e3f36fbf1528c2275c8d87a613b61022; 12 blocks, outer CRC4ae1cc2f; approved nested Add-on0ffe545b…, uninstallerb349916d…, archive4dd4a1bc…. Diagnosis is genuine old Add-on-only profile mismatch. Original verifier differs only in four declared imports/context lines; original assertion bodies remain intact.

Limitations: entry-file dependency hashes are not complete transitive provenance; ignored dist is not Git-bound; auxiliary inputs lack complete before/after snapshots. No evidence of altered inputs was found. Artifact inspection registration does not create a new trusted-main application guard or frozen successor. Original command exit1 ADDON_INVALID_NSIS must remain.

Reviewed profile SHA c4c49fa8e2f430e607856488b1e59da4215a5bc28a715ebdea524f49990ecb4c; tests SHA9295c6fe63d0f234905185e803f4fd86b371532690a624c404eeef904fe07530; report SHAce2714773b84039f3d7762e0b2bcf70646500a9d7beae4b60665bf2edef91187. This FAIL is preserved and is not retroactively relabelled.
