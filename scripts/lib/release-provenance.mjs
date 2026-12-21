import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const FULL_SHA = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const ZERO_OID = /^0+$/;
const CHERRY_PICK_RE = /\(cherry picked from commit ([0-9a-f]{40})\)/g;

export class ProvenanceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function git(repoRoot, args, { encoding = "utf8", allowFailure = false } = {}) {
  const result = spawnSync("git", ["-C", repoRoot, ...args], {
    encoding: encoding === null ? null : encoding,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) {
    throw new ProvenanceError("GIT_EXECUTION", result.error.message);
  }
  if (!allowFailure && result.status !== 0) {
    const detail = String(result.stderr || result.stdout || "").trim();
    throw new ProvenanceError("UNKNOWN_GIT_OBJECT", detail || `git ${args.join(" ")} failed`);
  }
  return result;
}

function gitText(repoRoot, args, options = {}) {
  return String(git(repoRoot, args, options).stdout || "");
}

export function resolveCommit(repoRoot, ref) {
  if (typeof ref !== "string" || !ref.trim()) {
    throw new ProvenanceError("MISSING_REF", "commit/ref is required");
  }
  const result = git(repoRoot, ["rev-parse", "--verify", `${ref}^{commit}`], { allowFailure: true });
  const resolved = String(result.stdout || "").trim();
  if (result.status !== 0 || !FULL_SHA.test(resolved)) {
    throw new ProvenanceError("UNKNOWN_GIT_OBJECT", `cannot resolve commit: ${ref}`);
  }
  return resolved;
}

export function parents(repoRoot, commit) {
  const line = gitText(repoRoot, ["show", "-s", "--format=%P", commit]).trim();
  return line ? line.split(/\s+/) : [];
}

export function tree(repoRoot, commit) {
  return gitText(repoRoot, ["rev-parse", `${commit}^{tree}`]).trim();
}

export function isAncestor(repoRoot, ancestor, descendant) {
  const result = git(repoRoot, ["merge-base", "--is-ancestor", ancestor, descendant], { allowFailure: true });
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  throw new ProvenanceError("UNKNOWN_GIT_OBJECT", `cannot compare ${ancestor} to ${descendant}`);
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function blobBytes(repoRoot, oid) {
  if (ZERO_OID.test(oid)) return Buffer.alloc(0);
  const result = git(repoRoot, ["cat-file", "blob", oid], { encoding: null });
  return result.stdout;
}

function isForbiddenPath(filePath) {
  return filePath === "prisma/schema.prisma" || filePath.startsWith("prisma/migrations/");
}

// A narrowly bound successor, consulted only by selective release. Development
// lineage and all ordinary selective records retain the unconditional denial.
const FNB_TASK = "ES-FNB-ORDER-PRINT-ENHANCEMENT-01";
const FNB_RECORD = "docs/releases/ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json";
const FNB_PRODUCT_PATHS = Object.freeze([
  "app/api/dine-in/sessions/[id]/batches/[batchId]/renotify/route.ts",
  "app/api/dine-in/sessions/[id]/kitchen/menu/route.ts",
  "app/api/dine-in/sessions/[id]/kitchen/report/route.ts",
  "app/api/me/route.ts", "app/api/store/settings/route.ts", "app/components/WorkModeProvider.tsx",
  "app/desktop/dine-in/components/DiningMealBill.tsx", "app/desktop/dine-in/components/DiningProductPicker.tsx",
  "app/desktop/dine-in/page.tsx", "app/management/DiningKitchenSettings.tsx", "app/management/PrintSettingsPanel.tsx",
  "lib/dine-in/commands.ts", "lib/dine-in/i18n.ts", "lib/dine-in/menu-print-draft.ts", "lib/dine-in/ticket-bundle.ts",
  "lib/dine-in/ticket-renderer.ts", "lib/i18n/en.ts", "lib/i18n/km.ts", "lib/i18n/zh.ts", "lib/tablet/queries.ts",
  "prisma/migrations/20261202150000_es_fnb_order_print_enhancement_01/migration.sql", "prisma/schema.prisma",
].sort());
const FNB_SCHEMA = Object.freeze({
  "prisma/schema.prisma": Object.freeze({ status: "M", old: "a018e6aa43f517e02467423475812bf37e315da5faa322b5aa544683cb1da14b", next: "ab67ea654a22661f042c3b0af6d7975f6600c590e6284e27861f7eab8314e01e" }),
  "prisma/migrations/20261202150000_es_fnb_order_print_enhancement_01/migration.sql": Object.freeze({ status: "A", old: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", next: "45ee779129aca7bf3a641609837bd69c03c9522ace1c7b35bc7e352ea98acda7" }),
});

function fnbSchemaPolicy(repoRoot, record, trustedMain, recordBytes) {
  if (record.releaseId !== FNB_TASK || JSON.stringify(record.taskIds) !== JSON.stringify([FNB_TASK])) return null;
  const declaration = record.founderAuthorization?.fnbSchemaAuthorization;
  if (!declaration || declaration.taskId !== FNB_TASK || declaration.status !== "APPROVED" ||
      JSON.stringify(declaration.paths) !== JSON.stringify(FNB_SCHEMA)) return null;
  if (!declaration.productFiles || Array.isArray(declaration.productFiles) || typeof declaration.productFiles !== "object" ||
      JSON.stringify(Object.keys(declaration.productFiles).sort()) !== JSON.stringify(FNB_PRODUCT_PATHS) ||
      Object.values(declaration.productFiles).some((hash) => typeof hash !== "string" || !SHA256.test(hash)) ||
      record.includedSourceCommits.length !== 1) return null;
  // Working-tree or caller-provided records never create authorization.
  const trusted = git(repoRoot, ["show", `${trustedMain}:${FNB_RECORD}`], { encoding: null, allowFailure: true });
  if (trusted.status !== 0 || !Buffer.isBuffer(recordBytes) || !trusted.stdout.equals(recordBytes)) return null;
  return { schema: FNB_SCHEMA, productFiles: declaration.productFiles, productPaths: FNB_PRODUCT_PATHS };
}

const SETTLEMENT_TASK = "ES-FNB-SETTLEMENT-01";
const SETTLEMENT_MIGRATION = "prisma/migrations/20261213090000_es_fnb_settlement_01/migration.sql";

function settlementSchemaPolicy(repoRoot, record, trustedMain, recordBytes) {
  if (record.releaseId !== SETTLEMENT_TASK || JSON.stringify(record.taskIds) !== JSON.stringify([SETTLEMENT_TASK])) return null;
  const registered = git(repoRoot, ["show", `${trustedMain}:docs/change-gates/${SETTLEMENT_TASK}-FINAL-ADMISSION.json`],
    { encoding: null, allowFailure: true });
  const authorized = git(repoRoot, ["show", `${trustedMain}:docs/releases/${SETTLEMENT_TASK}.json`],
    { encoding: null, allowFailure: true });
  if (registered.status !== 0 || authorized.status !== 0 || !authorized.stdout.equals(recordBytes)) return null;
  const admission = JSON.parse(registered.stdout.toString("utf8"));
  const exact = admission.release;
  if (admission.schemaVersion !== 1 || admission.taskId !== SETTLEMENT_TASK || admission.approvedBy !== "Founder" ||
      admission.status !== "ENGINEERING_ADMISSION_APPROVED" || exact.base !== record.baseProductionSha ||
      exact.commit !== record.releaseSha || record.includedSourceCommits.length !== 1 ||
      exact.source !== record.includedSourceCommits[0] || exact.tree !== tree(repoRoot, record.releaseSha)) return null;

  const productPaths = Object.keys(exact.productFiles).sort();
  const schemaPaths = ["prisma/schema.prisma", SETTLEMENT_MIGRATION].sort();
  if (productPaths.length !== 26 ||
      JSON.stringify(productPaths.filter(isForbiddenPath)) !== JSON.stringify(schemaPaths) ||
      JSON.stringify(Object.keys(exact.schema).sort()) !== JSON.stringify(schemaPaths) ||
      exact.schema["prisma/schema.prisma"].status !== "M" || exact.schema[SETTLEMENT_MIGRATION].status !== "A" ||
      Object.values(exact.productFiles).some(hash => !SHA256.test(hash))) return null;
  for (const path of schemaPaths) {
    const entry = exact.schema[path];
    if (!SHA256.test(entry.old) || entry.next !== exact.productFiles[path]) return null;
  }
  return { schema: exact.schema, productFiles: exact.productFiles, productPaths, requireStrictRelease: true };
}

const FLOORPLAN_TASK = "ES-DINE-IN-FLOORPLAN-01";
const FLOORPLAN_MIGRATION = "prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql";

// Same exact admission shape as ES-FNB-SETTLEMENT-01: one Production-based
// source, one cherry-picked release commit, eight product paths of which only
// the schema and the one additive migration are otherwise forbidden.
function floorplanSchemaPolicy(repoRoot, record, trustedMain, recordBytes) {
  if (record.releaseId !== FLOORPLAN_TASK || JSON.stringify(record.taskIds) !== JSON.stringify([FLOORPLAN_TASK])) return null;
  const registered = git(repoRoot, ["show", `${trustedMain}:docs/change-gates/${FLOORPLAN_TASK}-FINAL-ADMISSION.json`],
    { encoding: null, allowFailure: true });
  const authorized = git(repoRoot, ["show", `${trustedMain}:docs/releases/${FLOORPLAN_TASK}.json`],
    { encoding: null, allowFailure: true });
  if (registered.status !== 0 || authorized.status !== 0 || !authorized.stdout.equals(recordBytes)) return null;
  const admission = JSON.parse(registered.stdout.toString("utf8"));
  const exact = admission.release;
  if (admission.schemaVersion !== 1 || admission.taskId !== FLOORPLAN_TASK || admission.approvedBy !== "Founder" ||
      admission.status !== "ENGINEERING_ADMISSION_APPROVED" || !exact || exact.base !== record.baseProductionSha ||
      exact.commit !== record.releaseSha || record.includedSourceCommits.length !== 1 ||
      exact.source !== record.includedSourceCommits[0] || exact.tree !== tree(repoRoot, record.releaseSha)) return null;

  const productPaths = Object.keys(exact.productFiles ?? {}).sort();
  const schemaPaths = ["prisma/schema.prisma", FLOORPLAN_MIGRATION].sort();
  if (productPaths.length !== 8 ||
      JSON.stringify(productPaths.filter(isForbiddenPath)) !== JSON.stringify(schemaPaths) ||
      JSON.stringify(Object.keys(exact.schema ?? {}).sort()) !== JSON.stringify(schemaPaths) ||
      exact.schema["prisma/schema.prisma"].status !== "M" || exact.schema[FLOORPLAN_MIGRATION].status !== "A" ||
      Object.values(exact.productFiles).some(hash => !SHA256.test(hash))) return null;
  for (const path of schemaPaths) {
    const entry = exact.schema[path];
    if (!SHA256.test(entry.old) || entry.next !== exact.productFiles[path]) return null;
  }
  return { schema: exact.schema, productFiles: exact.productFiles, productPaths, requireStrictRelease: true };
}

const RM01_P2_TASK = "ES-RELEASE-MANAGEMENT-01-P2-CLOUD";
const RM01_P2_MIGRATION = "prisma/migrations/20261205120000_es_release_management_01_p2_desktop_device_version/migration.sql";

// Same exact admission shape as ES-DINE-IN-FLOORPLAN-01: one Production-bound
// source, one cherry-picked release commit, eight product paths of which only
// the schema and the one additive nullable-column migration are otherwise
// forbidden. Nothing here authorizes the Production migration or the deploy.
function releaseManagementP2SchemaPolicy(repoRoot, record, trustedMain, recordBytes) {
  if (record.releaseId !== RM01_P2_TASK || JSON.stringify(record.taskIds) !== JSON.stringify([RM01_P2_TASK])) return null;
  const registered = git(repoRoot, ["show", `${trustedMain}:docs/change-gates/${RM01_P2_TASK}-FINAL-ADMISSION.json`],
    { encoding: null, allowFailure: true });
  const authorized = git(repoRoot, ["show", `${trustedMain}:docs/releases/${RM01_P2_TASK}.json`],
    { encoding: null, allowFailure: true });
  if (registered.status !== 0 || authorized.status !== 0 || !authorized.stdout.equals(recordBytes)) return null;
  const admission = JSON.parse(registered.stdout.toString("utf8"));
  const exact = admission.release;
  if (admission.schemaVersion !== 1 || admission.taskId !== RM01_P2_TASK || admission.approvedBy !== "Founder" ||
      admission.status !== "ENGINEERING_ADMISSION_APPROVED" || !exact || exact.base !== record.baseProductionSha ||
      exact.commit !== record.releaseSha || record.includedSourceCommits.length !== 1 ||
      exact.source !== record.includedSourceCommits[0] || exact.tree !== tree(repoRoot, record.releaseSha)) return null;

  const productPaths = Object.keys(exact.productFiles ?? {}).sort();
  const schemaPaths = ["prisma/schema.prisma", RM01_P2_MIGRATION].sort();
  if (productPaths.length !== 8 ||
      JSON.stringify(productPaths.filter(isForbiddenPath)) !== JSON.stringify(schemaPaths) ||
      JSON.stringify(Object.keys(exact.schema ?? {}).sort()) !== JSON.stringify(schemaPaths) ||
      exact.schema["prisma/schema.prisma"].status !== "M" || exact.schema[RM01_P2_MIGRATION].status !== "A" ||
      Object.values(exact.productFiles).some(hash => !SHA256.test(hash))) return null;
  for (const path of schemaPaths) {
    const entry = exact.schema[path];
    if (!SHA256.test(entry.old) || entry.next !== exact.productFiles[path]) return null;
  }
  return { schema: exact.schema, productFiles: exact.productFiles, productPaths, requireStrictRelease: true };
}

function splitNul(buffer) {
  const fields = [];
  let start = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] !== 0) continue;
    fields.push(buffer.subarray(start, index));
    start = index + 1;
  }
  if (start < buffer.length) fields.push(buffer.subarray(start));
  return fields;
}

function decodeUtf8(buffer, code, detail) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
  } catch {
    throw new ProvenanceError(code, detail);
  }
}

