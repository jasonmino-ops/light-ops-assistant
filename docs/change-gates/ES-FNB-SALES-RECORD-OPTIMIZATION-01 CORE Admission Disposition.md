# ES-FNB-SALES-RECORD-OPTIMIZATION-01 CORE Admission Disposition

## Founder 精确签认

Founder 在本任务签认候选 `ca31e94c68e2c25a358196ab2b24ccf53c41e6b0`，签认材料 SHA-256 为 `203f4e5e8dffc718e7cc100643fcd01f75b575afcd6174ab41902429221e3792`。签认于 `2026-12-12T01:27:38Z` 记入本记录。裁决保持 L2，原 A/B/C 联合授权继续有效。以下签认范围逐字保留。

> 签认范围仅限报告所述票头修正的一条文件哈希及本任务两项冻结后继关系。

## 登记范围与实际判定

- 唯一文件摘要变化是 `app/components/OrderDetailSheet.tsx` 从 `e36ae1fd816fcd290d621ab48a6d111279376e6a878af7733f0babea6986d994` 更新至 `5d3ed5630410490000a5f2837bc5b57697c0d4500784e84f10619bbaceead4ca`。原 14 条路径、授权分支及原登记历史保留。
- 本次冻结关系只涵盖 Records 与 Cashier 的精确候选字节。两项原始 CORE 结果为 0/2，RAW FAIL / BLOCKED。两套基线在同一后继查询处已失败。Records 后续固定摘要断言没有执行，其候选摘要已知与旧摘要不同。
- 始终执行原冻结断言与平台必需检查。现有 CORE Admission Disposition 记录限域事实和签认。它只供本任务的后续非部署候选核验使用。后续正式验收、业务合并、release ref、Preview、Production、数据库、设备和实体 FIELD 各自受现行授权约束。
- 登记以本文件与更新后的现有 ACTIVE 记录同次进入可信 main 为生效条件。任何治理层续接均须证明 14 条产品字节保持精确一致。候选产品字节、相关守卫及断言、生产父版本或失败边界变化均须重新核验。封存材料的待签状态字符保留以便核对原始字节。
- 租户权限、正常收银、打印执行、Runtime Owner 与防重机制仍使用原有保护。隔离票面回归为 6/6。无实体打印或生产写入。

## Founder 签认材料原始 UTF-8 字节

