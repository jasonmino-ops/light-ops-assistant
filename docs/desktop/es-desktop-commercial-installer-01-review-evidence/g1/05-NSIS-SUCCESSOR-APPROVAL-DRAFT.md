# G1 · NSIS 精确后继签认材料

**DRAFT / INACTIVE / NOT APPROVED / NOT ACCEPTED / NOT FINAL / NOT FROZEN**。

## 权威与原冻边界

- `docs/desktop/milestone-a-freeze-record.md`：Windows CI / NSIS构建链。
- `docs/desktop/es-desktop-ux-01-p1a-final-freeze-record.md` Frozen Artifacts：历史 `desktop/build/installer.nsh` SHA `161e75a6d868e0c4af47c4ed98a5a274c85d41fca157629d448a6893c339ce9e`；该记录允许未来受治理后继，但不是空白授权。
- `docs/desktop/es-desktop-installer-upgrade-lifecycle-fix-01-successor-change-review.md` 只约束其自身精确后继。Diamond本人安装验收亦不转移至本商业候选。
- Workflow V1 §6.2、V2 §6：新L3冻结后继需本人正式签认并绑定当前候选；旧记录不可继承。ES-ENG-001要求 Evidence→Claude Review→Acceptance→Merge→Freeze。G1只准备材料，不签字、不激活登记、不授予Merge/Release/现场安装。

## 当前精确绑定

| 项 | 值 |
|---|---|
| trusted main | `ce7df582dbbd3b8ac9d776b95c06011f8153dcec` |
| main tree | `be15a6274eb30bf1fe7ac72786c38faf959f97d9` |
| 本轮入口 Evidence Commit | `46cd44f479be7dad5b062060815022dde3abd770` |
| Product Candidate | `37eb28fdbc9fcd483aa7aea1b8c9fbd9cf47cf99` |
| Product tree | `bdb7e3a540e85bfea934c5160172ec30b86ff914` |
| main installer.nsh SHA256 | `297e3300727abc0ba564e2fd9632470859c5b070a2f33ab648eb56c09c25e46e` |
| candidate installer.nsh SHA256 | `45ce259795bd70e8289fdd45d4005a66d223e3caf44c2f6e3a84f8c64f3ad109` |
| exact NSIS delta SHA256 | `f20db22b7c0db608d5537a6ad2d44249b8f84db02c9db928332023235f2eed78` |
| complete product delta SHA256 | `8916b611da25e184661f8ff2ac9b12a48e12fc0baa57261d951aa843a3b84da2` |
| Golden source | `ad4db0f476a574e7c60def0cca4fbfd624af181d` |
| Golden installer.nsh SHA256 | `365f51350195940928ddd5aeaedddce062de6d377ce68d3076bf7356363c54eb` |

差异命令固定为 `git diff --binary --full-index --no-renames --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/ ce7df582 37eb28fd`（NSIS delta另加 `-- desktop/build/installer.nsh`）；完整SHA在JSON/原始补丁中保留；补丁以 `evidence/*Delta.patch.json` 的base64字段无损封存，解码后与rawSHA256绑定。

## 申请签认的有限能力（目前无批准）

仅承认所列NSIS字节为待验后继：恢复Golden hive-aware模式判定及合法same-context successor uninstall，保留托管Add-on安全退出，明确临时current-user Add-on上下文及Desktop上下文恢复，避免宏中的Return跳过调用方后续逻辑。保留CRC验证、原路径、用户AppData、正常退出、不强杀、不从Diamond迁身份；不更改V3运行时、身份认证合同或打印UNKNOWN处置。

伴随测试为当前Product内 `windows-installer-upgrade-lifecycle.test.ts`、`windows-installer-allusers.test.ts`、`windows-autostart-installer.test.ts`。完整12路径与SHA见父目录CANDIDATE-MANIFEST；签认本文件不能顺带批准尚不存在的P4代码、签名凭据、版本或后续未知字节。

## 签认前证据矩阵

| 条件 | 当前状态 |
|---|---|
| P2源码结构测试、typecheck/compile、Scope | 已有PASS，静态证据范围有限 |
| 全量Desktop/Foundation与CORE | RAW BLOCKED，参见04，不用归因替代通过 |
| Claude精确NSIS审查 | 参见03；必须实际取得结论，不转用P1/P3 PASS |
| Windows原生x64 + HKLM/HKCU/UAC/升级/卸载/保留/回滚 | NOT RUN |
| 单一完整非TEST包/实际SHA/签名/CRC | NOT BUILT / NOT VERIFIED |
| 真实设备USB/TCP/恢复/UNKNOWN | NOT RUN |
| Founder本人精确签认 | PENDING；不得自动填写批准日期、渠道或声明 |

## 待本人填写的记录字段（不是已获批准）

任务/用途；上述基线、Product SHA/tree与NSIS/full diff SHA；允许路径与不可变字节；审查引用及适用范围；验证结果与未通过项处置；批准范围（如仅后继工程/后续安装验证，不能等价商业验收）；有效期；本人、原始渠道、时间和原始授权证据哈希；失效条件。候选/清单/包/基线/目标变化需重验绑定。

现在材料未满足Acceptance条件，不建议Founder提前签“验收/冻结通过”。可在真实审查与生命周期证据齐备后签对应有限批准；接受、正式主线纳入、Freeze、Release和FIELD分别按原规则完成。NSIS新签认与Foundation5组历史问题是两件事，不能互相替代。