function parseRawDiff(repoRoot, parent, commit) {
  // Git does not store rename/copy intent in a commit. Disable similarity-based
  // classification so provenance is always expressed as exact A/M/D paths.
  const result = git(repoRoot, ["diff", "--raw", "-z", "--no-ext-diff", "--no-renames", parent, commit, "--"], { encoding: null });
  const fields = splitNul(result.stdout);
  const entries = [];
  for (let index = 0; index < fields.length;) {
    const header = decodeUtf8(fields[index++], "UNKNOWN_GIT_OBJECT", `unparseable raw diff header for ${commit}`);
    if (!header) continue;
    if (index >= fields.length) {
      throw new ProvenanceError("UNKNOWN_GIT_OBJECT", `missing raw diff path for ${commit}`);
    }
    const rawFilePath = fields[index++];
    const filePath = decodeUtf8(rawFilePath, "NON_UTF8_PATH", `${commit} contains a non-UTF-8 path`);
    const parts = header.slice(1).trim().split(/\s+/);
    if (parts.length < 5 || !filePath) {
      throw new ProvenanceError("UNKNOWN_GIT_OBJECT", `unparseable raw diff for ${commit}`);
    }
    const [oldMode, newMode, oldOid, newOid, status] = parts;
    const statusCode = status[0];
    if (!["A", "M", "D", "T"].includes(statusCode)) {
      throw new ProvenanceError("UNSUPPORTED_DIFF_STATUS", `${commit} contains unsupported status ${statusCode} for ${filePath}`);
    }
    entries.push({
      oldMode,
      newMode,
      oldOid,
      newOid,
      statusCode,
      filePath,
      destinationPath: filePath,
      pathBytes: rawFilePath.toString("hex"),
    });
  }
  return entries;
}

