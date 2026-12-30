# 目标预设驱动的完整阵容对齐与武将互换

> 状态：已部署到 NAS（`3a845dd-lineup-align-20261230-r11`），使用游戏功能页当前选中账号。2026-12-30 已在角色 `101336362` 完成基准阵容 → `毒` 与 `毒` → `吴国` 两次实机切换，均 `diff=0`；减半间隔后的 `毒`→`吴国` 117 条命令 37.04 秒完成，全程 `200400` 次数和容器限流日志均为 0。失败事务 `a81e2050-2852-41f7-b2e8-cc9851f26abb` 也已完成运行前快照恢复，最终 `diff=0`。目标预设现允许多名武将使用相同鱼珠技能；阵容助手恢复原布局，已保存阵容弹窗的“应用”按钮直接调用服务器完整对齐事务，并显示阶段进度条和耗时计时。名称映射已补齐：鱼灵 `1122` 为“惊雷”，鱼珠技能 `1033018` 为“安澜”。
>
> 协议依据：2026-12-30 Windows Electron CDP 抓包。原始抓包和含令牌资料不进入仓库。

## 1. 功能目标

用户选择一个萝萝阵容导出的目标预设后，NAS 在账号互斥锁下完成：

1. 读取当前账号完整 `role_getroleinfo`；
2. 将目标出战英雄视为身份模板，将账号所有英雄记录视为互斥的培养包；
3. 按四件装备两面的红色、橙色淬炼锚点做全局子集 DP 分配；
4. 将分配拆成最少 `hero_exchange`；
5. 逐阶段对齐站位、鱼灵/鱼珠及技能、四件装备当前淬炼面、军团科技、主武器、宠物和皮肤；
6. 同一阶段内依据成功回执连续发送写命令，到阶段边界再读取一次完整角色并重算；只有超时、断线或限流等不确定结果才先回读判定，不盲目重发；
7. 独立最终验收；失败时按持久化的运行前完整快照自动恢复到运行前状态，也支持事务完成后手动恢复。

该功能的优化目标是“用户选定目标的配置对齐”，不是预测最高胜率，也不保证面板战力必然上升。

## 2. 已验证协议

| 能力 | 命令 | 关键参数/语义 |
| --- | --- | --- |
| 整套武将互换 | `hero_exchange` | `heroId,targetHeroId`；交换整套培养、装备淬炼、trump、部分站位 |
| 站位 | `hero_gointobattle` / `hero_gobackbattle` | `slot,heroId` / `slot` |
| 鱼灵与鱼珠 | `artifact_unload` / `artifact_load` | load 必须带 `targetHeroId:-1` |
| 鱼珠技能 | `pearl_replaceskill` / `pearl_exchangeskill` / `pearl_unloadskill` | replace 响应含 `retSkillId` |
| 淬炼翻面 | `equipment_changequench` | `heroId,part`；toggle，发送前及读回后比较 `curQuenchId` |
| 军团科技 | `legion_resetresearch` / `legion_research` | reset 使用 RESET 类型映射；learn 使用 TYPE 映射 |
| 主武器 | `lordweapon_changedefaultweapon` | `weaponId`；`toyLevel` 为派生值 |
| 宠物 | `pet_load` | `slotUId:{slot:1,uId}`；只开放已抓包验证的装载，不猜测清空协议 |
| 皮肤 | `hero_useskin` | `heroId,skinId`；通用 `SyncResp.resp` 按 seq 匹配 |

`trumpId` 没有直接写入命令，随整套互换移动；匹配分数在红橙主分相同时优先保留相同 trump。若最终不一致会验收失败并恢复。

## 3. 代码结构

- `render-backend/lib/lineupPolicy.js`：锚点、比较、红橙优先评分、次要 tie-break、全局 DP、最少互换。
- `render-backend/lib/lineupSnapshot.js`：目标预设安全校验、从 equipment 强制重算锚点、角色归一化、培养包核心/完整指纹、独立状态验收。
- `render-backend/lib/lineupPlanner.js`：静态只读 preview、站位/鱼灵/鱼珠/翻面/科技/宠物/皮肤清理规划、阶段重算、planHash。
- `render-backend/lib/lineupExecutor.js`：持久化运行存储、阶段级批量执行与回读、`200400`/`400312`/`400340` 冷却重试、事务失败前验收留档、自动与手动恢复。实机验证后的默认写间隔 `commandDelayMs=160`、科技间隔 `researchDelayMs=90`、阶段回读等待 `stageReadDelayMs=600`、科技每 `20` 条读回一次；限流冷却从 10 秒起按 10/20/40/60 秒退避。
- `render-backend/lib/localStore.js` / `dataStore.js`：`data/lineup-runs.json` 持久化运行记录与运行前快照。
- `render-backend/server.js`：预览、执行、列表（含 `actionCount/plannedActionCount`）、详情、恢复 API；复用 `TokenLockQueue`。
- `src/api/lineup.js`：前端 API 与 planHash 提交。
- `src/components/cards/Unlimitedlineup.vue`：删除独立智能换将面板；已保存阵容弹窗的“应用”按钮执行只读预览 → 服务器事务，显示进度条、阶段说明、已执行步数和耗时计时；缺少完整 formation 的旧阵容保留本地兼容回退。
- `src/utils/lineupPreset.js` / `Unlimitedlineup.vue`：NAS 保存/导出时同时生成完整 `schemaVersion=1` 目标预设。
- `test/lineupPolicy.test.js`、`test/lineupExecutor.test.js`：策略和模拟客户端故障注入。

