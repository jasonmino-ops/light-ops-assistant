# Independent initial source review — FAIL retained

Reviewer /root/hybrid_usb_source_review; fresh context, readonly/no tests/device/edits. P1 found: legacyUSB003->A could hide nativeUSB004->A because nonmatching nativeports were skipped before parent resolution. The unchanged probe could emitREADY onoldport despitecurrentphysicalbindingelsewhere. Requiredfix: reconcilephysicalparent+port tuples beforelegacyadmission, failonotherport; addcombinedregressions andfreshPS5evidence.

Actualbeforefixmemory-backedunchangedconsumerreproduction producedREADY whereFAILEDrequired (REVIEW-CONTRADICTION-BASELINE.json/sourceSHA5dea28a2fa530f3921c3db225c651ff76d22b7377f6141eda1fe9cd7119765bb). No realworldeffect or deployment.

InitialhelperSHA74d1f41d8e7253ad87ff4be5654003d23fbaf6f17d04f2c1a9348d59f9558e1b; initial32/32,9/9,201PASS/2platformSKIP omittedthiscombination. These oldPASSresultsdo notapplyto correctedbytesand donotoverrideFAIL. Correctionremainsinsideapprovedscopeandrequiresfreshreview/PS5tests.