function isNonTextBlob(buffer) {
  if (buffer.includes(0)) return true;
  try {
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
    return false;
  } catch {
    return true;
  }
}

function fingerprintCommitWithPolicy(repoRoot, commit, policy = null) {
  const commitSha = resolveCommit(repoRoot, commit);
  const commitParents = parents(repoRoot, commitSha);
  if (commitParents.length !== 1) {
    throw new ProvenanceError("MERGE_COMMIT", `${commitSha} is not a single-parent commit`);
  }
  const parent = commitParents[0];
  const rawEntries = parseRawDiff(repoRoot, parent, commitSha);
  const entries = rawEntries.map((entry) => {
    const paths = [entry.filePath, entry.destinationPath];
    const forbidden = paths.find(isForbiddenPath);
    if (forbidden && (!policy || !Object.hasOwn(policy, forbidden))) {
      throw new ProvenanceError("SCHEMA_OR_MIGRATION", `${commitSha} touches ${forbidden}`);
    }
    if (
      entry.statusCode === "T" ||
      (entry.oldMode !== "000000" && entry.newMode !== "000000" && entry.oldMode !== entry.newMode)
    ) {
      throw new ProvenanceError("MODE_CHANGE", `${commitSha} changes file mode for ${entry.destinationPath}`);
    }
    if (entry.oldMode === "160000" || entry.newMode === "160000") {
      throw new ProvenanceError("SUBMODULE", `${commitSha} touches a submodule`);
    }
    const oldBytes = blobBytes(repoRoot, entry.oldOid);
    const newBytes = blobBytes(repoRoot, entry.newOid);
    if (forbidden && (entry.statusCode !== policy[forbidden].status ||
        sha256(oldBytes) !== policy[forbidden].old || sha256(newBytes) !== policy[forbidden].next)) {
      throw new ProvenanceError("SCHEMA_OR_MIGRATION", `${commitSha} touches ${forbidden}`);
    }
    // Inspect immutable blob bytes directly. Git diff attributes can override
    // presentation-level binary classification, so they are not authoritative.
    if (isNonTextBlob(oldBytes) || isNonTextBlob(newBytes)) {
      throw new ProvenanceError("BINARY_FILE", `${commitSha} touches non-text blob ${entry.destinationPath}`);
    }
    return {
      path: entry.destinationPath,
      pathBytes: entry.pathBytes,
      status: entry.statusCode,
      oldMode: entry.oldMode,
      newMode: entry.newMode,
      oldBytes: oldBytes.length,
      newBytes: newBytes.length,
      oldSha256: sha256(oldBytes),
      newSha256: sha256(newBytes),
    };
  }).sort((left, right) => left.pathBytes.localeCompare(right.pathBytes));
  const canonical = JSON.stringify(entries);
  return {
    commit: commitSha,
    parent,
    entries,
    fingerprint: sha256(Buffer.from(canonical, "utf8")),
  };
}