## 4. 安全行为

- 预览无任何写命令；执行必须提交与当前角色状态、目标、计划一致的 `planHash`。
- 同账号与日常、推图、十殿、手动租约互斥；被占用返回 409，不排队抢写。
- 阶段顺序：swaps → position → artifact → pearl → quenchFace → research → weapon → pet → skin。
- 正常成功回执不再逐条调用 `role_getroleinfo`：互换、站位、鱼灵/鱼珠、翻面、科技重置都在批次后读回；科技学习每 20 条或末批读回一次。阶段读回失败后重新规划，站位和清理阶段最多收敛 3 轮。
- `200400` 等限流同时覆盖写命令和 `role_getroleinfo`：先冷却再读回确认，读回未生效才允许重试；自动回滚和手动恢复共用同一冷却，避免刚限流就立刻二次撞限流。
- `hero_exchange`、`equipment_changequench` 和 `legion_research` 出错时先读状态判断是否已生效；读回失败则停止重发并要求恢复。
- 鱼珠技能规划维护已满足目标的锁定集合，兼容快照中多颗鱼珠携带同一技能，不会把刚恢复好的技能再次交换走。
- 目标预设校验不再拒绝重复 `pearlSkillId`；同一鱼珠技能可以出现在多名武将装备的独立鱼珠上，执行时通过 `pearl_replaceskill` 补齐重复技能。
- 验收以 `pearlMap[].skillId` 为鱼珠技能权威；`heroes[].pearlSkillId` 和 `appendSkill` 是服务端返回的派生/展示字段，不作为独立写入目标；装备比较将 `null`、缺失与 `{}` 视为空淬炼映射，面板战力差异只提示、不导致事务回滚。
- 运行记录和完整 beforeSnapshot 持久化到受控数据文件；普通 API 详情不返回 beforeSnapshot。
- 最终验收失败时保留回滚前 `failedVerification`，避免回滚成功后丢失失败原因。
- 自动恢复不是机械逆放命令，而是根据当前角色与原始培养包指纹重建 owners，再以运行前完整快照为新的目标收敛。

## 5. 验证

已覆盖：

- 真实抓包同序互换 `108↔111、112↔105、119↔106、120↔106`；
- 全局鱼灵额外持有者释放、`targetHeroId:-1`、鱼珠 exchange/replace/unload；
- 武器及四件装备翻面；
- 科技 reset type6 后学习 4xx，回滚时 reset type5 后恢复 3xx；
- 主武器、宠物、皮肤；
- 超时但实际成功时不重复发送互换、翻面和科技；
- 第二次互换失败、科技中途失败、宠物阶段失败时自动恢复；
- 进程重建后读取持久化事务完成手动恢复；
- NAS 保存阵容生成可被目标预设校验器接受的完整格式。
- 阶段级回读不逐条拉取角色，写命令在正常阶段内连续发送；模拟 `200400` 覆盖写命令、角色读回、自动回滚和手动恢复；
- 单角色 2026-12-30 实机切换：`毒` 目标共执行 116 条命令（互换 4、站位 7、鱼灵 7、鱼珠 4、科技 93、主武器 1），最终 `diff=0`。科技写间隔最小/平均约 284/362ms，其他命令约 0.4 秒，阶段回读停顿最大约 1.87 秒；116 次尝试全部成功，`200400` 为 0，整轮约 53 秒。
- 同一账号的失败事务 `a81e2050-2852-41f7-b2e8-cc9851f26abb` 共恢复 113 条命令，`status=recovered`、`rollback.ok=true`、`diff=0`，恢复过程 `200400` 为 0。
- 2026-12-30 减半间隔实测（160/90/600ms）：`毒`→`吴国` 117 条命令（互换 4、站位 7、鱼灵 8、鱼珠 4、科技 93、主武器 1），`status=completed`、`diff=0`，总耗时 37.04 秒；整体相邻动作间隔最小/平均/最大为 218/307/1178ms，阶段内普通写约 282～377ms、科技约 218ms 起，阶段边界约 1.0～1.18 秒。117 次尝试全部成功，任务记录与容器日志的 `200400` 均为 0，未发生自动恢复。耗时未严格减半是因为每条命令仍有约 130ms 固定网络往返。

自动化测试与上述真机记录同时保留；后续修改执行器频率或阶段逻辑时必须重跑同类实机验证。

## 6. 当前边界

- 未验证清空宠物；目标要求清空而当前有宠物时，预览会直接拒绝而非发送猜测命令。
- 未直接验证 trump 写入；只能通过整套互换匹配，无法满足时最终验收会失败并恢复。
- `appendSkill` 没有独立写协议，服务器可能在重装鱼灵后清理陈旧派生条目；阵容结果以角色核心培养包、鱼珠 `pearlMap`、站位、装备、科技、主武器、宠物和皮肤为准。
- 装备翻面只验证当前面 `curQuenchId`；不包含自动重洗或修改淬炼词条。
- 未把自动重洗淬炼、自动升级、批量多账号纳入本事务。
- 若两个英雄连核心指纹也完全相同且进程在互换落盘与记录 owners 之间崩溃，恢复可能无法唯一辨别；正常同进程恢复和已持久化事务不受影响。