```json
{
  "documentKind": "ES-ENG-001_CANDIDATE_SPECIFIC_FROZEN_SUCCESSOR_SIGNING_PAYLOAD",
  "taskId": "ES-FNB-SALES-RECORD-OPTIMIZATION-01",
  "risk": "L2",
  "status": "PENDING_FOUNDER_NOT_ACTIVE",
  "trustedMain": "7523b8fc4178842cf176371acc8c45b9f65b525f",
  "productionParent": "52eeb8e54017af8fd4ad81c5c8f76c98fb8d5800",
  "currentAuthorizedCandidate": "11c3d0ee18ec71496dd25591529d40d0db3acd47",
  "proposedVerificationCommit": "ca31e94c68e2c25a358196ab2b24ccf53c41e6b0",
  "proposedVerificationTree": "7107b89f84750b81c8c44524c9d5c52185b3fbb6",
  "currentActiveRecord": {
    "path": "docs/change-gates/exceptions/ES-FNB-SALES-RECORD-OPTIMIZATION-01.json",
    "sha256": "72cba75dc41f00525928847aae92aa81face967c8c3417cfd13efcbb2678c309",
    "status": "ACTIVE"
  },
  "exactScopeDelta": {
    "parentProduct": "11c3d0ee18ec71496dd25591529d40d0db3acd47",
    "proposedProductTree": "7107b89f84750b81c8c44524c9d5c52185b3fbb6",
    "path": "app/components/OrderDetailSheet.tsx",
    "previousSha256": "e36ae1fd816fcd290d621ab48a6d111279376e6a878af7733f0babea6986d994",
    "proposedSha256": "5d3ed5630410490000a5f2837bc5b57697c0d4500784e84f10619bbaceead4ca",
    "patchSha256": "1448d7f608ed00b1cd17e1a168e79d16548c3853ca56fdc0978ea6e4688f7974"
  },
  "proposedProductPathSha256": {
    "app/api/orders/[orderNo]/route.ts": "9928f724d14837cc79d282440b6963e6a54fb258ea8256923cea5bea5f86e848",
    "app/api/records/route.ts": "70f9951f61e0890f608b9ea5303d15b7e4ac3207f7e6c2f54e5d096f48d6ac0d",
    "app/api/summary/route.ts": "247ae371c7d8c998ada7cd54d4fb04a8dcc4498f779ca7b5a747b430d48ce27d",
    "app/cashier/page.tsx": "679e435c28d7af1777b55325a6517c19ab08cf8b986cad9b10a7146c0e5675c6",
    "app/components/OrderDetailSheet.tsx": "5d3ed5630410490000a5f2837bc5b57697c0d4500784e84f10619bbaceead4ca",
    "app/records/page.tsx": "07df76716f33473e5e616b8455dc688a1ad5aa50629ddc8238dd70a67e543a2f",
    "lib/dine-in/history.ts": "8b503be6fb1f8e9677c8779949d823dee0b4f0a322a046aa00ca51381caacc4c",
    "lib/es-tray-relay/device-order-detail.ts": "447300116313209ab644fe224b2d8b855ae7ed8ec6784640e92abf6b1ab7b3d2",
    "lib/i18n/en.ts": "042cec098569f54ab1cbfb0d1d42ad0e50288e9abdcea4d894f4371081f05734",
    "lib/i18n/km.ts": "93fae81c9aab4013b7617a526e783d5117735bd5bae4a3d2a77cd682ec1c3e09",
    "lib/i18n/zh.ts": "e8404c995b4fc17ee39689ac9dd2e24e5bf7c042fb44b870c2bf9f64a4edb799",
    "lib/payment-breakdown.ts": "ef4997b026b530f336eb04054cd981a4b126c3d96cbde0d31142cb4118c4aebb",
    "lib/records-display.ts": "b03ec03d5697ca1cd4e38525fd12abb3a59a58ededd0449bd132c161a43c5e67",
    "tests/dine-in-m1-db.test.ts": "f678cee6ae501eef3a2a979f97bca12aecd230251b9c7c82177b61e46cdab697"
  },
  "frozenProductRelationships": [
    {
      "path": "app/records/page.tsx",
      "main": "ea5d384ef42d51668e4641a2f6be5e0dfd17f0a8c6f407f420bc9390b9ed664a",
      "production": "ea5d384ef42d51668e4641a2f6be5e0dfd17f0a8c6f407f420bc9390b9ed664a",
      "sealed": "07df76716f33473e5e616b8455dc688a1ad5aa50629ddc8238dd70a67e543a2f"
    },
    {
      "path": "app/cashier/page.tsx",
      "main": "a2a73545f853e43aeb271534859685c80fc115cdd39d62c5da940fdd4bea7f7a",
      "production": "a6439bb8b6dc6842da61e963cc0d0a1f7703dd2051ed739b2fc728db3498e81b",
      "sealed": "679e435c28d7af1777b55325a6517c19ab08cf8b986cad9b10a7146c0e5675c6"
    }
  ],
  "existingAssertionsAndReaders": {
    "tests/v3-reprint-recovery.test.ts": "1dd590ea41b5cd1327945e0b8c0cd0980f615390baf63274b2cbc3f072ad1146",
    "tests/es-tray-device-print-contract.test.ts": "8a492a3e8640687ea3360bd4cca90fc3b8132956377bbe6c0706bf62fc572374",
    "tests/support/lf01a-print-frozen-successor.cjs": "d10506099160c250101ee71bda5af4dfaa1868e0fba4520e4c03333e9697b133",
    "scripts/governance/es-resource-efficiency-01-frozen-successor.cjs": "9fedfb4984a164b1631266ce5a9f1aa6480a3788794dda6214a3782668764d9a",
    "app/components/ShiftReportPrint.tsx": "29e62ad401e0019b09a142ab1f7fdbf186097053a0c15d8dad22573474ccaeae",
    "docs/change-gates/gate-config.json": "87fd143aed59c6dc0ca16c460818326d02112eec3affe88466b0ebeee1c9de58",
    "scripts/guards/check-change-scope.js": "2f47041bd33d968512ef52726c15756bfc6ebcaedb50a885bc5140658d5e8f9b"
  },
  "rawCore": {
    "executedFiles": 2,
    "passedFiles": 0,
    "failedFiles": 2,
    "status": "RAW_FAIL_BLOCKED",
    "reachedFailure": "merged shift report freeze successor does not match the checkout",
    "causality": "The prior lookup also fails on the trusted main and Production baselines. The task changes Cashier and Records file bytes. The Records fixed-digest assertion is not reached, and its old digest is known to differ from the proposed file."
  },
  "requestedEffect": "Record the exact one-file receipt status correction and these two task-specific frozen relationships through the existing CORE Admission Disposition path while preserving all original validators. Allow isolated verification and non-deploying candidate preparation after the updated exact-path registration is trusted.",
  "authorityAfterSignature": "Exact path digest update and bounded frozen-successor evidence require formal trusted-main registration. Preserve all raw failures and mandatory checks. Findings outside these reached failures, code/hash/ref/tree drift, or a changed production parent require reassessment. A governance-only rebind requires proof of product byte equality.",
  "excludes": [
    "changes to original frozen assertions, readers, algorithms, or Scope Guard",
    "machine CORE PASS or bypass of required checks",
    "business main merge",
    "release-ref mutation",
    "Preview or Production deployment",
    "production data/migration/Windows Runtime changes",
    "real orders, physical output, or FIELD approval"
  ],
  "evidence": {
    "evidence/front-original-db-fixture.log": {
      "sha256": "b40ef283f5880d4fd71b0f4b451c47f267ab122b4a6ef27c97be7669e6739557",
      "result": "5/6. Earliest void ticket status defect"
    },
    "evidence/front-corrected-db-fixture.log": {
      "sha256": "fbde8f5450298dfb6fc8bb504b0c8206088e853367b7df3ed0094ef3564e70a4",
      "result": "6/6. Historical FRONT HTML amount and exact dish lines, safe retry and rejection"
    },
    "evidence/front-earliest-void-db.log": {
      "sha256": "6ce927f80abc0de146a76787826c34008b70b1c1b7287027393b593be56896a6",
      "result": "Actual isolated account and device API read, 143.50; void first item"
    },
    "evidence/front-build.log": {
      "sha256": "c160cf7b075e3c1f7d8114fada98a5f67edb708dbcb1e46bc13a9ed68b53e9d5",
      "result": "Build PASS on corrected product bytes"
    },
    "evidence/freeze-owner-dedup.log": {
      "sha256": "1431f67a74ddfac70fdfeb1defe818bfcf5912323ec2892a258a42b8e359772c",
      "result": "92 PASS, zero failures, one dedicated fixture skipped"
    },
    "evidence/freeze-desktop-runtime.log": {
      "sha256": "3b07ae3152f596bf28e96c49cce41d6530af7e265f58753534633e8418190128",
      "result": "22/22"
    },
    "evidence/freeze-device-db.log": {
      "sha256": "053bb9d1387ee910850f8e191952919ef75f2bc61b55de79b39dd509d6f90707",
      "result": "28/28"
    },
    "evidence/freeze-cashier-write.log": {
      "sha256": "4256e4d48e0b860da9fcae054054061d517599fcbbc92eb117f58b30ee30d437",
      "result": "PASS"
    },
    "evidence/freeze-dining-settlement.log": {
      "sha256": "6e3175c41a04402ac79e3e55310b71500323163c9f27571fe7f441fb1d5261db",
      "result": "4/4"
    },
    "evidence/front-proposed-raw-core.log": {
      "sha256": "0b0ef3746f47e623af4676cfb5353659b93ac892f10b8492a4d6f6c1752b1fcf",
      "result": "0/2 RAW FAIL BLOCKED"
    },
    "evidence/readiness-core-baseline-2da482f.log": {
      "sha256": "7951f1f6a1877b880e228fe76d3d467d8065dea25b59911b5814c701df765cb3",
      "result": "0/2 RAW FAIL BLOCKED"
    },
    "evidence/readiness-core-production-52eeb8e5.log": {
      "sha256": "a5c42df2bdb1c63c6b37688e2f72c74076a0ea3e6f4118127dbde285b28ed3e8",
      "result": "0/2 RAW FAIL BLOCKED"
    },
    "evidence/candidate-print-core.log": {
      "sha256": "da67ea6b2838c8a85664a2e7d851130fa479f2132abd8da2e75a8654dcb519cb",
      "result": "0/2 RAW FAIL BLOCKED"
    }
  }
}
```