export function fingerprintCommit(repoRoot, commit) {
  return fingerprintCommitWithPolicy(repoRoot, commit);
}


// Source ordering rule for a projected Production line.
// Two mapped sources may stand in one of three relations:
//   ordered      - the earlier Production commit's source is an ancestor of the later one: accepted (V1 rule).
//   reversed     - the later source is an ancestor of the earlier one: a dependency-order error, rejected.
//   independent  - neither is an ancestor of the other (parallel lines from trusted main): accepted only when
//                  their fingerprint path sets are disjoint. Same-path overlap between independent sources is
//                  usually caught earlier as a pre-image FINGERPRINT_MISMATCH; this check rejects the residual
//                  case where the later source's old blob happens to equal the earlier source's new blob.
// Path disjointness is a Git/content fact only. It is not evidence of business or semantic independence; that
// remains the job of the candidate tree's build/tests and the independent review (governance §5).
// The check is pairwise over every earlier source, so transitive mixes of ordered and independent sources are covered.
function assertSourceOrder(repoRoot, sources) {
  for (let index = 1; index < sources.length; index += 1) {
    const later = sources[index];
    for (let earlier = 0; earlier < index; earlier += 1) {
      const prior = sources[earlier];
      if (isAncestor(repoRoot, prior.commit, later.commit)) continue;
      if (isAncestor(repoRoot, later.commit, prior.commit)) {
        throw new ProvenanceError("SOURCE_ORDER_MISMATCH", `${later.commit} is an ancestor of ${prior.commit} but is applied after it`);
      }
      const overlap = later.paths.filter((filePath) => prior.paths.includes(filePath));
      if (overlap.length > 0) {
        throw new ProvenanceError("INDEPENDENT_SOURCE_PATH_OVERLAP", `independent sources ${prior.commit} and ${later.commit} both touch ${overlap.slice(0, 5).join(", ")}`);
      }
    }
  }
}

