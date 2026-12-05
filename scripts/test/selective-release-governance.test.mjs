import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const repositoryRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const lineageScript = path.join(repositoryRoot, "scripts/check-release-lineage.sh");
const selectiveScript = path.join(repositoryRoot, "scripts/check-selective-release.sh");

function git(repo, ...args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
}

function gitBuffer(repo, args, input = undefined) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: null, input });
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout || ""}${result.stderr || ""}` };
}

function commit(repo, message) {
  git(repo, "add", "--all");
  git(repo, "commit", "-m", message);
  return git(repo, "rev-parse", "HEAD");
}

function write(repo, filePath, contents) {
  const target = path.join(repo, filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function fixedWidthLines(prefix, count) {
  return Array.from({ length: count }, (_, index) => `${prefix}-${String(index).padStart(3, "0")}-${"x".repeat(80)}\n`).join("");
}

function commitRawPath(repo, base, rawPath, contents, message) {
  const blob = gitBuffer(repo, ["hash-object", "-w", "--stdin"], Buffer.from(contents, "utf8")).toString("ascii").trim();
  const baseEntries = gitBuffer(repo, ["ls-tree", "-z", `${base}^{tree}`]);
  const newEntry = Buffer.concat([
    Buffer.from(`100644 blob ${blob}\t`, "ascii"),
    rawPath,
    Buffer.from([0]),
  ]);
  const tree = gitBuffer(repo, ["mktree", "-z"], Buffer.concat([baseEntries, newEntry])).toString("ascii").trim();
  return gitBuffer(repo, ["commit-tree", tree, "-p", base], Buffer.from(`${message}\n`, "utf8")).toString("ascii").trim();
}

function initRepository(initializer = null) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "es-selective-release-"));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "governance-test@example.invalid");
  git(repo, "config", "user.name", "Governance Fixture");
  write(repo, "README.md", "base\n");
  if (initializer) initializer(repo);
  const base = commit(repo, "fixture: base");
  fs.appendFileSync(path.join(repo, ".git", "info", "exclude"), "release-record.json\n");
  return { repo, base };
}

function createFixture(kind = "text") {
  const fixture = initRepository((repo) => {
    if (kind === "rename") write(repo, "old.txt", "rename me\n");
    if (kind === "mode") write(repo, "mode.txt", "mode\n");
    if (kind === "copy-heuristic") {
      write(repo, "copy-source.txt", `shared-a-${"s".repeat(78)}\nshared-b-${"s".repeat(78)}\n${fixedWidthLines("source", 98)}`);
    }
  });
  const { repo, base } = fixture;

  if (kind === "rename") {
    git(repo, "mv", "old.txt", "new.txt");
  } else if (kind === "mode") {
    fs.chmodSync(path.join(repo, "mode.txt"), 0o755);
  } else if (kind === "schema") {
    write(repo, "prisma/schema.prisma", "datasource db { provider = \"postgresql\" }\n");
  } else if (kind === "migration") {
    write(repo, "prisma/migrations/20260928000000_fixture/migration.sql", "CREATE TABLE fixture(id TEXT);\n");
  } else if (kind === "binary") {
    fs.writeFileSync(path.join(repo, "binary.bin"), Buffer.from([0, 1, 2, 3, 4]));
  } else if (kind === "binary-attribute-override") {
    write(repo, ".gitattributes", "*.bin diff\n");
    fs.writeFileSync(path.join(repo, "payload.bin"), Buffer.from([0, 1, 2, 3, 4]));
  } else if (kind === "submodule") {
    const submodule = initRepository();
    git(repo, "-c", "protocol.file.allow=always", "submodule", "add", "-q", submodule.repo, "vendor/submodule");
  } else if (kind === "copy-heuristic") {
    fs.appendFileSync(path.join(repo, "copy-source.txt"), `source-updated-${"u".repeat(80)}\n`);
    write(repo, "endpoint-readiness.ts", `shared-a-${"s".repeat(78)}\nshared-b-${"s".repeat(78)}\n${fixedWidthLines("destination", 98)}`);
  } else {
    write(repo, "selected.txt", "selected\n");
  }

  const source = commit(repo, `fixture: source ${kind}`);
  git(repo, "update-ref", "refs/remotes/origin/main", source);
  fixture.source = source;
  fixture.main = source;

  if (kind === "submodule") {
    git(repo, "submodule", "deinit", "-f", "--", "vendor/submodule");
    fs.rmSync(path.join(repo, "vendor/submodule"), { recursive: true, force: true });
  }

  git(repo, "checkout", "-q", "-b", "release", base);
  if (kind === "whitespace") {
    write(repo, "selected.txt", "selected  \n");
    fixture.release = commit(repo, `fixture: release whitespace\n\n(cherry picked from commit ${source})`);
  } else if (kind === "changed-bytes" || kind === "conflict-resolved") {
    write(repo, "selected.txt", "changed bytes\n");
    fixture.release = commit(repo, `fixture: release ${kind}\n\n(cherry picked from commit ${source})`);
  } else if (kind === "different-path") {
    write(repo, "other.txt", "selected\n");
    fixture.release = commit(repo, `fixture: release different path\n\n(cherry picked from commit ${source})`);
  } else if (kind === "extra-path") {
    write(repo, "selected.txt", "selected\n");
    write(repo, "unauthorized.txt", "extra\n");
    fixture.release = commit(repo, `fixture: release extra path\n\n(cherry picked from commit ${source})`);
  } else if (kind === "unmatched") {
    write(repo, "selected.txt", "selected\n");
    fixture.release = commit(repo, "fixture: release without source mapping");
  } else {
    git(repo, "cherry-pick", "-x", source);
    fixture.release = git(repo, "rev-parse", "HEAD");
  }
  fixture.recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(fixture.recordPath, JSON.stringify({
    releaseId: "fixture-release",
    taskIds: ["ES-RELEASE-FIXTURE-01"],
    baseProductionSha: base,
    sourceMainSha: fixture.main,
    includedSourceCommits: [source],
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-01",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-09-28T00:00:00Z",
      includedSourceCommits: [source],
    },
    releaseSha: fixture.release,
    deploymentId: "PENDING",
    productionSha: "PENDING",
  }, null, 2));
  return fixture;
}

test("STRICT remains the default development proof", () => {
  const fixture = createFixture();
  const result = run(lineageScript, [fixture.base], fixture.repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Lineage Mode:\nSTRICT/);
  assert.match(result.output, /Safe Development Base:\nYES/);
});

test("CONTENT_SUBSET passes a P5-like mapped cherry-pick", () => {
  const fixture = createFixture();
  const result = run(lineageScript, [fixture.release], fixture.repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Lineage Mode:\nCONTENT_SUBSET/);
  assert.match(result.output, /Safe Development Base:\nYES/);
  assert.match(result.output, /CONTENT_SUBSET: PASS/);
});

test("CONTENT_SUBSET rejects whitespace-only mutation", () => {
  const fixture = createFixture("whitespace");
  const result = run(lineageScript, [fixture.release], fixture.repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON:\nFINGERPRINT_MISMATCH/);
});

test("CONTENT_SUBSET rejects a path mismatch", () => {
  const fixture = createFixture("different-path");
  const result = run(lineageScript, [fixture.release], fixture.repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON:\nFINGERPRINT_MISMATCH/);
});

test("selective validator passes an exact added file", () => {
  const fixture = createFixture();
  const result = run(selectiveScript, [
    "--record", fixture.recordPath,
    "--production", fixture.base,
    "--trusted-ref", "origin/main",
    "--release-ref", fixture.release,
  ], fixture.repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /AUTHORIZED_SELECTIVE_RELEASE: PASS/);
  assert.match(result.output, /INFORMATIONAL OVERLAP REPORT:/);
});

test("selective validator ignores a low-similarity Git copy heuristic and validates exact paths", () => {
  const fixture = createFixture("copy-heuristic");
  const heuristic = git(fixture.repo, "diff", "--name-status", "--find-renames=1%", "--find-copies=1%", fixture.base, fixture.source);
  assert.match(heuristic, /^C001\s+copy-source\.txt\s+endpoint-readiness\.ts$/m);
  const result = run(selectiveScript, [
    "--record", fixture.recordPath,
    "--production", fixture.base,
    "--trusted-ref", "origin/main",
    "--release-ref", fixture.release,
  ], fixture.repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /AUTHORIZED_SELECTIVE_RELEASE: PASS/);
});

test("selective validator validates an exact delete plus add path transition", () => {
  const fixture = createFixture("rename");
  const result = run(selectiveScript, [
    "--record", fixture.recordPath,
    "--production", fixture.base,
    "--trusted-ref", "origin/main",
    "--release-ref", fixture.release,
  ], fixture.repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /AUTHORIZED_SELECTIVE_RELEASE: PASS/);
});

for (const kind of ["changed-bytes", "different-path", "whitespace", "extra-path", "conflict-resolved"]) {
  test(`selective validator rejects exact provenance mismatch: ${kind}`, () => {
    const fixture = createFixture(kind);
    const result = run(selectiveScript, [
      "--record", fixture.recordPath,
      "--production", fixture.base,
      "--trusted-ref", "origin/main",
      "--release-ref", fixture.release,
    ], fixture.repo);
    assert.notEqual(result.status, 0);
    assert.match(result.output, /REASON: FINGERPRINT_MISMATCH/);
  });
}

for (const [kind, expectedReason] of [
  ["binary", "BINARY_FILE"],
  ["binary-attribute-override", "BINARY_FILE"],
  ["mode", "MODE_CHANGE"],
  ["submodule", "SUBMODULE"],
  ["schema", "SCHEMA_OR_MIGRATION"],
  ["migration", "SCHEMA_OR_MIGRATION"],
  ["unmatched", "SOURCE_MAPPING_MISMATCH"],
]) {
  test(`selective validator rejects ${kind}`, () => {
    const fixture = createFixture(kind);
    const result = run(selectiveScript, [
      "--record", fixture.recordPath,
      "--production", fixture.base,
      "--trusted-ref", "origin/main",
      "--release-ref", fixture.release,
    ], fixture.repo);
    assert.notEqual(result.status, 0);
    assert.match(result.output, new RegExp(`REASON: ${expectedReason}`));
  });
}

test("selective validator rejects distinct non-UTF-8 paths before lossy decoding can collide", () => {
  const fixture = initRepository();
  const { repo, base } = fixture;
  const source = commitRawPath(repo, base, Buffer.from([0xff]), "same bytes\n", "fixture: source non-UTF-8 path");
  git(repo, "update-ref", "refs/remotes/origin/main", source);
  const release = commitRawPath(
    repo,
    base,
    Buffer.from([0xfe]),
    "same bytes\n",
    `fixture: release non-UTF-8 path\n\n(cherry picked from commit ${source})`,
  );
  const recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(recordPath, JSON.stringify({
    releaseId: "fixture-release-non-utf8-path",
    taskIds: ["ES-RELEASE-FIXTURE-01"],
    baseProductionSha: base,
    sourceMainSha: source,
    includedSourceCommits: [source],
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-NON-UTF8",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-09-28T00:00:00Z",
      includedSourceCommits: [source],
    },
    releaseSha: release,
    deploymentId: "PENDING",
    productionSha: "PENDING",
  }, null, 2));
  const result = run(selectiveScript, [
    "--record", recordPath,
    "--production", base,
    "--trusted-ref", "origin/main",
    "--release-ref", release,
  ], repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON: NON_UTF8_PATH/);
});

test("selective validator fingerprints raw path bytes so a leading UTF-8 BOM cannot collide", () => {
  const fixture = initRepository();
  const { repo, base } = fixture;
  const sourcePath = Buffer.from("allowed.txt", "utf8");
  const source = commitRawPath(repo, base, sourcePath, "same bytes\n", "fixture: source plain path");
  git(repo, "update-ref", "refs/remotes/origin/main", source);
  const releasePath = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), sourcePath]);
  const release = commitRawPath(
    repo,
    base,
    releasePath,
    "same bytes\n",
    `fixture: release BOM path\n\n(cherry picked from commit ${source})`,
  );
  const recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(recordPath, JSON.stringify({
    releaseId: "fixture-release-bom-path",
    taskIds: ["ES-RELEASE-FIXTURE-01"],
    baseProductionSha: base,
    sourceMainSha: source,
    includedSourceCommits: [source],
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-BOM-PATH",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-09-28T00:00:00Z",
      includedSourceCommits: [source],
    },
    releaseSha: release,
    deploymentId: "PENDING",
    productionSha: "PENDING",
  }, null, 2));
  const result = run(selectiveScript, [
    "--record", recordPath,
    "--production", base,
    "--trusted-ref", "origin/main",
    "--release-ref", release,
  ], repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON: FINGERPRINT_MISMATCH/);
});

test("selective validator rejects a source commit outside trusted main", () => {
  const fixture = initRepository();
  const { repo, base } = fixture;
  git(repo, "checkout", "-q", "-b", "side");
  write(repo, "side.txt", "side\n");
  const sideSource = commit(repo, "fixture: non-ancestor source");
  git(repo, "checkout", "-q", "main");
  write(repo, "main.txt", "main\n");
  const main = commit(repo, "fixture: trusted main");
  git(repo, "update-ref", "refs/remotes/origin/main", main);
  git(repo, "checkout", "-q", "-b", "release", base);
  write(repo, "side.txt", "side\n");
  const release = commit(repo, `fixture: release non-ancestor\n\n(cherry picked from commit ${sideSource})`);
  const recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(recordPath, JSON.stringify({
    releaseId: "fixture-release-non-ancestor",
    taskIds: ["ES-RELEASE-FIXTURE-01"],
    baseProductionSha: base,
    sourceMainSha: main,
    includedSourceCommits: [sideSource],
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-02",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-09-28T00:00:00Z",
      includedSourceCommits: [sideSource],
    },
    releaseSha: release,
    deploymentId: "PENDING",
    productionSha: "PENDING",
  }, null, 2));
  const result = run(selectiveScript, ["--record", recordPath, "--production", base, "--release-ref", release], repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON: SOURCE_NON_ANCESTOR/);
});

test("selective validator rejects a merge source commit", () => {
  const fixture = initRepository();
  const { repo, base } = fixture;
  git(repo, "checkout", "-q", "-b", "side");
  write(repo, "side.txt", "side\n");
  const side = commit(repo, "fixture: merge side");
  git(repo, "checkout", "-q", "main");
  write(repo, "main.txt", "main\n");
  commit(repo, "fixture: merge main");
  git(repo, "merge", "--no-ff", "-q", "side", "-m", "fixture: merge source");
  const mergeSource = git(repo, "rev-parse", "HEAD");
  git(repo, "update-ref", "refs/remotes/origin/main", mergeSource);
  git(repo, "checkout", "-q", "-b", "release", base);
  write(repo, "side.txt", "side\n");
  const release = commit(repo, `fixture: release merge source\n\n(cherry picked from commit ${mergeSource})`);
  const recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(recordPath, JSON.stringify({
    releaseId: "fixture-release-merge",
    taskIds: ["ES-RELEASE-FIXTURE-01"],
    baseProductionSha: base,
    sourceMainSha: mergeSource,
    includedSourceCommits: [mergeSource],
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-03",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-09-28T00:00:00Z",
      includedSourceCommits: [mergeSource],
    },
    releaseSha: release,
    deploymentId: "PENDING",
    productionSha: "PENDING",
  }, null, 2));
  const result = run(selectiveScript, ["--record", recordPath, "--production", base, "--release-ref", release], repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON: MERGE_COMMIT/);
  assert.notEqual(side, mergeSource);
});

test("normal release requires merge tree equality", () => {
  const fixture = createFixture();
  const { repo, base } = fixture;
  git(repo, "checkout", "-q", "main");
  write(repo, "normal.txt", "normal\n");
  const approvedMain = commit(repo, "fixture: approved normal release");
  git(repo, "checkout", "-q", "release");
  git(repo, "merge", "--no-ff", "-q", "main", "-m", "fixture: normal release merge");
  const resultCommit = git(repo, "rev-parse", "HEAD");
  const result = run(selectiveScript, [
    "--mode", "normal",
    "--release-base", fixture.release,
    "--approved-main", approvedMain,
    "--result", resultCommit,
  ], repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /NORMAL_RELEASE_TREE_EQUALITY: PASS/);
  assert.equal(base.length, 40);
});

// ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01: source ordering (ordered / reversed / independent-disjoint)
// and the post-release lineage mirror inside the selective validator.

function writeRecord(repo, { base, main, sources, release, deploymentId = "PENDING", productionSha = "PENDING" }) {
  const recordPath = path.join(repo, "release-record.json");
  fs.writeFileSync(recordPath, JSON.stringify({
    releaseId: "fixture-parallel",
    taskIds: ["ES-RELEASE-FIXTURE-02"],
    baseProductionSha: base,
    sourceMainSha: main,
    includedSourceCommits: sources,
    founderAuthorization: {
      authorizationId: "FOUNDER-FIXTURE-02",
      approvedBy: "Founder",
      status: "APPROVED",
      approvedAt: "2026-12-05T00:00:00Z",
      includedSourceCommits: sources,
    },
    releaseSha: release,
    deploymentId,
    productionSha,
  }, null, 2));
  return recordPath;
}

function pickOnto(repo, from, source) {
  git(repo, "checkout", "-q", "--detach", from);
  git(repo, "cherry-pick", "-x", source);
  return git(repo, "rev-parse", "HEAD");
}

// Two parallel lines A and B from base, both merged into main. shared === true makes both lines touch shared.txt
// in a way that still cherry-picks cleanly (B first adds the identical file, then changes it).
function parallelLines({ shared = false } = {}) {
  const { repo, base } = initRepository();
  git(repo, "checkout", "-q", "-b", "line-a", base);
  write(repo, "a.txt", "A\n");
  if (shared) write(repo, "shared.txt", "X\n");
  const sourceA = commit(repo, "fixture: parallel A");
  git(repo, "checkout", "-q", "-b", "line-b", base);
  write(repo, "b.txt", "B\n");
  if (shared) {
    write(repo, "shared.txt", "X\n");
    commit(repo, "fixture: parallel B identical add");
    write(repo, "shared.txt", "Y\n");
  }
  const sourceB = commit(repo, "fixture: parallel B");
  git(repo, "checkout", "-q", "main");
  git(repo, "merge", "-q", "--no-ff", "-m", "merge A", sourceA);
  try {
    git(repo, "merge", "--no-ff", "-m", "merge B", sourceB);
  } catch {
    write(repo, "shared.txt", "Y\n");
    git(repo, "add", "--all");
    git(repo, "commit", "-q", "--no-edit");
  }
  const main = git(repo, "rev-parse", "HEAD");
  git(repo, "update-ref", "refs/remotes/origin/main", main);
  return { repo, base, sourceA, sourceB, main };
}

test("CONTENT_SUBSET accepts independent disjoint sources in either Production order", () => {
  const fixture = parallelLines();
  const ab = pickOnto(fixture.repo, pickOnto(fixture.repo, fixture.base, fixture.sourceA), fixture.sourceB);
  const ba = pickOnto(fixture.repo, pickOnto(fixture.repo, fixture.base, fixture.sourceB), fixture.sourceA);
  for (const production of [ab, ba]) {
    git(fixture.repo, "checkout", "-q", "--detach", fixture.main);
    const result = run(lineageScript, [production], fixture.repo);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /Lineage Mode:\nCONTENT_SUBSET/);
    assert.match(result.output, /CONTENT_SUBSET: PASS/);
  }
});

test("CONTENT_SUBSET keeps accepting an ordered chain and rejects a descendant projected before its ancestor", () => {
  const { repo, base } = initRepository();
  write(repo, "a.txt", "A\n");
  const first = commit(repo, "fixture: ordered first");
  write(repo, "b.txt", "B\n");
  const second = commit(repo, "fixture: ordered second");
  git(repo, "update-ref", "refs/remotes/origin/main", second);
  const ordered = pickOnto(repo, pickOnto(repo, base, first), second);
  const reversed = pickOnto(repo, pickOnto(repo, base, second), first);
  git(repo, "checkout", "-q", "--detach", second);
  const ok = run(lineageScript, [ordered], repo);
  assert.equal(ok.status, 0, ok.output);
  const bad = run(lineageScript, [reversed], repo);
  assert.notEqual(bad.status, 0);
  assert.match(bad.output, /REASON:\nSOURCE_ORDER_MISMATCH/);
});

test("CONTENT_SUBSET rejects independent sources that touch the same path", () => {
  const fixture = parallelLines({ shared: true });
  const production = pickOnto(fixture.repo, pickOnto(fixture.repo, fixture.base, fixture.sourceA), fixture.sourceB);
  git(fixture.repo, "checkout", "-q", "--detach", fixture.main);
  const result = run(lineageScript, [production], fixture.repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON:\nINDEPENDENT_SOURCE_PATH_OVERLAP/);
});

test("selective validator admits two independent disjoint releases in sequence and both close", () => {
  const fixture = parallelLines();
  const firstRelease = pickOnto(fixture.repo, fixture.base, fixture.sourceA);
  const firstRecord = writeRecord(fixture.repo, { base: fixture.base, main: fixture.main, sources: [fixture.sourceA], release: firstRelease });
  const first = run(selectiveScript, ["--record", firstRecord, "--production", fixture.base, "--trusted-ref", "origin/main", "--release-ref", firstRelease], fixture.repo);
  assert.equal(first.status, 0, first.output);
  const secondRelease = pickOnto(fixture.repo, firstRelease, fixture.sourceB);
  const secondRecord = writeRecord(fixture.repo, { base: firstRelease, main: fixture.main, sources: [fixture.sourceB], release: secondRelease });
  const second = run(selectiveScript, ["--record", secondRecord, "--production", firstRelease, "--trusted-ref", "origin/main", "--release-ref", secondRelease], fixture.repo);
  assert.equal(second.status, 0, second.output);
  git(fixture.repo, "checkout", "-q", "--detach", fixture.main);
  const closure = run(lineageScript, [secondRelease], fixture.repo);
  assert.equal(closure.status, 0, closure.output);
  assert.match(closure.output, /CONTENT_SUBSET: PASS/);
});

test("selective validator refuses a candidate whose post-release lineage would fail", () => {
  const { repo, base } = initRepository();
  write(repo, "x.txt", "X\n");
  const source = commit(repo, "fixture: mapped source");
  git(repo, "update-ref", "refs/remotes/origin/main", source);
  git(repo, "checkout", "-q", "--detach", base);
  write(repo, "hot.txt", "production commit without a -x mapping\n");
  const production = commit(repo, "fixture: unmapped production commit");
  const release = pickOnto(repo, production, source);
  const recordPath = writeRecord(repo, { base: production, main: source, sources: [source], release });
  const result = run(selectiveScript, ["--record", recordPath, "--production", production, "--trusted-ref", "origin/main", "--release-ref", release], repo);
  assert.notEqual(result.status, 0);
  assert.match(result.output, /REASON: LINEAGE_AFTER_RELEASE_SOURCE_MAPPING_UNKNOWN/);
});

test("selective validator re-validates a record whose releaseSha already reached trusted main", () => {
  const { repo, base } = initRepository();
  write(repo, "x.txt", "X\n");
  const source = commit(repo, "fixture: reconciled source");
  const release = pickOnto(repo, base, source);
  git(repo, "checkout", "-q", "main");
  git(repo, "merge", "-q", "--no-ff", "-m", "reconcile", release);
  git(repo, "update-ref", "refs/remotes/origin/main", git(repo, "rev-parse", "HEAD"));
  const recordPath = writeRecord(repo, { base, main: source, sources: [source], release, deploymentId: "dpl_fixture", productionSha: release });
  const result = run(selectiveScript, ["--record", recordPath, "--production", base, "--trusted-ref", "origin/main", "--release-ref", release], repo);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /AUTHORIZED_SELECTIVE_RELEASE: PASS/);
});