## Founder 最终工程收口裁决下的发布限定处置

Founder 就 `ES-FNB-SALES-RECORD-OPTIMIZATION-01` 裁决维持 L2，并明确允许「按照现有治理机制登记本次发布限定的既有失败例外」。该例外只覆盖发布候选 `0072b20b40d091ae3933dcd0a46690a5a05052ec`、其 Production 父提交 `52eeb8e54017af8fd4ad81c5c8f76c98fb8d5800`，以及本节引用的实际失败和证据。投影源 `be18576d7aad89f5827829b12f4c05c2c21444d7` 由 PR #184 纳入可信 main `39acea9a17f54e46191130b56b3567cd99e60c89`。`git merge-base --is-ancestor` 已证明该源的祖先关系。发布候选保留唯一的 Production 父提交。发布候选与该源具有相同的 Git tree，并通过已登记源映射取得 `CONTENT_SUBSET PASS`。待放行事项为独立 Production 授权及适用的门店现场验收。

原 CORE 运行结果保留 RAW FAIL / BLOCKED。生产对照在同一完整 111 项清单下执行，106 通过、5 失败；候选 108 通过、3 失败；两边均零跳过、零未执行测试文件。生产对照的两项额外设备打印和 V3 历史补打冻结失败在候选通过。Runner 原 `NOT_IN_ACTIVE_BASELINE` 分类保留。两次运行各自记录的 `recoveredFailures=1` 基于仓库既有 KTF 输入。此处的两项恢复来自同一 111 项清单下 Production 对照与候选的直接比较。以下三个达到的失败点经逐项基线复现、输入与输出核对。本处置只认可这些具体失败与对应证据。