function cherryPickSources(repoRoot, commit) {
  const message = gitText(repoRoot, ["show", "-s", "--format=%B", commit]);
  const matches = [...message.matchAll(CHERRY_PICK_RE)].map((match) => match[1]);
  return [...new Set(matches)];
}

function linearDelta(repoRoot, base, tip) {
  if (!isAncestor(repoRoot, base, tip)) {
    throw new ProvenanceError("RELEASE_BASE_NOT_ANCESTOR", `${base} is not an ancestor of ${tip}`);
  }
  const commits = gitText(repoRoot, ["rev-list", "--reverse", "--ancestry-path", `${base}..${tip}`])
    .trim().split(/\s+/).filter(Boolean);
  let previous = base;
  for (const commit of commits) {
    const commitParents = parents(repoRoot, commit);
    if (commitParents.length !== 1 || commitParents[0] !== previous) {
      throw new ProvenanceError("RELEASE_NOT_LINEAR", `${tip} contains a merge or non-linear release delta at ${commit}`);
    }
    previous = commit;
  }
  return commits;
}

function zeroContentMerge(repoRoot, commit) {
  const commitParents = parents(repoRoot, commit);
  if (commitParents.length < 2) return false;
  const commitTree = tree(repoRoot, commit);
  return commitParents.some((parent) => tree(repoRoot, parent) === commitTree);
}

function productionOnlyCommits(repoRoot, productionSha, mainSha) {
  return gitText(repoRoot, ["rev-list", "--reverse", `${mainSha}..${productionSha}`])
    .trim().split(/\s+/).filter(Boolean);
}

export function validateContentSubset(repoRoot, productionRef, mainRef) {
  const productionSha = resolveCommit(repoRoot, productionRef);
  const mainSha = resolveCommit(repoRoot, mainRef);
  const productionCommits = productionOnlyCommits(repoRoot, productionSha, mainSha);
  if (productionCommits.length === 0) {
    throw new ProvenanceError("NO_PRODUCTION_ONLY_COMMITS", "no production-only commits were found");
  }
  const mappings = [];
  for (const productionCommit of productionCommits) {
    const commitParents = parents(repoRoot, productionCommit);
    if (commitParents.length > 1) {
      if (zeroContentMerge(repoRoot, productionCommit)) continue;
      throw new ProvenanceError("MERGE_COMMIT", `${productionCommit} is a non-zero-content merge commit`);
    }
    const sources = cherryPickSources(repoRoot, productionCommit);
    if (sources.length !== 1) {
      throw new ProvenanceError("SOURCE_MAPPING_UNKNOWN", `${productionCommit} has no unique -x source mapping`);
    }
    const sourceCommit = sources[0];
    if (!isAncestor(repoRoot, sourceCommit, mainSha)) {
      throw new ProvenanceError("SOURCE_NON_ANCESTOR", `${sourceCommit} is not an ancestor of ${mainSha}`);
    }
    const sourceFingerprint = fingerprintCommit(repoRoot, sourceCommit);
    const productionFingerprint = fingerprintCommit(repoRoot, productionCommit);
    if (sourceFingerprint.fingerprint !== productionFingerprint.fingerprint) {
      throw new ProvenanceError("FINGERPRINT_MISMATCH", `${productionCommit} does not match source ${sourceCommit}`);
    }
    mappings.push({ productionCommit, sourceCommit, fingerprint: sourceFingerprint.fingerprint, paths: sourceFingerprint.entries.map((entry) => entry.path) });
  }
  assertSourceOrder(repoRoot, mappings.map((mapping) => ({ commit: mapping.sourceCommit, paths: mapping.paths })));
  return { productionSha, mainSha, mappings };
}

function requireFullSha(value, field) {
  if (typeof value !== "string" || !FULL_SHA.test(value)) {
    throw new ProvenanceError("INVALID_RECORD", `${field} must be a full commit SHA`);
  }
}

function requireString(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new ProvenanceError("INVALID_RECORD", `${field} is required`);
  }
}

function validateRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new ProvenanceError("INVALID_RECORD", "record must be an object");
  }
  for (const field of ["releaseId", "baseProductionSha", "sourceMainSha", "releaseSha", "founderAuthorization"]) {
    if (!(field in record)) throw new ProvenanceError("INVALID_RECORD", `missing ${field}`);
  }
  requireString(record.releaseId, "releaseId");
  if (!Array.isArray(record.taskIds) || record.taskIds.length === 0 || record.taskIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new ProvenanceError("INVALID_RECORD", "taskIds must be a non-empty string array");
  }
  requireFullSha(record.baseProductionSha, "baseProductionSha");
  requireFullSha(record.sourceMainSha, "sourceMainSha");
  requireFullSha(record.releaseSha, "releaseSha");
  if (!Array.isArray(record.includedSourceCommits) || record.includedSourceCommits.length === 0) {
    throw new ProvenanceError("INVALID_RECORD", "includedSourceCommits must be non-empty");
  }
  if (new Set(record.includedSourceCommits).size !== record.includedSourceCommits.length) {
    throw new ProvenanceError("INVALID_RECORD", "includedSourceCommits must be unique");
  }
  record.includedSourceCommits.forEach((commit, index) => requireFullSha(commit, `includedSourceCommits[${index}]`));
  const authorization = record.founderAuthorization;
  if (!authorization || typeof authorization !== "object" || Array.isArray(authorization)) {
    throw new ProvenanceError("INVALID_RECORD", "founderAuthorization must be an object");
  }
  if (authorization.approvedBy !== "Founder" || authorization.status !== "APPROVED") {
    throw new ProvenanceError("AUTHORIZATION_MISSING", "founderAuthorization must be Founder/APPROVED");
  }
  requireString(authorization.authorizationId, "founderAuthorization.authorizationId");
  requireString(authorization.approvedAt, "founderAuthorization.approvedAt");
  if (JSON.stringify(authorization.includedSourceCommits) !== JSON.stringify(record.includedSourceCommits)) {
    throw new ProvenanceError("AUTHORIZATION_SCOPE_MISMATCH", "Founder authorization does not exactly cover includedSourceCommits");
  }
  for (const field of ["deploymentId", "productionSha"]) {
    if (!(field in record)) throw new ProvenanceError("INVALID_RECORD", `missing ${field}`);
    if (field === "productionSha" && record[field] !== "PENDING") requireFullSha(record[field], field);
  }
  if ((record.deploymentId === "PENDING") !== (record.productionSha === "PENDING")) {
    throw new ProvenanceError("INVALID_RECORD", "deploymentId and productionSha must both be PENDING or both be resolved");
  }
  if (record.deploymentId !== "PENDING") requireString(record.deploymentId, "deploymentId");
  return record;
}