| 测试 | 生产与候选的同一断言 | 原因 |
| --- | --- | --- |
| `tests/cashier-realtime-integration.test.ts` | 原 checkout route 的直接通知计数 0/1 | 已迁移的 post-commit 通知在 `cloud-deferred-http.ts` 共享适配器。实际 checkout、通知适配器及网关文件逐字节一致。 |
| `tests/dine-in-m1-contract.test.ts` | 堂食 API handler 清单 12/11 | 堂食 API 路径与实装字节一致。旧枚举数量与已上线目录不一致。 |
| `tests/tablet-order-document.test.ts` | 历史 cart-key／桥接源码计数 10/8 | Tablet 与 Desktop 源码一致。前版候选新增的 manifest 断言已在精确投影补丁中收口。原全量失败留存。最终版本与生产对照的 manifest 用例均通过。新增的 import 和前一个 manifest 用例使源字节相同的 cart-key 断言从第 42 行移至第 55 行。 |

Build、独立 Claude 增量复审、收银实时通知网关专项和有效的正常收银写入、堂食、设备打印、FRONT 补打回归均有证据。隔离数据库共 34 项通过，含餐饮 32、收银安全和设备运行时两份测试文件。测试中打印执行/请求身份、防重复、付款与桌台历史联系保留。旧断言失败后未到达的语句仍未执行。真实设备现场结果留待获批验收。

机器可读证据 `docs/change-gates/evidence/ES-FNB-SALES-RECORD-OPTIMIZATION-01/known-failures.json` SHA-256 `bc62457a7c8072d26f7dfe10ca290761ce3a544182fd73f1dc6155abe0eb1bef`。该案限定处置的截止时间为 `2026-12-19T05:50:28Z`。候选、生产、输入、失败状态、证据范围变化或到期时须重新核验。此处置不改变全局 KTF、默认测试清单入口、Scope Guard 或 Release Lineage 校验。