export function validateSelectiveRelease(repoRoot, recordPath, productionRef, trustedRef, releaseRef = null) {
  let record;
  let recordBytes;
  try {
    recordBytes = fs.readFileSync(recordPath);
    record = JSON.parse(recordBytes.toString("utf8"));
  } catch (error) {
    throw new ProvenanceError("INVALID_RECORD", `cannot read record: ${error.message}`);
  }
  validateRecord(record);
  const authoritativeProduction = resolveCommit(repoRoot, productionRef);
  const trustedMain = resolveCommit(repoRoot, trustedRef);
  const schemaPolicy = trustedRef === "origin/main"
    ? fnbSchemaPolicy(repoRoot, record, trustedMain, recordBytes) ?? settlementSchemaPolicy(repoRoot, record, trustedMain, recordBytes) ??
      floorplanSchemaPolicy(repoRoot, record, trustedMain, recordBytes) ??
      releaseManagementP2SchemaPolicy(repoRoot, record, trustedMain, recordBytes)
    : null;
  const schemaTasks = [FNB_TASK, SETTLEMENT_TASK, FLOORPLAN_TASK, RM01_P2_TASK];
  if (schemaTasks.some(task => record.releaseId === task || record.taskIds.includes(task)) && !schemaPolicy) {
    throw new ProvenanceError("AUTHORIZATION_SCOPE_MISMATCH", "FNB release requires the complete trusted exact authorization");
  }
  const releaseSha = resolveCommit(repoRoot, record.releaseSha);
  if (record.baseProductionSha !== authoritativeProduction) {
    throw new ProvenanceError("PRODUCTION_BASE_MISMATCH", `record base ${record.baseProductionSha} does not equal authoritative Production ${authoritativeProduction}`);
  }
  if (releaseRef && resolveCommit(repoRoot, releaseRef) !== releaseSha) {
    throw new ProvenanceError("RELEASE_REF_MISMATCH", "release ref does not point to record.releaseSha");
  }
  if (!isAncestor(repoRoot, record.sourceMainSha, trustedMain)) {
    throw new ProvenanceError("SOURCE_MAIN_NOT_TRUSTED", "sourceMainSha is not in trusted main lineage");
  }
  if (record.productionSha !== "PENDING" && record.productionSha !== releaseSha) {
    throw new ProvenanceError("DEPLOYMENT_SHA_MISMATCH", "post-deploy productionSha must equal releaseSha");
  }
  const releaseCommits = linearDelta(repoRoot, authoritativeProduction, releaseSha);
  if (releaseCommits.length !== record.includedSourceCommits.length) {
    throw new ProvenanceError("RELEASE_DELTA_MISMATCH", "release delta count does not equal included source commit count");
  }
  const mappings = [];
  const fnbEntries = [];
  for (let index = 0; index < releaseCommits.length; index += 1) {
    const releaseCommit = releaseCommits[index];
    const sources = cherryPickSources(repoRoot, releaseCommit);
    if (sources.length !== 1 || sources[0] !== record.includedSourceCommits[index]) {
      throw new ProvenanceError("SOURCE_MAPPING_MISMATCH", `${releaseCommit} mapping/order does not match includedSourceCommits[${index}]`);
    }
    const sourceCommit = sources[0];
    if (!isAncestor(repoRoot, sourceCommit, record.sourceMainSha)) {
      throw new ProvenanceError("SOURCE_NON_ANCESTOR", `${sourceCommit} is not an ancestor of sourceMainSha`);
    }
    const sourceParents = parents(repoRoot, sourceCommit);
    if (sourceParents.length !== 1) throw new ProvenanceError("MERGE_COMMIT", `${sourceCommit} is a merge commit`);
    const sourceFingerprint = fingerprintCommitWithPolicy(repoRoot, sourceCommit, schemaPolicy?.schema);
    const releaseFingerprint = fingerprintCommitWithPolicy(repoRoot, releaseCommit, schemaPolicy?.schema);
    if (sourceFingerprint.fingerprint !== releaseFingerprint.fingerprint) {
      throw new ProvenanceError("FINGERPRINT_MISMATCH", `${releaseCommit} does not match ${sourceCommit}`);
    }
    mappings.push({ releaseCommit, sourceCommit, fingerprint: sourceFingerprint.fingerprint, paths: sourceFingerprint.entries.map((entry) => entry.path) });
    if (schemaPolicy) fnbEntries.push(...sourceFingerprint.entries);
  }
  assertSourceOrder(repoRoot, mappings.map((mapping) => ({ commit: mapping.sourceCommit, paths: mapping.paths })));
  // Mirror the closure gate (scripts/check-release-lineage.sh) with the candidate standing in for
  // Production: STRICT first (candidate already in trusted main, e.g. a re-validated record after
  // reconciliation), otherwise the CONTENT_SUBSET proof over the whole projected line. A release can
  // then never be admitted and later fail to close for a reason this validator could have seen.
  // The narrowly bound FNB schema exception is not expressible in validateContentSubset, so that
  // single historical record keeps the V1 behaviour and is not simulated.
  if (schemaPolicy?.requireStrictRelease && !isAncestor(repoRoot, releaseSha, trustedMain)) {
    throw new ProvenanceError("LINEAGE_AFTER_RELEASE_STRICT_REQUIRED", "the exact settlement release must be reconciled into trusted main before deployment");
  }
  if (!schemaPolicy && !isAncestor(repoRoot, releaseSha, trustedMain)) {
    try {
      validateContentSubset(repoRoot, releaseSha, trustedMain);
    } catch (error) {
      throw new ProvenanceError(`LINEAGE_AFTER_RELEASE_${error.code || "UNKNOWN"}`, `post-release lineage would fail: ${error.message}`);
    }
  }
  const selectedPaths = new Set(mappings.flatMap((mapping) => fingerprintCommitWithPolicy(repoRoot, mapping.sourceCommit, schemaPolicy?.schema).entries.map((entry) => entry.path)));
  if (schemaPolicy && (JSON.stringify([...selectedPaths].sort()) !== JSON.stringify(schemaPolicy.productPaths) ||
      fnbEntries.length !== schemaPolicy.productPaths.length || fnbEntries.some((entry) => entry.status === "D" ||
        entry.newSha256 !== schemaPolicy.productFiles[entry.path]))) {
    throw new ProvenanceError("AUTHORIZATION_SCOPE_MISMATCH", "FNB release requires its exact authorized product paths and content");
  }
  const overlaps = [];
  for (const filePath of selectedPaths) {
    const commits = gitText(repoRoot, ["rev-list", "--no-merges", record.sourceMainSha, "--", filePath]).trim().split(/\s+/).filter(Boolean);
    for (const commit of commits) {
      if (!record.includedSourceCommits.includes(commit)) overlaps.push(`${commit}:${filePath}`);
    }
  }
  return { record, authoritativeProduction, trustedMain, releaseSha, mappings, overlaps: [...new Set(overlaps)].slice(0, 50) };
}

export function validateNormalRelease(repoRoot, releaseBaseRef, approvedMainRef, resultRef) {
  const releaseBase = resolveCommit(repoRoot, releaseBaseRef);
  const approvedMain = resolveCommit(repoRoot, approvedMainRef);
  const result = resolveCommit(repoRoot, resultRef);
  if (!isAncestor(repoRoot, releaseBase, result)) throw new ProvenanceError("RELEASE_BASE_NOT_ANCESTOR", "release base is not an ancestor of result");
  if (!isAncestor(repoRoot, approvedMain, result)) throw new ProvenanceError("APPROVED_MAIN_NOT_ANCESTOR", "approved main is not an ancestor of result");
  const resultParents = parents(repoRoot, result);
  if (resultParents.length !== 2 || !resultParents.includes(releaseBase) || !resultParents.includes(approvedMain)) {
    throw new ProvenanceError("NORMAL_RELEASE_SHAPE", "result must be a two-parent merge of release base and approved main");
  }
  if (tree(repoRoot, result) !== tree(repoRoot, approvedMain)) {
    throw new ProvenanceError("TREE_MISMATCH", "normal release result tree differs from approved main tree");
  }
  return { releaseBase, approvedMain, result };
}

function parseOption(args, name, required = true) {
  const index = args.indexOf(name);
  if (index === -1) {
    if (required) throw new ProvenanceError("CLI", `${name} is required`);
    return null;
  }
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new ProvenanceError("CLI", `${name} requires a value`);
  return value;
}

function printError(error) {
  console.error(`REASON: ${error.code || "UNKNOWN"}`);
  console.error(`DETAIL: ${error.message}`);
}

export function runCli(argv = process.argv.slice(2)) {
  const mode = argv[0];
  const repoRoot = process.cwd();
  try {
    if (mode === "content-subset") {
      const production = parseOption(argv, "--production");
      const main = parseOption(argv, "--main");
      const result = validateContentSubset(repoRoot, production, main);
      console.log("CONTENT_SUBSET: PASS");
      console.log(`MAPPINGS: ${result.mappings.map((mapping) => `${mapping.productionCommit}->${mapping.sourceCommit}`).join(",")}`);
      process.exitCode = 0;
      return;
    }
    if (mode === "selective") {
      const record = parseOption(argv, "--record");
      const production = parseOption(argv, "--production");
      const trusted = parseOption(argv, "--trusted-ref", false) || "origin/main";
      const releaseRef = parseOption(argv, "--release-ref", false);
      const result = validateSelectiveRelease(repoRoot, record, production, trusted, releaseRef);
      console.log("AUTHORIZED_SELECTIVE_RELEASE: PASS");
      console.log(`Production SHA: ${result.authoritativeProduction}`);
      console.log(`Trusted main: ${result.trustedMain}`);
      console.log(`Release SHA: ${result.releaseSha}`);
      console.log(`Included mappings: ${result.mappings.map((mapping) => `${mapping.sourceCommit}->${mapping.releaseCommit}`).join(",")}`);
      console.log(`INFORMATIONAL OVERLAP REPORT: ${result.overlaps.length ? result.overlaps.join(",") : "NONE"}`);
      process.exitCode = 0;
      return;
    }
    if (mode === "normal") {
      const releaseBase = parseOption(argv, "--release-base");
      const approvedMain = parseOption(argv, "--approved-main");
      const resultRef = parseOption(argv, "--result");
      const result = validateNormalRelease(repoRoot, releaseBase, approvedMain, resultRef);
      console.log("NORMAL_RELEASE_TREE_EQUALITY: PASS");
      console.log(`Release base: ${result.releaseBase}`);
      console.log(`Approved main: ${result.approvedMain}`);
      console.log(`Result: ${result.result}`);
      process.exitCode = 0;
      return;
    }
    throw new ProvenanceError("CLI", "mode must be content-subset, selective, or normal");
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runCli();
