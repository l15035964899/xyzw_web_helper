<template>
  <div class="batch-daily-tasks">
    <div class="main-layout">
      <!-- Left Column -->
      <div class="left-column">
        <!-- Header -->
        <div class="page-header">
          <div class="page-header-main">
            <h2 class="page-title">批量日常任务</h2>
            <div class="primary-actions">
              <n-button
                type="primary"
                @click="startBatch"
                :disabled="isRunning || selectedTokens.length === 0"
                size="medium"
              >
                {{ isRunning ? "执行中..." : "开始执行" }}
              </n-button>
              <n-button
                @click="stopBatch"
                :disabled="!isRunning"
                type="error"
                size="medium"
              >
                停止
              </n-button>
              <n-button
                @click="openTemplateManagerModal"
                type="info"
                size="medium"
              >
                任务模板
              </n-button>
              <n-button @click="openBatchSettings" size="medium">
                <template #icon>
                  <n-icon>
                    <Settings />
                  </n-icon>
                </template>
                设置
              </n-button>
              <n-button
                type="warning"
                size="medium"
                @click="openNightmareConfig"
              >
                十殿配置
              </n-button>
              <n-button
                type="warning"
                size="medium"
                @click="openClubStoreConfigModal"
              >
                俱乐部商店配置
              </n-button>
            </div>
          </div>

          <div class="schedule-toolbar">
            <div class="schedule-summary">
              <n-tag type="info" round size="small">
                共 {{ scheduledTasks.length }} 个服务器定时任务
              </n-tag>
              <span v-if="shortestCountdownTask" class="schedule-next">
                即将执行：{{ shortestCountdownTask.task.name }}
                <strong>
                  （{{ shortestCountdownTask.countdown.formatted }}）
                </strong>
              </span>
              <span
                v-else-if="!hasEnabledScheduledTasks"
                class="schedule-empty"
              >
                暂无定时任务
              </span>
            </div>
            <div class="weekly-activity-status">
              当前活动周：{{ weeklyActivityState?.weekLabel || "读取中" }}
            </div>
            <div class="schedule-actions">
              <n-button type="primary" size="small" @click="openTaskModal">
                新增定时任务
              </n-button>
              <n-button
                size="small"
                :loading="scheduledTasksLoading"
                @click="showTasksModal = true"
              >
                查看定时任务
              </n-button>
              <n-button size="small" @click="openServerAccounts">
                服务器账号
              </n-button>
              <n-button
                size="small"
                :loading="syncingNasAccounts"
                @click="syncAccountsToNas"
              >
                同步账号
              </n-button>
              <n-button size="small" @click="exportConfig"> 导出配置 </n-button>
              <n-upload
                :show-file-list="false"
                accept=".json"
                :custom-request="importConfig"
              >
                <n-button size="small">导入配置</n-button>
              </n-upload>
              <n-button size="small" @click="openBlackMarketPurchaseModal">
                黑市采购清单
              </n-button>
            </div>
          </div>
        </div>

        <!-- Token Selection -->
        <n-card title="账号列表" class="token-list-card">
          <div style="margin-bottom: 16px">
            <!-- 分组管理和选择 -->
            <n-space vertical style="width: 100%">
              <!-- 分组选择部分 -->
              <div
                v-if="tokenGroups.length > 0"
                class="group-selection-section"
              >
                <div
                  style="
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 12px;
                  "
                >
                  <label style="font-weight: 500; color: #333">分组选择</label>
                  <n-button
                    size="small"
                    type="error"
                    text
                    @click="clearAllGroupSelection"
                  >
                    一键清除所有分组选择
                  </n-button>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <div
                    v-for="group in tokenGroups"
                    :key="group.id"
                    @click="toggleGroupSelection(group.id)"
                    :style="{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      backgroundColor: isGroupSelected(group.id)
                        ? group.color
                        : 'transparent',
                      border: `2px solid ${group.color}`,
                      color: isGroupSelected(group.id) ? 'white' : group.color,
                      fontWeight: isGroupSelected(group.id) ? '600' : '400',
                      transition: 'all 0.3s ease',
                      userSelect: 'none',
                    }"
                  >
                    {{ group.name }} ({{
                      getValidGroupTokenIds(group.id).length
                    }})
                  </div>
                </div>
              </div>

              <!-- 分组管理按钮 -->
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <n-button
                  type="info"
                  size="small"
                  @click="showGroupManageModal = true"
                >
                  管理分组
                </n-button>
                <span
                  v-if="selectedGroups.length > 0"
                  style="font-size: 12px; color: #86909c"
                >
                  已选择 {{ selectedGroups.length }} 个分组，包含
                  {{ selectedTokens.length }} 个账号
                </span>
              </div>
            </n-space>
          </div>

          <!-- 排序按钮组 -->
          <div class="sort-buttons" style="margin-bottom: 12px">
            <n-space align="center">
              <n-button-group size="small">
                <n-button
                  @click="toggleSort('name')"
                  :type="sortConfig.field === 'name' ? 'primary' : 'default'"
                >
                  名称 {{ getSortIcon("name") }}
                </n-button>
                <n-button
                  @click="toggleSort('server')"
                  :type="sortConfig.field === 'server' ? 'primary' : 'default'"
                >
                  服务器 {{ getSortIcon("server") }}
                </n-button>
                <n-button
                  @click="toggleSort('createdAt')"
                  :type="
                    sortConfig.field === 'createdAt' ? 'primary' : 'default'
                  "
                >
                  创建时间 {{ getSortIcon("createdAt") }}
                </n-button>
                <n-button
                  @click="toggleSort('lastUsed')"
                  :type="
                    sortConfig.field === 'lastUsed' ? 'primary' : 'default'
                  "
                >
                  最后使用 {{ getSortIcon("lastUsed") }}
                </n-button>
              </n-button-group>
            </n-space>
          </div>

          <n-space vertical>
            <n-checkbox
              :checked="isAllSelected"
              :indeterminate="isIndeterminate"
              @update:checked="handleSelectAll"
            >
              全选
            </n-checkbox>
            <n-checkbox-group v-model:value="selectedTokens">
              <n-grid
                :x-gap="12"
                :y-gap="8"
                :cols="batchSettings.tokenListColumns"
              >
                <n-grid-item
                  v-for="gameToken in sortedTokens"
                  :key="gameToken.id"
                >
                  <div class="token-row">
                    <n-checkbox
                      :value="gameToken.id"
                      :label="gameToken.name"
                      style="flex: 1"
                    >
                      <div class="token-item">
                        <span>{{ gameToken.name }}</span>
                        <n-tag
                          size="small"
                          :type="getStatusType(gameToken.id)"
                          style="margin-left: 8px"
                        >
                          {{ getStatusText(gameToken.id) }}
                        </n-tag>
                        <!-- 显示token所属的分组 -->
                        <div
                          v-if="
                            tokenStore.getTokenGroups(gameToken.id).length > 0
                          "
                          style="
                            margin-left: 8px;
                            display: inline-flex;
                            gap: 4px;
                            flex-wrap: wrap;
                          "
                        >
                          <n-tag
                            v-for="group in tokenStore.getTokenGroups(
                              gameToken.id,
                            )"
                            :key="group.id"
                            size="small"
                            :color="{ color: group.color, textColor: 'white' }"
                            style="font-size: 11px"
                          >
                            {{ group.name }}
                          </n-tag>
                        </div>
                      </div>
                    </n-checkbox>
                    <n-button
                      size="tiny"
                      circle
                      @click.stop="openSettings(gameToken)"
                    >
                      <template #icon>
                        <n-icon>
                          <Settings />
                        </n-icon>
                      </template>
                    </n-button>
                  </div>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </n-space>
        </n-card>

        <!-- Batch Functions -->
        <n-card title="批量功能列表" style="margin-top: 16px">
          <n-tabs type="line" animated>
            <n-tab-pane name="daily" tab="日常">
              <n-space>
                <n-button
                  size="small"
                  @click="claimHangUpRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  领取挂机
                </n-button>
                <n-button
                  size="small"
                  @click="batchAddHangUpTime"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键加钟
                </n-button>
                <n-button
                  size="small"
                  @click="resetBottles"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  重置罐子
                </n-button>
                <n-button
                  size="small"
                  @click="batchlingguanzi"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取罐子
                </n-button>
                <n-button
                  size="small"
                  @click="batchclubsign"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键俱乐部签到
                </n-button>
                <n-button
                  size="small"
                  @click="openApplyLegionModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量申请俱乐部
                </n-button>
                <n-button
                  size="small"
                  @click="runServerStudyManual"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键答题
                </n-button>
                <n-button
                  size="small"
                  @click="batcharenafight"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                  一键竞技场战斗3次
                </n-button>
                <n-button
                  size="small"
                  @click="showArenaClearModal = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  竞技场清票
                </n-button>
                <n-button
                  size="small"
                  @click="store_syncpurchaseconfig"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键配置黑市清单
                </n-button>
                <n-button
                  size="small"
                  @click="store_purchase"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键黑市采购
                </n-button>
                <n-button
                  size="small"
                  @click="collection_claimfreereward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取珍宝阁
                </n-button>
                <n-button
                  size="small"
                  @click="activity_claimrolluppack"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取十殿礼包
                </n-button>
                <n-button
                  size="small"
                  @click="activity_buystoregoods"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  领取周常免费礼包
                </n-button>
                <n-button
                  size="small"
                  @click="batchGenieSweep"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键灯神扫荡
                </n-button>
                <n-popselect
                  :value="campChallengeMode"
                  :options="campChallengeModeOptions"
                  trigger="click"
                  @update:value="onCampChallengeModeChange"
                >
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    营地挑战({{ campChallengeModeLabel }})
                  </n-button>
                </n-popselect>
                <n-button
                  size="small"
                  @click="batchXuanwuBlessing"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键玄武赐福
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="dungeon" tab="副本">
              <n-space>
                <n-button
                  size="small"
                  @click="climbTower"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键爬塔
                </n-button>
                <n-button
                  size="small"
                  @click="batchmengjing"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  一键梦境
                </n-button>
                <n-button
                  size="small"
                  @click="skinChallenge"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键换皮闯关
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimPeachTasks"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取蟠桃园任务
                </n-button>
                <n-button
                  size="small"
                  @click="batchBuyDreamItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  一键购买梦境商品
                </n-button>
                <n-popselect
                  :value="footballPick"
                  :options="footballPickOptions"
                  trigger="click"
                  @update:value="onFootballPickChange"
                >
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    一键竞猜({{ footballPickLabel }})
                  </n-button>
                </n-popselect>
                <n-button
                  size="small"
                  :disabled="isRunning || selectedTokens.length === 0"
                  @click="batchApexGuess()"
                >
                  逐鹿盐山竞猜
                </n-button>
                <n-button
                  size="small"
                  :loading="startingNightmareStarChallenge"
                  :disabled="isRunning || selectedTokens.length === 0"
                  @click="startNightmareStarChallengeNow"
                >
                  十殿星级挑战
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="nightmare" tab="十殿">
              <n-space>
                <n-button
                  size="small"
                  :loading="startingNightmareLottery"
                  :disabled="isRunning || selectedTokens.length === 0"
                  title="领取本周已通关铃铛，并抽完所有免费十殿寻宝次数"
                  @click="startNightmareLotteryNow"
                >
                  十殿抽奖
                </n-button>
                <n-button
                  size="small"
                  :loading="startingNightmareStarLottery"
                  :disabled="isRunning || selectedTokens.length === 0"
                  title="只清空已持有的铜/银/金星章，不发起星级挑战"
                  @click="startNightmareStarLotteryNow"
                >
                  星级挑战抽奖
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="weirdTower" tab="怪异塔">
              <n-space>
                <n-input-number
                  v-model:value="weirdTowerMaxClimb"
                  class="weird-tower-count-input"
                  size="small"
                  :min="1"
                  :max="MAX_WEIRD_TOWER_MAX_CLIMB"
                  :precision="0"
                  :show-button="false"
                  placeholder="次数"
                  :disabled="isRunning"
                />
                <span class="weird-tower-count-unit">次</span>
                <n-button
                  size="small"
                  @click="climbWeirdTower"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerActivityOpen
                  "
                >
                  一键爬怪异塔
                </n-button>
                <n-button
                  size="small"
                  @click="batchUseAndMergeItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerMaintenanceOpen
                  "
                >
                  一键怪异塔领取+使用+合成
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="resource" tab="资源">
              <n-space>
                <n-button
                  size="small"
                  @click="openHelperModal('box')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量开箱
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('pointsBox')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  按积分开箱
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimBoxPointReward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  领取宝箱积分
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('fish')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量钓鱼
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('recruit')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量招募
                </n-button>
                <n-button
                  size="small"
                  @click="openRedeemCodeModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键使用兑换码
                </n-button>
                <n-button
                  size="small"
                  @click="batchHeroUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键英雄升星
                </n-button>
                <n-button
                  size="small"
                  @click="batchBookUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键图鉴升星
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimStarRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取图鉴奖励
                </n-button>
                <n-button
                  size="small"
                  @click="legion_storebuygoods"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键购买四圣碎片
                </n-button>
                <n-button
                  size="small"
                  @click="legionStoreBuySkinCoins"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键购买俱乐部5皮肤币
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="legacy" tab="功法">
              <n-space>
                <n-button
                  size="small"
                  @click="batchLegacyClaim"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量功法残卷领取
                </n-button>
                <n-button
                  size="small"
                  @click="showLegacyGiftModal = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量功法残卷赠送
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="monthly" tab="周期">
              <n-space>
                <n-button
                  size="small"
                  @click="batchTopUpFish"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键钓鱼补齐
                </n-button>
                <n-button
                  size="small"
                  @click="batchTopUpArena"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                  一键竞技场补齐
                </n-button>
                <n-button
                  size="small"
                  @click="clubMonthlyStorePurchase"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  购买俱乐部月度商品
                </n-button>
                <n-button
                  size="small"
                  @click="clubWeeklyStorePurchase"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  购买俱乐部周商品
                </n-button>
                <n-button
                  size="small"
                  @click="openWarGuessModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  月赛助威
                </n-button>
              </n-space>
            </n-tab-pane>
          </n-tabs>
        </n-card>
      </div>

      <!-- Right Column - Execution Log -->
      <div class="right-column">
        <n-card class="log-card">
          <template #header>
            <div class="custom-card-header">
              <div class="log-title-row">
                <div class="card-title">
                  {{
                    currentRunningTokenName
                      ? `正在执行: ${currentRunningTokenName}`
                      : "执行日志"
                  }}
                  <span class="log-count">{{ filteredLogs.length }}</span>
                </div>
                <n-radio-group
                  v-model:value="logSource"
                  size="small"
                  class="log-source-switch"
                >
                  <n-radio-button value="local">本页</n-radio-button>
                  <n-radio-button value="server">服务器</n-radio-button>
                </n-radio-group>
              </div>
              <div class="log-header-controls">
                <n-checkbox v-model:checked="autoScrollLog" size="small">
                  自动滚动
                </n-checkbox>
                <n-select
                  v-model:value="logTypeFilter"
                  :options="LOG_TYPE_FILTER_OPTIONS"
                  size="small"
                  class="log-type-select"
                />
                <n-tag v-if="errorCount > 0" type="error" size="small">
                  {{ errorCount }} 个错误
                </n-tag>
                <n-button
                  v-if="logSource === 'server'"
                  size="small"
                  :loading="serverLogsLoading"
                  @click="loadServerLogs"
                >
                  刷新
                </n-button>
                <n-button size="small" @click="clearLogs"> 清空日志 </n-button>
                <n-button size="small" @click="copyLogs"> 复制日志 </n-button>
              </div>
            </div>
          </template>
          <div
            v-if="batchProgress !== null"
            class="batch-progress-row"
            title="仅显示本页批量任务已处理账号的完成比例"
          >
            <span>本页账号进度</span>
            <n-progress
              type="line"
              :percentage="batchProgress"
              indicator-placement="inside"
              processing
            />
          </div>
          <div class="log-container" ref="logContainer">
            <div
              v-for="(log, logIndex) in filteredLogs"
              :key="logIndex"
              class="log-item"
              :class="log.type"
            >
              <span class="time">{{ log.time }}</span>
              <span class="message">{{ log.message }}</span>
            </div>
          </div>
        </n-card>
      </div>
    </div>

    <!-- Settings Modal -->
    <n-modal
      v-model:show="showSettingsModal"
      preset="card"
      :title="`任务设置 - ${currentSettingsTokenName}`"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentSettings.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentSettings.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentSettings.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentSettings.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentSettings.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentSettings.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentSettings.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentSettings.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentSettings.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentSettings.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentSettings.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button type="primary" @click="saveSettings">保存设置</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Task Template Modal -->
    <n-modal
      v-model:show="showTaskTemplateModal"
      preset="card"
      :title="currentTemplateId ? '编辑任务模板' : '任务模板设置'"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">模板名称</label>
            <n-input
              v-model:value="currentTemplateName"
              placeholder="请输入模板名称"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentTemplate.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentTemplate.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentTemplate.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentTemplate.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentTemplate.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentTemplate.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentTemplate.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentTemplate.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentTemplate.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentTemplate.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentTemplate.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showTaskTemplateModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button @click="saveTaskTemplate" type="primary">保存模板</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Apply Template Modal -->
    <n-modal
      v-model:show="showApplyTemplateModal"
      preset="card"
      title="应用任务模板"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">选择模板</label>
            <n-select
              v-model:value="selectedTemplateId"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="请选择要应用的模板"
              size="small"
              style="width: 100%"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">选择账号</label>

            <!-- 分组快速选择 -->
            <div
              style="
                margin-bottom: 12px;
                border-bottom: 1px solid #eee;
                padding-bottom: 8px;
              "
            >
              <div style="font-size: 12px; color: #86909c; margin-bottom: 8px">
                快速选择分组：
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
                  v-for="group in tokenGroups"
                  :key="group.id"
                  size="small"
                  @click="
                    () => {
                      const groupTokenIds = getValidGroupTokenIds(group.id).map(
                        scheduleTokenValue,
                      );
                      groupTokenIds.forEach((id) => {
                        if (!selectedTokensForApply.includes(id)) {
                          selectedTokensForApply.push(id);
                        }
                      });
                    }
                  "
                  :style="{
                    borderColor: group.color,
                    color: group.color,
                  }"
                  ghost
                >
                  {{ group.name }}
                </n-button>
                <div
                  v-if="tokenGroups.length === 0"
                  style="font-size: 12px; color: #ccc"
                >
                  暂无分组
                </div>
              </div>
            </div>

            <n-checkbox
              :checked="isAllSelectedForApply"
              :indeterminate="isIndeterminateForApply"
              @update:checked="handleSelectAllForApply"
            >
              全选
            </n-checkbox>
            <n-checkbox-group
              v-model:value="selectedTokensForApply"
              style="margin-top: 8px"
            >
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item
                  v-for="gameToken in sortedTokens"
                  :key="gameToken.id"
                >
                  <n-checkbox :value="gameToken.id">{{
                    gameToken.name
                  }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showApplyTemplateModal = false">取消</n-button>
          <n-button
            @click="applyTemplate"
            type="success"
            :disabled="
              !selectedTemplateId || selectedTokensForApply.length === 0
            "
            >应用模板</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- Template Manager Modal -->
    <n-modal
      v-model:show="showTemplateManagerModal"
      preset="card"
      title="任务模板管理"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div
          class="modal-header-actions"
          style="
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          "
        >
          <div>
            <n-button type="primary" @click="openNewTemplateModal"
              >新增模板</n-button
            >
            <n-button
              @click="openApplyTemplateModal"
              type="success"
              style="margin-left: 8px"
              >应用模板</n-button
            >
            <n-button
              @click="openAccountTemplateModal"
              type="info"
              style="margin-left: 8px"
              >查看账号模板引用</n-button
            >
          </div>
          <n-input placeholder="搜索模板" size="small" style="width: 200px" />
        </div>

        <!-- Template List -->
        <div
          class="template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="template in filteredTaskTemplates"
            :key="template.id"
            size="small"
            style="margin-bottom: 12px"
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
              "
            >
              <div>
                <h4 style="margin: 0; margin-bottom: 8px">
                  {{ template.name }}
                </h4>
                <div style="font-size: 12px; color: #86909c">
                  创建时间: {{ new Date(template.createdAt).toLocaleString() }}
                  <span v-if="template.updatedAt"
                    >, 更新时间:
                    {{ new Date(template.updatedAt).toLocaleString() }}</span
                  >
                </div>
              </div>
              <div style="display: flex; gap: 8px">
                <n-button size="small" @click="openEditTemplateModal(template)"
                  >编辑</n-button
                >
                <n-button
                  size="small"
                  type="error"
                  @click="deleteTaskTemplate(template.id)"
                  >删除</n-button
                >
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredTaskTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无模板
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTemplateManagerModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Account Template References Modal -->
    <n-modal
      v-model:show="showAccountTemplateModal"
      preset="card"
      title="账号模板引用查看"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div
          class="modal-header-actions"
          style="
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          "
        >
          <div>
            <span>共 {{ filteredAccountTemplates.length }} 个账号</span>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
            <label style="font-size: 12px; color: #86909c">按模板筛选:</label>
            <n-select
              v-model:value="selectedTemplateForFilter"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="全部模板"
              size="small"
              @update:value="filterAccountTemplates"
              style="width: 180px"
            />
          </div>
        </div>

        <!-- Account Template List -->
        <div
          class="account-template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="item in filteredAccountTemplates"
            :key="item.tokenId"
            size="small"
            style="margin-bottom: 12px"
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
              "
            >
              <div>
                <h4 style="margin: 0; margin-bottom: 4px">
                  {{ item.tokenName }}
                </h4>
              </div>
              <div>
                <n-tag
                  :type="item.templateId ? 'success' : 'default'"
                  size="small"
                >
                  {{ item.templateName }}
                </n-tag>
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredAccountTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无账号数据
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showAccountTemplateModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Legacy Gift Modal -->
    <n-modal
      v-model:show="showLegacyGiftModal"
      preset="card"
      title="批量功法残卷赠送"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <!-- 接收者ID输入 -->
          <div class="setting-item">
            <label class="setting-label">接收者ID</label>
            <n-space>
              <n-input-number
                v-model:value="recipientIdInput"
                placeholder="ID"
                :show-button="false"
                @update:value="clearRecipientError"
                style="width: 180px"
              />
              <n-input
                v-model:value="securityPassword"
                placeholder="请输入安全密码"
                type="password"
                @input="clearRecipientError"
                style="width: 180px"
              />
              <n-button
                type="primary"
                @click="queryRecipientInfo"
                :disabled="
                  !recipientIdInput || isQueryingRecipient || !securityPassword
                "
              >
                查询
              </n-button>
            </n-space>
            <n-text
              v-if="recipientIdError"
              type="error"
              style="margin-top: 5px; display: block"
            >
              {{ recipientIdError }}
            </n-text>
          </div>

          <!-- 接收者信息展示 -->
          <div class="setting-item" v-if="recipientInfo">
            <label class="setting-label">接收者信息</label>
            <div
              class="recipient-info"
              style="
                background: #f7f8fa;
                padding: 16px;
                border-radius: 8px;
                border: 1px solid #e5e7eb;
                display: flex;
                align-items: flex-start;
                gap: 16px;
                transition: all 0.3s ease;
              "
            >
              <!-- 头像部分 -->
              <div
                class="avatar-container"
                style="
                  position: relative;
                  width: 80px;
                  height: 80px;
                  border-radius: 50%;
                  overflow: hidden;
                  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  transition: all 0.3s ease;
                "
              >
                <img
                  v-if="recipientInfo.avatarUrl && !avatarLoadError"
                  :src="recipientInfo.avatarUrl"
                  alt="角色头像"
                  style="
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transition: all 0.3s ease;
                  "
                  @error="handleAvatarError"
                  @load="handleAvatarLoad"
                />
                <!-- 头像加载失败或未设置时的 fallback -->
                <div
                  v-else
                  class="avatar-fallback"
                  style="
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                    height: 100%;
                    color: white;
                    font-size: 24px;
                    font-weight: bold;
                    text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
                  "
                >
                  {{ (recipientInfo.name || "未知角色")[0] || "?" }}
                </div>
                <!-- 加载指示器 -->
                <div
                  v-if="isAvatarLoading"
                  class="avatar-loading"
                  style="
                    position: absolute;
                    top: 0;
                    left: 0;
                    width: 100%;
                    height: 100%;
                    background: rgba(0, 0, 0, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 50%;
                  "
                >
                  <div
                    class="loading-spinner"
                    style="
                      width: 30px;
                      height: 30px;
                      border: 3px solid rgba(255, 255, 255, 0.3);
                      border-top: 3px solid white;
                      border-radius: 50%;
                      animation: spin 1s linear infinite;
                    "
                  ></div>
                </div>
              </div>

              <!-- 角色信息部分 -->
              <div class="role-info" style="flex: 1; min-width: 0">
                <div
                  style="
                    margin-bottom: 12px;
                    font-size: 18px;
                    font-weight: bold;
                    color: #1d2129;
                    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
                  "
                >
                  {{ recipientInfo.name || "未知角色" }}
                </div>
                <div
                  class="role-info-grid"
                  style="
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 12px;
                  "
                >
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      角色ID
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.roleId }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      服务器
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.serverName }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      战力
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 16px; font-weight: 600; color: #667eea"
                    >
                      {{ recipientInfo.power }} {{ recipientInfo.powerUnit }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      军团
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.legionName || "无" }}
                    </div>
                  </div>
                  <div class="info-item" style="grid-column: 1 / -1">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      军团ID
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.legionId || "无" }}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 赠送数量 -->
          <div class="setting-item">
            <label class="setting-label">赠送数量</label>
            <n-input-number
              v-model:value="giftQuantity"
              :min="1"
              :max="1000"
              :step="1"
              placeholder="请输入赠送数量"
            />
          </div>
        </div>

        <!-- 操作按钮 -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showLegacyGiftModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button
            type="primary"
            @click="confirmLegacyGift"
            :disabled="!recipientIdInput || !recipientInfo"
          >
            开始赠送
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Helper Modal (开箱/钓鱼/招募/按积分开箱) -->
    <n-modal
      v-model:show="showHelperModal"
      preset="card"
      :title="helperModalTitle"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item" v-if="helperType === 'box'">
            <label class="setting-label">宝箱类型</label>
            <n-select
              v-model:value="helperSettings.boxType"
              :options="boxTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'fish'">
            <label class="setting-label">鱼竿类型</label>
            <n-select
              v-model:value="helperSettings.fishType"
              :options="fishTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'pointsBox'">
            <label class="setting-label">目标积分</label>
            <n-input-number
              v-model:value="helperSettings.targetPoints"
              :min="1"
              :max="1000000"
              :step="100"
              size="small"
              style="width: 100%"
            />
          </div>
          <n-alert
            v-if="helperType === 'pointsBox'"
            type="info"
            style="margin-bottom: 12px"
          >
            开箱优先级: 木质宝箱(保留200个) → 青铜宝箱 → 黄金宝箱 → 铂金宝箱<br />
            积分: 木质=1分, 青铜=10分, 黄金=20分, 铂金=50分
          </n-alert>
          <div class="setting-item" v-if="helperType !== 'pointsBox'">
            <label class="setting-label">消耗数量（10的倍数）</label>
            <n-input-number
              v-model:value="helperSettings.count"
              :min="10"
              :max="10000"
              :step="10"
              size="small"
            />
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showHelperModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="executeHelper">开始执行</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Redeem Code Modal -->
    <n-modal
      v-model:show="showRedeemCodeModal"
      preset="card"
      title="一键使用兑换码"
      style="width: 90%; max-width: 560px"
    >
      <div class="settings-content">
        <n-alert type="info" show-icon style="margin-bottom: 12px">
          每行填写一个兑换码，也支持用空格、逗号或分号分隔。执行时会先读取角色已兑换记录，已使用的兑换码会自动跳过。
        </n-alert>
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">兑换码列表</label>
            <n-input
              v-model:value="batchSettings.cdkCodes"
              type="textarea"
              placeholder="例如：&#10;vip666&#10;VIP666&#10;happy666"
              :autosize="{ minRows: 7, maxRows: 14 }"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">平台类型</label>
            <n-input
              v-model:value="batchSettings.cdkPlatformType"
              placeholder="默认 h5"
            />
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showRedeemCodeModal = false"
            style="margin-right: 12px"
          >
            取消
          </n-button>
          <n-button @click="saveRedeemCodeConfig" style="margin-right: 12px">
            保存配置
          </n-button>
          <n-button
            type="primary"
            @click="executeRedeemCodes"
            :disabled="!batchSettings.cdkCodes?.trim()"
          >
            开始兑换
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Dream Buy Modal -->
    <n-modal
      v-model:show="showDreamBuyModal"
      preset="card"
      title="梦境商品购买配置"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <n-alert type="info" show-icon style="margin-bottom: 12px">
            请勾选需要购买的商品。只会购买列表中存在的商品。
          </n-alert>

          <div style="display: flex; gap: 12px; margin-bottom: 12px">
            <n-button size="small" type="warning" @click="selectGoldItems">
              一键勾选金币商品
            </n-button>
            <n-button size="small" @click="selectAllItems"> 全选所有 </n-button>
            <n-button size="small" @click="clearAllItems"> 清空选择 </n-button>
          </div>

          <div
            v-for="(merchant, id) in merchantConfig"
            :key="id"
            style="margin-bottom: 16px"
          >
            <div style="font-weight: bold; margin-bottom: 8px">
              {{ merchant.name }}
            </div>
            <n-grid :cols="3" :x-gap="12" :y-gap="8">
              <n-grid-item
                v-for="(item, itemIndex) in merchant.items"
                :key="itemIndex"
              >
                <n-checkbox
                  :value="`${id}-${itemIndex}`"
                  :checked="dreamBuyList.includes(`${id}-${itemIndex}`)"
                  @update:checked="
                    (checked) => toggleDreamItem(`${id}-${itemIndex}`, checked)
                  "
                >
                  {{ item }}
                </n-checkbox>
              </n-grid-item>
            </n-grid>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showDreamBuyModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveDreamBuyConfig"
            >保存配置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- Black Market Purchase Modal -->
    <n-modal
      v-model:show="showBlackMarketPurchaseModal"
      preset="card"
      title="黑市采购清单配置"
      style="width: 90%; max-width: 760px"
    >
      <div class="settings-content">
        <n-alert type="info" show-icon style="margin-bottom: 12px">
          这里保存的是要下发到游戏服务器的黑市采购清单。每条填写 `itemId`
          和折扣，折扣范围
          1-10；保存后需手动执行“一键配置黑市清单”才会真正写入服务器。
          日常任务不会自动使用或替换这份清单；一键采购未完成时会改为手动购买 1
          个铂金宝箱。
        </n-alert>

        <div style="display: flex; gap: 12px; margin-bottom: 12px">
          <n-button
            size="small"
            type="primary"
            @click="addBlackMarketPurchaseItem"
          >
            新增条目
          </n-button>
          <n-button size="small" @click="resetBlackMarketPurchaseList">
            恢复默认
          </n-button>
        </div>

        <n-alert type="warning" show-icon style="margin-bottom: 12px">
          优先从下拉框选择常用物品，系统会自动填入
          `itemId`、备注和推荐折扣；如果下拉里没有，再手动填写 `itemId`。
        </n-alert>

        <div
          v-for="(item, itemIndex) in blackMarketPurchaseList"
          :key="`${itemIndex}-${item.itemId ?? 'new'}`"
          style="
            display: grid;
            grid-template-columns: 220px 120px 120px 1fr 96px;
            gap: 12px;
            align-items: center;
            margin-bottom: 12px;
          "
        >
          <n-select
            :value="item.itemId"
            :options="blackMarketItemOptions"
            placeholder="选择常用物品"
            clearable
            filterable
            @update:value="
              (value) => applyBlackMarketCatalogItem(itemIndex, value)
            "
          />
          <n-input-number
            v-model:value="item.itemId"
            placeholder="itemId"
            :min="1"
            :show-button="false"
          />
          <n-input-number
            v-model:value="item.discount"
            placeholder="折扣"
            :min="1"
            :max="10"
          />
          <n-input v-model:value="item.note" placeholder="备注（可选）" />
          <n-button
            type="error"
            secondary
            @click="removeBlackMarketPurchaseItem(itemIndex)"
          >
            删除
          </n-button>
        </div>

        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showBlackMarketPurchaseModal = false"
            style="margin-right: 12px"
          >
            取消
          </n-button>
          <n-button type="primary" @click="saveBlackMarketPurchaseConfig">
            保存配置
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Tasks List Modal -->
    <n-modal
      v-model:show="showTasksModal"
      preset="card"
      title="定时任务列表"
      style="width: 94%; max-width: 1200px"
    >
      <div class="task-table-toolbar">
        <n-input
          v-model:value="taskListSearch"
          clearable
          placeholder="搜索任务名称"
          style="max-width: 260px"
        />
        <div class="task-table-toolbar-meta">
          <n-text depth="3">
            共 {{ filteredScheduledTasks.length }} 个任务，按下次执行时间排序
          </n-text>
          <n-select
            v-model:value="taskListPageSize"
            :options="taskPageSizeOptions"
            size="small"
            style="width: 110px"
          />
        </div>
      </div>
      <div class="task-table-wrap">
        <table class="task-table">
          <thead>
            <tr>
              <th>任务名称</th>
              <th>调度</th>
              <th>上次执行</th>
              <th>下次执行</th>
              <th>账号 / 任务</th>
              <th>启用</th>
              <th class="task-table-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="task in paginatedScheduledTasks"
              :key="task.id"
              :class="{ 'task-row-disabled': !task.enabled }"
            >
              <td class="task-name-cell">
                <span class="task-name">{{ task.name }}</span>
              </td>
              <td class="task-schedule-cell">
                <n-tag
                  size="small"
                  :type="task.runType === 'daily' ? 'info' : 'default'"
                >
                  {{ task.runType === "daily" ? "每天" : "Cron" }}
                </n-tag>
                <code>
                  {{
                    task.runType === "daily"
                      ? task.runTime
                      : task.cronExpression
                  }}
                </code>
                <n-tag
                  v-if="isMonthEndTopUpTask(task)"
                  size="small"
                  type="warning"
                  title="Cron 在 28-31 日检查，实际仅在本月最后一天自动执行"
                >
                  仅月末
                </n-tag>
              </td>
              <td class="task-time-cell">
                {{ formatTaskLastRun(task.lastRunAt) }}
              </td>
              <td class="task-time-cell task-next-cell">
                {{ formatTaskNextRun(task) }}
              </td>
              <td>
                {{ task.selectedTokens.length }} /
                {{ task.selectedTasks.length }}
              </td>
              <td>
                <n-switch
                  v-model:value="task.enabled"
                  size="small"
                  @update:value="toggleTaskEnabled(task.id, $event)"
                />
              </td>
              <td class="task-table-actions">
                <div class="task-row-actions">
                  <n-button size="tiny" @click="editTask(task)">
                    编辑
                  </n-button>
                  <n-button
                    size="tiny"
                    type="info"
                    secondary
                    :loading="executingTaskIds.includes(task.id)"
                    @click="manualExecuteTask(task)"
                  >
                    执行
                  </n-button>
                  <n-button
                    size="tiny"
                    type="error"
                    secondary
                    @click="deleteTask(task.id)"
                  >
                    删除
                  </n-button>
                  <n-button
                    size="tiny"
                    @click="openTaskRunLogs(task)"
                    title="查看上次执行日志"
                  >
                    上次执行日志
                  </n-button>
                </div>
              </td>
            </tr>
            <tr v-if="paginatedScheduledTasks.length === 0">
              <td colspan="7" class="task-table-empty">
                {{ taskListSearch ? "没有匹配的定时任务" : "暂无定时任务" }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-if="filteredScheduledTasks.length > taskListPageSize"
        class="task-table-footer"
      >
        <n-text depth="3">
          第 {{ taskListPage }} / {{ taskListPageCount }} 页
        </n-text>
        <n-pagination
          v-model:page="taskListPage"
          :item-count="filteredScheduledTasks.length"
          :page-size="taskListPageSize"
          :page-slot="5"
        />
      </div>
    </n-modal>

    <n-modal
      v-model:show="showTaskRunLogsModal"
      preset="card"
      title="上次执行日志"
      style="width: 92%; max-width: 1040px"
    >
      <n-space vertical :size="16">
        <div class="task-run-log-summary">
          <div class="task-run-log-title">
            <n-tag type="info" size="small">
              {{ taskRunLogsTask?.name || "定时任务" }}
            </n-tag>
            <n-text depth="3">
              {{
                taskRunLogs.length
                  ? `${formatTaskLastRun(
                      taskRunLogsMeta.startedAt,
                    )} 至 ${formatTaskLastRun(taskRunLogsMeta.finishedAt)}`
                  : `上次执行：${formatTaskLastRun(taskRunLogsTask?.lastRunAt)}`
              }}
            </n-text>
          </div>
          <n-space align="center" :size="8">
            <n-tag
              v-if="taskRunLogsMeta.counts.error"
              type="error"
              size="small"
            >
              {{ taskRunLogsMeta.counts.error }} 个错误
            </n-tag>
            <n-tag
              v-if="taskRunLogsMeta.counts.warning"
              type="warning"
              size="small"
            >
              {{ taskRunLogsMeta.counts.warning }} 个警告
            </n-tag>
            <n-tag v-if="taskRunLogs.length" size="small">
              显示 {{ filteredTaskRunLogs.length }} / 共
              {{ taskRunLogs.length }} 条
            </n-tag>
            <n-select
              v-model:value="taskRunLogType"
              :options="LOG_TYPE_FILTER_OPTIONS"
              size="small"
              class="task-run-log-type-select"
            />
            <n-button
              size="small"
              :loading="taskRunLogsLoading"
              @click="loadTaskRunLogs"
            >
              刷新
            </n-button>
          </n-space>
        </div>
        <n-spin :show="taskRunLogsLoading">
          <div v-if="filteredTaskRunLogs.length" class="task-run-log-list">
            <div
              v-for="log in filteredTaskRunLogs"
              :key="log.id || `${log.created_at}-${log.message}`"
              class="task-run-log-row"
            >
              <span class="task-run-log-time">
                {{ formatTaskLastRun(log.created_at) }}
              </span>
              <n-tag :type="taskLogTagType(log)" size="small">
                {{ taskLogStatusLabel(log) }}
              </n-tag>
              <span class="task-run-log-message">
                {{ log.message || "-" }}
              </span>
            </div>
          </div>
          <n-empty
            v-else-if="!taskRunLogsLoading"
            :description="taskRunLogsEmptyDescription"
          />
        </n-spin>
      </n-space>
    </n-modal>

    <!-- Server Accounts Modal -->
    <n-modal
      v-model:show="showServerAccountsModal"
      preset="card"
      title="服务器账号"
      style="width: 90%; max-width: 680px"
    >
      <n-space vertical :size="12">
        <n-space justify="space-between">
          <n-text depth="3">
            共 {{ serverAccounts.length }} 个账号，定时任务使用服务器账号 ID。
          </n-text>
          <n-space>
            <n-button size="small" @click="loadServerAccounts"> 刷新 </n-button>
            <n-button
              size="small"
              type="primary"
              :loading="syncingNasAccounts"
              @click="syncAccountsToNas"
            >
              同步本机账号
            </n-button>
          </n-space>
        </n-space>
        <div
          v-for="account in serverAccounts"
          :key="account.id"
          class="task-item"
          style="
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 10px 12px;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
          "
        >
          <div>
            <div style="font-weight: 600">{{ account.name }}</div>
            <div style="font-size: 12px; color: #86909c">
              {{ account.server || "未知区服" }} · ID
              {{ account.roleId || account.role_id || "-" }}
            </div>
          </div>
          <n-space>
            <n-switch
              :value="Boolean(account.enabled)"
              @update:value="toggleServerAccount(account, $event)"
            />
            <n-button
              size="small"
              type="error"
              secondary
              @click="deleteServerAccount(account)"
            >
              删除
            </n-button>
          </n-space>
        </div>
        <n-empty
          v-if="serverAccounts.length === 0"
          description="服务器中还没有账号"
        />
      </n-space>
    </n-modal>

    <!-- Club Store Per-account Configuration Modal -->
    <n-modal
      v-model:show="showClubStoreConfigModal"
      preset="card"
      title="俱乐部商店账号配置"
      style="width: 94%; max-width: 1040px"
    >
      <n-space vertical :size="14">
        <n-alert type="info" :bordered="false">
          每个账号独立选择商品，未勾选的商品不会购买。目标数量不能超过官方限购；配置为空或账号停用时会跳过该账号。
        </n-alert>

        <n-tabs
          v-if="clubStoreConfigAccounts.length > 0"
          v-model:value="clubStoreConfigActiveAccountId"
          type="line"
          animated
        >
          <n-tab-pane
            v-for="account in clubStoreConfigAccounts"
            :key="account.id"
            :name="account.id"
            :tab="`${account.name} (${clubStoreAccountConfiguredCount(
              account.id,
            )})`"
          >
            <n-space vertical :size="12">
              <n-space align="center" justify="space-between" wrap>
                <n-space align="center">
                  <n-tag size="small" type="info">
                    已选
                    {{ clubStoreAccountConfiguredCount(account.id) }}
                    项
                  </n-tag>
                </n-space>
                <n-button
                  size="tiny"
                  type="error"
                  secondary
                  @click="clearClubStoreAccount(account.id)"
                >
                  清空该账号
                </n-button>
              </n-space>

              <n-tabs
                v-model:value="clubStoreConfigActiveStoreId"
                type="segment"
                size="small"
                class="club-store-tabs"
              >
                <n-tab-pane
                  v-for="group in clubStoreConfigGroups"
                  :key="group.storeId"
                  :name="String(group.storeId)"
                  :tab="`${group.name} ${
                    clubStoreGroupSelectedCount(account.id, group.storeId)
                      ? `(${clubStoreGroupSelectedCount(
                          account.id,
                          group.storeId,
                        )})`
                      : ''
                  }`"
                >
                  <n-space vertical :size="8">
                    <n-space justify="space-between" align="center">
                      <span class="club-store-tab-period">
                        {{
                          group.refreshPeriod === "weekly"
                            ? "每周刷新"
                            : "每月刷新"
                        }}
                      </span>
                      <n-space>
                        <n-button
                          size="tiny"
                          @click="
                            toggleClubStoreGroup(
                              account.id,
                              group.storeId,
                              true,
                            )
                          "
                        >
                          全选
                        </n-button>
                        <n-button
                          size="tiny"
                          @click="
                            toggleClubStoreGroup(
                              account.id,
                              group.storeId,
                              false,
                            )
                          "
                        >
                          清空
                        </n-button>
                      </n-space>
                    </n-space>
                    <div class="club-store-config-grid">
                      <div
                        v-for="item in group.items"
                        :key="item.goodsId"
                        class="club-store-config-card"
                        :class="{
                          selected: isClubStoreItemSelected(
                            account.id,
                            item.goodsId,
                          ),
                        }"
                      >
                        <div class="club-store-config-main">
                          <n-checkbox
                            :checked="
                              isClubStoreItemSelected(account.id, item.goodsId)
                            "
                            @update:checked="
                              (checked) =>
                                toggleClubStoreItem(
                                  account.id,
                                  item.goodsId,
                                  checked,
                                )
                            "
                          >
                            <strong>{{ item.name }}</strong>
                          </n-checkbox>
                          <n-input-number
                            v-if="
                              isClubStoreItemSelected(account.id, item.goodsId)
                            "
                            size="tiny"
                            :value="
                              clubStoreTargetQuantity(account.id, item.goodsId)
                            "
                            :min="1"
                            :max="item.limit"
                            :precision="0"
                            style="width: 76px"
                            @update:value="
                              (value) =>
                                updateClubStoreTargetQuantity(
                                  account.id,
                                  item.goodsId,
                                  value,
                                )
                            "
                          />
                        </div>
                        <span class="club-store-config-meta">
                          每次 {{ item.quantity }} · 限购 {{ item.limit }} ·
                          {{ item.costItemName }} × {{ item.unitPrice }}
                        </span>
                      </div>
                    </div>
                  </n-space>
                </n-tab-pane>
              </n-tabs>
            </n-space>
          </n-tab-pane>
        </n-tabs>

        <n-space justify="space-between" align="center" wrap>
          <n-button
            size="small"
            secondary
            @click="copyClubStoreProfileToAllAccounts"
          >
            复制当前配置到其他账号
          </n-button>
          <n-space>
            <n-button @click="showClubStoreConfigModal = false">取消</n-button>
            <n-button type="primary" @click="saveClubStoreProfiles">
              保存账号配置
            </n-button>
          </n-space>
        </n-space>
      </n-space>
    </n-modal>

    <!-- Task Modal -->
    <n-modal
      v-model:show="showTaskModal"
      preset="card"
      :title="editingTask ? '编辑定时任务' : '新增定时任务'"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">任务名称</label>
            <n-input
              v-model:value="taskForm.name"
              placeholder="请输入任务名称"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">运行类型</label>
            <n-radio-group
              v-model:value="taskForm.runType"
              :disabled="
                taskForm.selectedTasks.includes('nightmareChallenge') ||
                isClubStoreScheduledTask
              "
              @update:value="resetRunType"
            >
              <n-radio value="daily">每天固定时间</n-radio>
              <n-radio value="cron">Cron表达式</n-radio>
            </n-radio-group>
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'daily'">
            <label class="setting-label">运行时间</label>
            <n-time-picker v-model:value="taskForm.runTime" format="HH:mm" />
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'cron'">
            <label class="setting-label">Cron表达式</label>
            <n-input
              v-model:value="taskForm.cronExpression"
              placeholder="请输入Cron表达式"
              :readonly="
                taskForm.selectedTasks.includes('nightmareChallenge') ||
                isClubStoreScheduledTask
              "
              @input="parseCronExpression"
            />

            <!-- Cron表达式解析结果 -->
            <div class="cron-parser" v-if="taskForm.cronExpression">
              <div v-if="cronValidation.valid" class="cron-validation success">
                <n-text type="success">✓ {{ cronValidation.message }}</n-text>
              </div>
              <div v-else class="cron-validation error">
                <n-text type="error">✗ {{ cronValidation.message }}</n-text>
              </div>

              <!-- 未来执行时间 -->
              <div
                v-if="cronValidation.valid && cronNextRuns.length > 0"
                class="cron-next-runs"
              >
                <h4>未来5次执行时间：</h4>
                <ul>
                  <li v-for="(run, runIndex) in cronNextRuns" :key="runIndex">
                    {{ run }}
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择账号</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTokens">
                  全选
                </n-button>
                <n-button size="small" @click="deselectAllTokens">
                  全不选
                </n-button>
              </n-space>
            </div>

            <!-- 分组快速选择 (仅在定时任务中显示) -->
            <div style="margin-bottom: 12px">
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  margin-bottom: 8px;
                "
              >
                <div style="font-size: 12px; color: #86909c">
                  快速选择分组：
                </div>
                <n-button
                  type="primary"
                  size="tiny"
                  text
                  @click="showGroupManageModal = true"
                >
                  管理分组
                </n-button>
              </div>
              <div
                v-if="tokenGroups.length === 0"
                style="font-size: 12px; color: #ccc"
              >
                暂无分组
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
                  v-for="group in tokenGroups"
                  :key="group.id"
                  size="small"
                  :type="
                    isScheduleGroupSelected(group.id) ? 'primary' : 'default'
                  "
                  @click="toggleScheduleGroupSelection(group.id)"
                  :style="{
                    borderColor: group.color,
                  }"
                >
                  {{ group.name }}
                </n-button>
              </div>
            </div>

            <n-checkbox-group v-model:value="taskForm.selectedTokens">
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item
                  v-for="gameToken in scheduleTokens"
                  :key="gameToken.id"
                >
                  <n-checkbox :value="scheduleTokenValue(gameToken)">{{
                    gameToken.name
                  }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择任务</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTasks"> 全选 </n-button>
                <n-button size="small" @click="deselectAllTasks">
                  全不选
                </n-button>
              </n-space>
            </div>

            <n-checkbox-group
              :value="taskForm.selectedTasks"
              @update:value="updateTaskSelection"
            >
              <n-tabs
                type="line"
                animated
                size="small"
                pane-style="padding-top: 12px;"
                default-value="daily"
              >
                <n-tab-pane
                  v-for="group in taskGroupDefinitions"
                  :key="group.name"
                  :name="group.name"
                  :tab="group.label"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks[group.name]"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>

                <n-tab-pane
                  v-if="
                    groupedAvailableTasks.other &&
                    groupedAvailableTasks.other.length > 0
                  "
                  name="other"
                  tab="其他"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks.other"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>
              </n-tabs>
            </n-checkbox-group>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('batchApplyLegion')"
            class="setting-item"
          >
            <label class="setting-label">目标俱乐部ID</label>
            <n-input-number
              v-model:value="taskForm.legionApplyTargetId"
              placeholder="请输入目标俱乐部ID"
              :min="1"
              clearable
            />
            <div style="font-size: 12px; color: #86909c">
              定时执行“批量申请俱乐部”时会对所有选中账号申请这个俱乐部。
            </div>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('nightmareChallenge')"
            class="setting-item"
          >
            <label class="setting-label">自动十殿序列</label>
            <n-alert type="info" :bordered="false">
              按十殿配置页顺序执行所有启用队伍，关闭的队伍自动跳过。跨周队伍在周日
              23:50
              自动启动；异常停止后可点击任务的“执行”立即重跑完整自动序列，并延续未完成状态。
            </n-alert>
            <div style="font-size: 12px; color: #86909c">
              当前启用队伍：{{
                enabledNightmareTeamNames || "无"
              }}。自动十殿固定使用 <code>50 23 * * 0</code>。
            </div>
            <n-button
              size="tiny"
              type="warning"
              secondary
              style="margin-top: 6px"
              @click="openNightmareConfig"
            >
              打开十殿配置
            </n-button>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('batchArenaClearTickets')"
            class="setting-item"
          >
            <label class="setting-label">竞技场清票最多执行次数</label>
            <n-input-number
              v-model:value="taskForm.arenaTicketCount"
              :min="1"
              :max="100"
              :precision="0"
              style="width: 180px"
            />
            <div style="font-size: 12px; color: #86909c">
              每个定时任务独立保存。实际次数不超过当前咸神门票；无论胜负或单场异常都会继续，单次最多
              100 次。竞技场仅在上海时间 06:00-22:00
              开放，其他时间会记录日志并跳过。
            </div>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('clubMonthlyStorePurchase')"
            class="setting-item"
          >
            <label class="setting-label">购买俱乐部月度商品</label>
            <n-alert type="info" :bordered="false">
              只读取助威商店、金盐宝商店和盐晶商店的账号配置。固定每月 1 日
              00:00 执行，已满限购的商品会跳过。
            </n-alert>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('clubWeeklyStorePurchase')"
            class="setting-item"
          >
            <label class="setting-label">购买俱乐部周商品</label>
            <n-alert type="info" :bordered="false">
              只读取盐锭商店的账号配置。固定每周一 00:00
              执行，按服务器当前周已购数量补差。
            </n-alert>
          </div>
          <div v-if="isClubStoreScheduledTask" class="setting-item">
            <div style="font-size: 12px; color: #86909c">
              月度商品和周商品必须分别创建定时任务，请通过页面顶部“俱乐部商店配置”统一配置全部服务器账号。
            </div>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('nightmareAutoLottery')"
            class="setting-item"
          >
            <label class="setting-label">十殿领取铃铛并自动寻宝</label>
            <n-alert type="info" :bordered="false">
              先领取本周已通关铃铛，再用完免费寻宝次数；每完成 5
              次会自动领取额外机会。不会购买付费次数。
            </n-alert>
          </div>
          <div
            v-if="taskForm.selectedTasks.includes('nightmareCharmPurchase')"
            class="setting-item"
          >
            <label class="setting-label">抢符咒层级与目标数量</label>
            <div class="charm-layer-grid">
              <div
                v-for="layer in charmLayerOptions"
                :key="layer.value"
                class="charm-layer-row"
              >
                <n-checkbox
                  :checked="taskForm.charmLayers.includes(layer.value)"
                  @update:checked="
                    (checked) => toggleTaskCharmLayer(layer.value, checked)
                  "
                >
                  {{ layer.label }}
                </n-checkbox>
                <n-input-number
                  v-model:value="taskForm.charmTargets[layer.value]"
                  :min="1"
                  :max="50"
                  :precision="0"
                  :disabled="!taskForm.charmLayers.includes(layer.value)"
                  clearable
                  placeholder="默认 1 张"
                  style="width: 140px"
                />
              </div>
            </div>
            <div style="font-size: 12px; color: #86909c">
              每个定时任务独立保存。未勾选的层不会查询、购买或记录未抢到警告；数量留空时按
              1 张处理。
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTaskModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveTask">保存</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Batch Settings Modal -->
    <n-modal
      v-model:show="showBatchSettingsModal"
      preset="card"
      title="任务设置"
      style="width: 90%; max-width: 700px"
    >
      <div class="settings-content">
        <n-grid :cols="2" :x-gap="24">
          <!-- 左列：批量操作设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >批量操作设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">开箱数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.boxCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">钓鱼数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.fishCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">招募数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.recruitCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认宝箱类型</label>
                <n-select
                  v-model:value="batchSettings.defaultBoxType"
                  :options="boxTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认鱼竿类型</label>
                <n-select
                  v-model:value="batchSettings.defaultFishType"
                  :options="fishTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">按积分开箱目标</label>
                <n-input-number
                  v-model:value="batchSettings.targetBoxPoints"
                  :min="1"
                  :max="1000000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">梦境商品购买配置</label>
                <n-button size="small" @click="openDreamBuyModal"
                  >点击配置</n-button
                >
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >功法赠送设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">接收者ID</label>
                <n-input-number
                  v-model:value="batchSettings.receiverId"
                  placeholder="ID"
                  size="small"
                  style="width: 100px"
                  :show-button="false"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">密码</label>
                <n-input
                  v-model:value="batchSettings.password"
                  type="password"
                  placeholder="密码"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
          <!-- 右列：延迟与连接设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >延迟设置(ms)</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">命令延迟</label>
                <n-input-number
                  v-model:value="batchSettings.commandDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">任务间延迟</label>
                <n-input-number
                  v-model:value="batchSettings.taskDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">操作延迟</label>
                <n-input-number
                  v-model:value="batchSettings.actionDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">战斗延迟</label>
                <n-input-number
                  v-model:value="batchSettings.battleDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">刷新延迟</label>
                <n-input-number
                  v-model:value="batchSettings.refreshDelay"
                  :min="500"
                  :max="3000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">长延迟</label>
                <n-input-number
                  v-model:value="batchSettings.longDelay"
                  :min="1000"
                  :max="10000"
                  :step="500"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >连接设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大并发数</label>
                <n-input-number
                  v-model:value="batchSettings.maxActive"
                  :min="1"
                  :max="20"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">连接超时(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.connectionTimeout"
                  :min="1000"
                  :max="30000"
                  :step="1000"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">重连等待(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.reconnectDelay"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >系统设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">列表每行数量</label>
                <n-input-number
                  v-model:value="batchSettings.tokenListColumns"
                  :min="1"
                  :max="10"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大日志条目</label>
                <n-input-number
                  v-model:value="batchSettings.maxLogEntries"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
        </n-grid>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showBatchSettingsModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveBatchSettings"
            >保存设置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- War Guess Modal -->
    <n-modal
      v-model:show="showWarGuessModal"
      preset="card"
      title="月赛助威"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div class="settings-grid" style="display: block">
          <div
            style="
              margin-bottom: 16px;
              display: flex;
              align-items: center;
              gap: 12px;
            "
          >
            <span style="font-size: 16px">拍手器:</span>
            <n-input-number
              v-model:value="warGuessCoin"
              placeholder="拍手器"
              :min="1"
              :max="20"
              style="width: 120px"
            >
            </n-input-number>
            <n-button
              type="primary"
              @click="handleWarGuessCheer"
              :disabled="!selectedWarGuessLegionId || isRunning"
            >
              助威
            </n-button>
            <n-button
              type="success"
              @click="handleWarGuessClaimRewards"
              :disabled="selectedTokens.length === 0 || isRunning"
            >
              领取月赛奖励
            </n-button>
            <n-button @click="fetchWarGuessRank" :loading="warGuessLoading">
              刷新数据
            </n-button>
          </div>

          <n-data-table
            :columns="warGuessColumns"
            :data="warGuessList"
            :loading="warGuessLoading"
            :row-key="(row) => row.id"
            :checked-row-keys="
              selectedWarGuessLegionId ? [selectedWarGuessLegionId] : []
            "
            @update:checked-row-keys="
              (keys) => (selectedWarGuessLegionId = keys[0])
            "
            :row-props="warGuessRowProps"
            style="height: 400px; flex: 1"
            flex-height
          />
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showWarGuessModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Batch Apply Legion Modal -->
    <n-modal
      v-model:show="showApplyLegionModal"
      preset="card"
      title="批量申请俱乐部"
      style="width: 90%; max-width: 720px"
    >
      <div class="settings-content">
        <div class="settings-grid" style="display: block">
          <div
            style="
              margin-bottom: 16px;
              display: flex;
              align-items: center;
              gap: 12px;
              flex-wrap: wrap;
            "
          >
            <span style="font-size: 16px">俱乐部ID:</span>
            <n-input-number
              v-model:value="applyLegionTargetId"
              placeholder="请输入俱乐部ID"
              :min="1"
              clearable
              style="width: 180px"
            />
            <n-button
              @click="fetchApplyLegionTargetInfo"
              :loading="applyLegionLoading"
            >
              查询俱乐部
            </n-button>
            <n-button
              type="primary"
              @click="handleBatchApplyLegion"
              :disabled="!applyLegionPreview?.id || isRunning"
            >
              发起申请
            </n-button>
          </div>

          <div
            style="
              margin-bottom: 12px;
              padding: 12px;
              border-radius: 8px;
              background: #f8f9fa;
              border: 1px solid #e9ecef;
              color: #666;
            "
          >
            仅会对当前未加入俱乐部的账号发申请，已加入任意俱乐部的账号会自动跳过。
          </div>

          <n-alert
            v-if="applyLegionError"
            type="error"
            :show-icon="true"
            style="margin-bottom: 16px"
          >
            {{ applyLegionError }}
          </n-alert>

          <div
            v-if="applyLegionPreview"
            style="
              display: flex;
              gap: 16px;
              align-items: flex-start;
              padding: 16px;
              border: 1px solid #e5e7eb;
              border-radius: 10px;
              background: white;
            "
          >
            <img
              :src="applyLegionPreview.logo || ''"
              alt="俱乐部头像"
              style="
                width: 64px;
                height: 64px;
                border-radius: 50%;
                object-fit: cover;
                background: #f3f4f6;
                border: 1px solid #e5e7eb;
              "
            />
            <div style="flex: 1; min-width: 0">
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  gap: 12px;
                  flex-wrap: wrap;
                  margin-bottom: 8px;
                "
              >
                <div style="font-size: 18px; font-weight: 600">
                  {{ applyLegionPreview.name }}
                </div>
                <n-tag type="info">ID: {{ applyLegionPreview.id }}</n-tag>
              </div>
              <div
                style="display: flex; gap: 16px; flex-wrap: wrap; color: #666"
              >
                <span>等级: {{ applyLegionPreview.level || 0 }}</span>
                <span>成员数: {{ applyLegionPreview.memberCount || 0 }}</span>
                <span v-if="applyLegionPreview.chairmanName">
                  会长: {{ applyLegionPreview.chairmanName }}
                </span>
              </div>
              <div
                v-if="applyLegionPreview.notice"
                style="margin-top: 10px; color: #666; line-height: 1.5"
              >
                公告: {{ applyLegionPreview.notice }}
              </div>
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showApplyLegionModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Token Group Management Modal -->
    <n-modal
      v-model:show="showGroupManageModal"
      preset="card"
      title="分组管理"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <!-- 创建新分组 -->
        <n-divider title-placement="left" style="margin: 0 0 16px 0">
          创建新分组
        </n-divider>
        <div style="margin-bottom: 24px">
          <div
            style="
              display: flex;
              gap: 12px;
              align-items: center;
              margin-bottom: 12px;
              flex-wrap: wrap;
            "
          >
            <n-input
              v-model:value="newGroupName"
              placeholder="输入分组名称"
              style="width: 200px"
              size="small"
            />
            <div style="display: flex; gap: 8px; align-items: center">
              <span style="font-size: 12px">选择颜色:</span>
              <div style="display: flex; gap: 6px">
                <div
                  v-for="slotColor in groupColors"
                  :key="slotColor"
                  :style="{
                    width: '24px',
                    height: '24px',
                    backgroundColor: slotColor,
                    borderRadius: '4px',
                    border:
                      newGroupColor === slotColor
                        ? '3px solid #000'
                        : '2px solid #ddd',
                    cursor: 'pointer',
                    transition: 'transform 0.2s',
                  }"
                  @click="newGroupColor = slotColor"
                  @mouseover="$event.target.style.transform = 'scale(1.1)'"
                  @mouseleave="$event.target.style.transform = 'scale(1)'"
                />
              </div>
            </div>
            <n-button type="primary" size="small" @click="createNewGroup">
              创建分组
            </n-button>
          </div>

          <!-- 选择包含的账号 -->
          <div
            style="
              background: #f9f9f9;
              padding: 12px;
              border-radius: 8px;
              border: 1px solid #eee;
            "
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                margin-bottom: 8px;
              "
            >
              <span style="font-size: 13px; font-weight: bold"
                >包含账号 ({{ newGroupSelectedTokens.length }})</span
              >
              <n-space size="small">
                <n-button size="tiny" @click="selectAllNewGroup">全选</n-button>
                <n-button size="tiny" @click="deselectAllNewGroup"
                  >全不选</n-button
                >
              </n-space>
            </div>
            <div style="max-height: 150px; overflow-y: auto">
              <n-checkbox-group v-model:value="newGroupSelectedTokens">
                <n-grid :cols="3" :x-gap="12" :y-gap="8">
                  <n-grid-item
                    v-for="gameToken in sortedTokens"
                    :key="gameToken.id"
                  >
                    <n-checkbox :value="gameToken.id">{{
                      gameToken.name
                    }}</n-checkbox>
                  </n-grid-item>
                </n-grid>
              </n-checkbox-group>
            </div>
          </div>
        </div>

        <!-- 分组列表 -->
        <n-divider title-placement="left" style="margin: 0 0 16px 0">
          分组列表
        </n-divider>
        <div
          style="
            max-height: 500px;
            overflow-y: auto;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
            padding: 12px;
          "
        >
          <div
            v-for="group in tokenGroups"
            :key="group.id"
            style="
              padding: 12px;
              border: 1px solid #e5e7eb;
              border-radius: 6px;
              margin-bottom: 12px;
              background: #fafafa;
            "
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: flex-start;
                gap: 12px;
              "
            >
              <div style="flex: 1">
                <!-- 编辑模式 -->
                <div
                  v-if="editingGroupId === group.id"
                  style="display: flex; gap: 8px"
                >
                  <n-input
                    v-model:value="editingGroupName"
                    placeholder="分组名称"
                    size="small"
                    style="width: 150px"
                  />
                  <div style="display: flex; gap: 6px; align-items: center">
                    <div
                      v-for="slotColor in groupColors"
                      :key="slotColor"
                      :style="{
                        width: '20px',
                        height: '20px',
                        backgroundColor: slotColor,
                        borderRadius: '4px',
                        border:
                          editingGroupColor === slotColor
                            ? '3px solid #000'
                            : '2px solid #ddd',
                        cursor: 'pointer',
                      }"
                      @click="editingGroupColor = slotColor"
                    />
                  </div>
                  <n-button
                    size="small"
                    type="primary"
                    @click="saveEditGroup"
                    style="width: 60px"
                  >
                    保存
                  </n-button>
                  <n-button
                    size="small"
                    @click="cancelEditGroup"
                    style="width: 60px"
                  >
                    取消
                  </n-button>
                </div>
                <!-- 显示模式 -->
                <div v-else>
                  <div
                    style="
                      display: flex;
                      align-items: center;
                      gap: 8px;
                      margin-bottom: 8px;
                    "
                  >
                    <div
                      :style="{
                        width: '16px',
                        height: '16px',
                        backgroundColor: group.color,
                        borderRadius: '3px',
                      }"
                    />
                    <span style="font-weight: 500; font-size: 14px">
                      {{ group.name }}
                    </span>
                    <n-tag size="small" type="info">
                      {{ getValidGroupTokenIds(group.id).length }} 个账号
                    </n-tag>
                  </div>
                  <div
                    style="
                      display: flex;
                      gap: 4px;
                      flex-wrap: wrap;
                      margin-bottom: 8px;
                    "
                  >
                    <div
                      v-for="tokenId in getValidGroupTokenIds(group.id)"
                      :key="tokenId"
                      style="
                        padding: 2px 8px;
                        background: white;
                        border: 1px solid #ddd;
                        border-radius: 4px;
                        font-size: 12px;
                        display: flex;
                        align-items: center;
                        gap: 4px;
                      "
                    >
                      {{ tokens.find((t) => t.id === tokenId)?.name }}
                      <n-button
                        size="tiny"
                        type="error"
                        text
                        @click="removeTokenFromSelectedGroup(group.id, tokenId)"
                      >
                        ×
                      </n-button>
                    </div>
                  </div>
                  <!-- 添加token到分组 -->
                  <div style="margin-bottom: 8px">
                    <n-select
                      placeholder="添加账号到分组"
                      size="small"
                      filterable
                      :options="
                        tokens
                          .filter(
                            (t) =>
                              !getValidGroupTokenIds(group.id).includes(t.id),
                          )
                          .map((t) => ({ label: t.name, value: t.id }))
                      "
                      @update:value="
                        (tokenId) => {
                          if (tokenId) {
                            addTokenToSelectedGroup(group.id, tokenId);
                          }
                        }
                      "
                    />
                  </div>
                </div>
              </div>

              <!-- 操作按钮 -->
              <div
                style="display: flex; gap: 8px"
                v-if="editingGroupId !== group.id"
              >
                <n-button size="small" @click="startEditGroup(group.id)">
                  编辑
                </n-button>
                <n-button
                  size="small"
                  type="error"
                  @click="deleteGroup(group.id)"
                >
                  删除
                </n-button>
              </div>
            </div>
          </div>

          <div
            v-if="tokenGroups.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无分组，请创建一个新分组
          </div>
        </div>

        <!-- 关闭按钮 -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showGroupManageModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <n-modal
      v-model:show="showArenaClearModal"
      preset="card"
      title="竞技场清票"
      style="width: 90%; max-width: 440px"
    >
      <n-space vertical :size="14">
        <div>
          <div class="setting-label">最多执行次数</div>
          <n-input-number
            v-model:value="arenaClearCount"
            :min="1"
            :max="100"
            :precision="0"
            style="width: 180px"
          />
        </div>
        <n-alert type="info" :bordered="false">
          实际次数取“目标次数”和当前咸神门票的较小值，单次最多 100
          次。无论战斗胜负或单场异常都会继续下一场，结束后恢复执行前的竞技场阵容。
        </n-alert>
        <n-space justify="end">
          <n-button @click="showArenaClearModal = false">取消</n-button>
          <n-button
            type="primary"
            :loading="isRunning"
            :disabled="selectedTokens.length === 0"
            @click="handleArenaClearTickets"
          >
            开始清票
          </n-button>
        </n-space>
      </n-space>
    </n-modal>

    <NightmareConfigModal
      v-model:show="showNightmareConfig"
      :settings="batchSettings.nightmare"
      :accounts="serverAccounts"
      @saved="handleNightmareSettingsSaved"
    />
  </div>
</template>

<script setup>
import { Settings } from "@vicons/ionicons5";

import { useDialog, useMessage } from "naive-ui";
// Import required dependencies
import {
  computed,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import {
  CLUB_MONTHLY_STORE_SCHEDULE,
  CLUB_WEEKLY_STORE_SCHEDULE,
  deleteServerSchedule,
  loadServerBatchSettings,
  loadServerSchedules,
  loadServerTaskLogs,
  loadServerTaskRuntime,
  loadWeeklyActivityState,
  previewServerCron,
  requestBatchServer,
  runServerSchedule,
  runServerStudy,
  saveServerBatchSettings,
  saveServerSchedule,
  setServerScheduleEnabled,
} from "@/api/batchSchedules";
import {
  startNightmareLottery,
  startNightmareStarChallenge,
  startNightmareStarLottery,
} from "@/api/nightmare";
import NightmareConfigModal from "@/components/Nightmare/NightmareConfigModal.vue";
import useIndexedDB from "@/hooks/useIndexedDB";
import { $emit } from "@/stores/events/index.ts";
import { gameTokens, tokenGroups, useTokenStore } from "@/stores/tokenStore";
// Import batch task modules
import {
  addTaskSaveLog,
  availableTasks,
  bossTimesOptions,
  // Constants
  boxTypeOptions,
  calculateMonthProgress,
  calculateNextExecutionTime,
  createTasksApex,
  createTasksArena,
  createTasksBottle,
  createTasksCampChallenge,
  createTasksDungeon,
  createTasksFootball,
  // Task factories
  createTasksHangUp,
  createTasksItem,
  createTasksLegacy,
  createTasksStore,
  createTasksTower,
  createTasksXuanwuBlessing,
  fishTypeOptions,
  formationOptions,
  formatLogTime,
  formatTimeDifference,
  getTodayStartSec,
  isTodayAvailable,
  pickArenaTargetId,
} from "@/utils/batch";
import {
  blackMarketItemCatalog,
  createBlackMarketPurchaseEntry,
  defaultBlackMarketPurchaseList,
  normalizeBlackMarketPurchaseList,
} from "@/utils/batch/blackMarketConfig";
import { calculateBatchProgress } from "@/utils/batchProgress";
import {
  clearBrowserLogContext,
  flushBrowserLogs,
  queueBrowserLog,
  setBrowserLogContext,
  startBrowserLogPersistence,
  stopBrowserLogPersistence,
} from "@/utils/browserLogPersistence";
import { DailyTaskRunner } from "@/utils/dailyTaskRunner";
import { goldItemsConfig, merchantConfig } from "@/utils/dreamConstants";
import { selectLastTaskRunLogs } from "@/utils/lastTaskRunLogs";
import { LOG_TYPE_FILTER_OPTIONS, matchesLogType } from "@/utils/logTypeFilter";
import { ensureManualLease, releaseManualLease } from "@/utils/manualLease";
import { readNasTokenIdMap } from "@/utils/nasTokenBootstrap";
import {
  cloneNightmareSettings,
  defaultNightmareCharmSettings,
  defaultNightmareSettings,
} from "@/utils/nightmare";
import { confirmScheduledTaskDeletion } from "@/utils/scheduledTaskDeletion";
import {
  getScheduleTokenValue,
  hasSelectedScheduleTokens,
  mapLocalTokenIdsToScheduleIds,
} from "@/utils/scheduleTokenSelection";
import {
  buildTokenSyncNotice,
  syncLocalTokensToServer,
} from "@/utils/serverTokenSync";
import { sortScheduledTasks } from "@/utils/sortScheduledTasks";
import {
  DEFAULT_WEIRD_TOWER_MAX_CLIMB,
  MAX_WEIRD_TOWER_MAX_CLIMB,
} from "@/utils/towerClimbLimit.js";
import { isScheduledTaskAllowedInWeeklyWindow } from "@/utils/weeklyScheduledTask";
import {
  CLUB_MONTHLY_STORE_IDS,
  CLUB_STORE_DEFINITIONS,
  CLUB_STORE_ITEMS,
  CLUB_WEEKLY_STORE_IDS,
  getClubStoreItem,
} from "../../render-backend/lib/clubStoreCatalog.js";
import {
  normalizeClubStoreProfile,
  normalizeClubStoreProfiles,
  resolveClubStoreProfile,
} from "../../render-backend/lib/clubStoreProfiles.js";

// Initialize token store, message service, and task runner
const tokenStore = useTokenStore();
const { getArrayBuffer: getRefreshCredentialBin } = useIndexedDB();
const message = useMessage();
const dialog = useDialog();
const weirdTowerMaxClimb = ref(DEFAULT_WEIRD_TOWER_MAX_CLIMB);

// 排序配置（从localStorage读取，与TokenImport共享）
const savedSortConfig = localStorage.getItem("tokenSortConfig");
const sortConfig = ref(
  savedSortConfig
    ? JSON.parse(savedSortConfig)
    : {
        field: "createdAt", // 排序字段：name, server, createdAt, lastUsed
        direction: "asc", // 排序方向：asc, desc
      },
);

// 计算属性 - 从gameData中获取塔相关信息

// 排序后的游戏角色Token列表
const sortedTokens = computed(() => {
  return [...tokenStore.gameTokens].sort((tokenA, tokenB) => {
    let valueA, valueB;

    // 根据排序字段获取比较值
    switch (sortConfig.value.field) {
      case "name":
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
        break;
      case "server":
        valueA = tokenA.server?.toLowerCase() || "";
        valueB = tokenB.server?.toLowerCase() || "";
        break;
      case "createdAt":
        valueA = new Date(tokenA.createdAt || 0).getTime();
        valueB = new Date(tokenB.createdAt || 0).getTime();
        break;
      case "lastUsed":
        valueA = new Date(tokenA.lastUsed || 0).getTime();
        valueB = new Date(tokenB.lastUsed || 0).getTime();
        break;
      default:
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
    }

    // 根据排序方向比较值
    if (valueA < valueB) {
      return sortConfig.value.direction === "asc" ? -1 : 1;
    }
    if (valueA > valueB) {
      return sortConfig.value.direction === "asc" ? 1 : -1;
    }
    return 0;
  });
});

// 切换排序
const toggleSort = (field) => {
  if (sortConfig.value.field === field) {
    // 如果点击的是当前排序字段，则切换排序方向
    sortConfig.value.direction =
      sortConfig.value.direction === "asc" ? "desc" : "asc";
  } else {
    // 如果点击的是新的排序字段，则默认升序
    sortConfig.value.field = field;
    sortConfig.value.direction = "asc";
  }

  // 保存排序设置到localStorage
  localStorage.setItem("tokenSortConfig", JSON.stringify(sortConfig.value));
};

// 获取排序图标
const getSortIcon = (field) => {
  if (sortConfig.value.field !== field) return null;
  return sortConfig.value.direction === "asc" ? "↑" : "↓";
};

const tokens = computed(() => tokenStore.gameTokens);
const weeklyActivityState = ref(null);
const ismengjingActivityOpen = computed(() => {
  const day = new Date().getDay();
  return day === 0 || day === 1 || day === 3 || day === 4;
});
const isarenaActivityOpen = computed(() => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "hour")?.value,
  );
  return hour >= 6 && hour < 22;
});

const isWeirdTowerActivityOpen = computed(
  () => weeklyActivityState.value?.canClimbWeirdTower === true,
);
const isWeirdTowerMaintenanceOpen = computed(
  () => weeklyActivityState.value?.canMaintainWeirdTower === true,
);

const selectedTokens = ref([]);
const showArenaClearModal = ref(false);
const arenaClearCount = ref(100);
const tokenStatus = ref({}); // { tokenId: 'waiting' | 'running' | 'completed' | 'failed' }
const isRunning = ref(false);
const shouldStop = ref(false);

// =====================
// Token分组管理状态
// =====================
const showGroupManageModal = ref(false);

const selectedGroups = ref([]); // 选中的分组ID列表
const newGroupName = ref("");
const newGroupColor = ref("#1677ff");
const newGroupSelectedTokens = ref([]); // 新建分组时选中的Token ID列表
const editingGroupId = ref(null);
const editingGroupName = ref("");
const editingGroupColor = ref("");
const groupColors = [
  "#1677ff", // 蓝色
  "#52c41a", // 绿色
  "#faad14", // 橙色
  "#f5222d", // 红色
  "#722ed1", // 紫色
  "#13c2c2", // 青色
  "#eb2f96", // 粉色
  "#fa8c16", // 赤红色
];

// ======================
// War Guess Feature
// ======================
const showWarGuessModal = ref(false);
const warGuessList = ref([]);
const warGuessLoading = ref(false);
const warGuessCoin = ref(20);
const selectedWarGuessLegionId = ref(null);

const formatPower = (power) => {
  if (!power) return "0";
  if (power >= 100000000) {
    return `${(power / 100000000).toFixed(2)}亿`;
  }
  if (power >= 10000) {
    return `${(power / 10000).toFixed(2)}万`;
  }
  return power.toString();
};

const warGuessColumns = [
  {
    type: "selection",
    multiple: false,
  },
  { title: "ID", key: "id", width: 100 },
  {
    title: "头像",
    key: "logo",
    render(row) {
      return h("img", {
        src: row.logo,
        style: { width: "30px", height: "30px", borderRadius: "50%" },
      });
    },
    width: 60,
  },
  { title: "区服", key: "serverId", width: 80 },
  { title: "俱乐部", key: "name", width: 120 },
  {
    title: "战力",
    key: "power",
    render(row) {
      return formatPower(row.power);
    },
    width: 100,
  },
  { title: "红淬", key: "quenchNum" },
  { title: "已助威", key: "guessNum" },
  {
    title: "总热度",
    key: "totalNum",
    render(row) {
      return formatPower(row.totalNum || 0);
    },
    width: 100,
  },
];

const warGuessRowProps = (row) => {
  return {
    style: "cursor: pointer",
    onClick: () => {
      selectedWarGuessLegionId.value = row.id;
    },
  };
};

const openWarGuessModal = () => {
  showWarGuessModal.value = true;
  // Reset selection
  selectedWarGuessLegionId.value = null;
  warGuessList.value = [];

  if (selectedTokens.value.length > 0) {
    fetchWarGuessRank();
  }
};

const fetchWarGuessRank = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择一个账号用于获取月赛助威数据");
    return;
  }

  const tokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === tokenId);

  warGuessLoading.value = true;
  let ownsSlot = false;
  try {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在使用 ${token.name} 获取月赛助威数据...`,
      type: "info",
    });

    await ensureConnection(tokenId, 2, (owned) => {
      ownsSlot = owned;
    });

    // Fetch rank
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "warguess_getrank",
      { bfId: "" },
      5000,
    );

    if (res && res.list) {
      let list = [];
      if (Array.isArray(res.list)) {
        list = res.list;
      } else {
        list = Object.values(res.list);
      }

      // Sort by totalNum desc
      warGuessList.value = list
        .sort((a, b) => (b.totalNum || 0) - (a.totalNum || 0))
        .slice(0, 20);
    } else {
      message.warning("获取月赛助威数据为空");
    }
  } catch (error) {
    console.error("Fetch rank error:", error);
    message.error(`获取月赛助威数据失败: ${error.message}`);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `获取月赛助威数据失败: ${error.message}`,
      type: "error",
    });
  } finally {
    warGuessLoading.value = false;
    tokenStore.closeWebSocketConnection(tokenId);
    if (ownsSlot) releaseConnectionSlot();
    await releaseManualLease();
  }
};

const handleWarGuessCheer = async () => {
  if (!selectedWarGuessLegionId.value) {
    message.warning("请先选择一个俱乐部");
    return;
  }
  // Close modal
  showWarGuessModal.value = false;
  // Call the batch function
  await batchWarGuessCheer(selectedWarGuessLegionId.value, warGuessCoin.value);
};

const handleWarGuessClaimRewards = async () => {
  await batchWarGuessClaimRewards();
};

// ======================
// Batch Apply Legion Feature
// ======================
const showApplyLegionModal = ref(false);
const applyLegionTargetId = ref(null);
const applyLegionPreview = ref(null);
const applyLegionLoading = ref(false);
const applyLegionError = ref("");

const openApplyLegionModal = () => {
  showApplyLegionModal.value = true;
  applyLegionError.value = "";
  applyLegionPreview.value = null;
};

const fetchApplyLegionTargetInfo = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择一个账号用于查询俱乐部");
    return;
  }

  if (!applyLegionTargetId.value) {
    message.warning("请先输入俱乐部ID");
    return;
  }

  const tokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === tokenId);

  applyLegionLoading.value = true;
  applyLegionError.value = "";
  applyLegionPreview.value = null;
  let ownsSlot = false;

  try {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在使用 ${token.name} 查询俱乐部 ${applyLegionTargetId.value}...`,
      type: "info",
    });

    await ensureConnection(tokenId, 2, (owned) => {
      ownsSlot = owned;
    });

    applyLegionPreview.value = await queryLegionById(
      tokenId,
      applyLegionTargetId.value,
    );

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `已查询到目标俱乐部: ${applyLegionPreview.value.name} (${applyLegionPreview.value.id})`,
      type: "success",
    });
  } catch (error) {
    console.error("Fetch legion info error:", error);
    applyLegionError.value = error.message || "查询俱乐部失败";
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `查询俱乐部失败: ${applyLegionError.value}`,
      type: "error",
    });
    message.error(applyLegionError.value);
  } finally {
    applyLegionLoading.value = false;
    tokenStore.closeWebSocketConnection(tokenId);
    if (ownsSlot) releaseConnectionSlot();
    await releaseManualLease();
  }
};

const handleBatchApplyLegion = async () => {
  if (!applyLegionPreview.value?.id) {
    message.warning("请先查询并确认目标俱乐部");
    return;
  }

  showApplyLegionModal.value = false;
  await batchApplyLegion(applyLegionPreview.value.id);
};

// Settings Modal State
const showSettingsModal = ref(false);
const currentSettingsTokenId = ref(null);
const currentSettingsTokenName = ref("");
const currentSettings = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Task Template State
const showTaskTemplateModal = ref(false);
const showApplyTemplateModal = ref(false);
const showTemplateManagerModal = ref(false);
const showAccountTemplateModal = ref(false);
const taskTemplates = ref([]);
const selectedTemplateId = ref(null);
const selectedTokensForApply = ref([]);
const currentTemplateName = ref("");
const currentTemplateId = ref(null); // 用于编辑现有模板
const currentTemplate = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Account Template References
const accountTemplateReferences = ref([]);
const filteredAccountTemplates = ref([]);
const selectedTemplateForFilter = ref(null);

// Computed for Apply Template
const isAllSelectedForApply = computed(() => {
  return (
    selectedTokensForApply.value.length === sortedTokens.value.length &&
    sortedTokens.value.length > 0
  );
});

const isIndeterminateForApply = computed(() => {
  return (
    selectedTokensForApply.value.length > 0 &&
    selectedTokensForApply.value.length < sortedTokens.value.length
  );
});

// Computed for Template Manager
const filteredTaskTemplates = computed(() => {
  return taskTemplates.value;
});

// Helper Modal State
const showHelperModal = ref(false);
const helperType = ref("box"); // 'box' | 'fish' | 'recruit'
const helperSettings = reactive({
  boxType: 2001,
  fishType: 1,
  count: 100,
  targetPoints: 1000,
});

const helperModalTitle = computed(() => {
  const titles = {
    box: "批量开宝箱",
    fish: "批量钓鱼",
    recruit: "批量招募",
    pointsBox: "按积分开箱",
  };
  return titles[helperType.value] || "批量助手";
});

// Batch Settings State
const showBatchSettingsModal = ref(false);
const showNightmareConfig = ref(false);
const startingNightmareStarChallenge = ref(false);
const startingNightmareLottery = ref(false);
const startingNightmareStarLottery = ref(false);

const defaultDreamPurchaseList = [];
for (const merchantId in goldItemsConfig) {
  goldItemsConfig[merchantId].forEach((index) => {
    defaultDreamPurchaseList.push(`${merchantId}-${index}`);
  });
}

const createDefaultBlackMarketPurchaseList = () =>
  defaultBlackMarketPurchaseList.map((item) => ({ ...item }));

const blackMarketItemOptions = blackMarketItemCatalog.map((item) => ({
  label: `${item.label} (${item.itemId})`,
  value: item.itemId,
}));

const batchSettings = reactive({
  dreamPurchaseList: defaultDreamPurchaseList,
  blackMarketPurchaseList: createDefaultBlackMarketPurchaseList(),
  boxCount: 100,
  fishCount: 100,
  recruitCount: 100,
  cdkCodes: "",
  cdkPlatformType: "h5",
  defaultBoxType: 2001,
  defaultFishType: 1,
  targetBoxPoints: 1000,
  receiverId: "",
  password: "",
  tokenListColumns: 2,
  // 延迟配置（毫秒）
  commandDelay: 500, // 命令间延迟
  taskDelay: 500, // 任务间延迟
  actionDelay: 300, // 一般操作延迟（开箱、钓鱼、招募等）
  battleDelay: 500, // 战斗延迟（竞技场等）
  refreshDelay: 1000, // 刷新延迟
  longDelay: 3000, // 长延迟（功法赠送等）
  // 其他配置
  maxActive: 2,
  connectionTimeout: 10000,
  reconnectDelay: 1000,
  maxLogEntries: 1000,
  nightmare: cloneNightmareSettings(defaultNightmareSettings),
  clubStoreProfiles: {},
  // 页面刷新配置
  enableRefresh: false,
  refreshInterval: 360, // 分钟
});

// Load batch settings from the server with a local cache fallback.
const loadBatchSettings = async ({ fromServer = false } = {}) => {
  try {
    const saved = localStorage.getItem("batchSettings");
    if (saved) {
      const parsed = JSON.parse(saved);
      Object.assign(batchSettings, parsed);
    }
    batchSettings.cdkCodes = batchSettings.cdkCodes || "";
    batchSettings.cdkPlatformType = batchSettings.cdkPlatformType || "h5";
    batchSettings.nightmare = cloneNightmareSettings(
      batchSettings.nightmare || defaultNightmareSettings,
    );
    batchSettings.blackMarketPurchaseList = normalizeBlackMarketPurchaseList(
      batchSettings.blackMarketPurchaseList?.length
        ? batchSettings.blackMarketPurchaseList
        : createDefaultBlackMarketPurchaseList(),
    );
    batchSettings.clubStoreProfiles = normalizeClubStoreProfiles(
      batchSettings.clubStoreProfiles,
    );
    if (fromServer) {
      const serverSettings = await loadServerBatchSettings();
      if (serverSettings?._initialized) {
        Object.assign(batchSettings, serverSettings);
      } else if (saved) {
        const migrated = await saveServerBatchSettings(
          serverBatchSettingsPayload(),
        );
        Object.assign(batchSettings, migrated || {});
      } else {
        Object.assign(batchSettings, serverSettings || {});
      }
      batchSettings.clubStoreProfiles = normalizeClubStoreProfiles(
        batchSettings.clubStoreProfiles,
      );
      weirdTowerMaxClimb.value =
        Number(serverSettings?.weirdTowerMaxClimb) || weirdTowerMaxClimb.value;
      giftQuantity.value =
        Number(serverSettings?.giftQuantity) || giftQuantity.value;
      localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
    }
  } catch (error) {
    console.error("Failed to load batch settings:", error);
  }
};

const serverBatchSettingsPayload = () => ({
  dreamPurchaseList: [...batchSettings.dreamPurchaseList],
  blackMarketPurchaseList: batchSettings.blackMarketPurchaseList.map(
    (item) => ({ ...item }),
  ),
  boxCount: batchSettings.boxCount,
  fishCount: batchSettings.fishCount,
  recruitCount: batchSettings.recruitCount,
  cdkCodes: batchSettings.cdkCodes,
  cdkPlatformType: batchSettings.cdkPlatformType,
  defaultBoxType: batchSettings.defaultBoxType,
  defaultFishType: batchSettings.defaultFishType,
  targetBoxPoints: batchSettings.targetBoxPoints,
  receiverId: batchSettings.receiverId,
  password: batchSettings.password,
  weirdTowerMaxClimb: weirdTowerMaxClimb.value,
  giftQuantity: giftQuantity.value,
  nightmare: cloneNightmareSettings(batchSettings.nightmare),
  clubStoreProfiles: normalizeClubStoreProfiles(
    batchSettings.clubStoreProfiles,
  ),
});

// Save server-owned execution settings and mirror them locally.
const saveBatchSettings = async () => {
  try {
    const saved = await saveServerBatchSettings(serverBatchSettingsPayload());
    Object.assign(batchSettings, saved || {});
    localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
    message.success("服务器定时任务设置已保存");
    showBatchSettingsModal.value = false;
  } catch (error) {
    console.error("Failed to save batch settings:", error);
    message.error("保存设置失败");
  }
};

// Open batch settings modal
const openBatchSettings = () => {
  loadBatchSettings({ fromServer: true });
  showBatchSettingsModal.value = true;
};

const openNightmareConfig = async () => {
  await loadServerAccounts({ quiet: true });
  await loadBatchSettings({ fromServer: true });
  showNightmareConfig.value = true;
};

const startNightmareStarChallengeNow = async () => {
  if (startingNightmareStarChallenge.value) return;
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要执行星级挑战的账号");
    return;
  }
  const scheduleTokenIds = mapLocalTokenIdsToScheduleIds(
    selectedTokens.value,
    tokens.value,
    nasTokenIdMap.value,
  );
  if (scheduleTokenIds.length === 0) {
    message.warning("选中账号尚未映射到服务器账号，请先同步账号");
    return;
  }
  startingNightmareStarChallenge.value = true;
  try {
    const result = await startNightmareStarChallenge(scheduleTokenIds);
    message.success(
      `十殿星级挑战已启动，将处理 ${result.accountCount || 0} 个账号，请查看服务器任务日志`,
    );
  } catch (error) {
    message.error(`启动十殿星级挑战失败：${error.message}`);
  } finally {
    startingNightmareStarChallenge.value = false;
  }
};

const startNightmareDrawNow = async (kind) => {
  const isStarDraw = kind === "star";
  const pendingRef = isStarDraw
    ? startingNightmareStarLottery
    : startingNightmareLottery;
  const actionLabel = isStarDraw ? "星级挑战抽奖" : "十殿抽奖";
  if (pendingRef.value) return;
  if (selectedTokens.value.length === 0) {
    message.warning(`请先选择要执行${actionLabel}的账号`);
    return;
  }
  const scheduleTokenIds = mapLocalTokenIdsToScheduleIds(
    selectedTokens.value,
    tokens.value,
    nasTokenIdMap.value,
  );
  if (scheduleTokenIds.length === 0) {
    message.warning("选中账号尚未映射到服务器账号，请先同步账号");
    return;
  }
  pendingRef.value = true;
  try {
    const result = isStarDraw
      ? await startNightmareStarLottery(scheduleTokenIds)
      : await startNightmareLottery(scheduleTokenIds);
    message.success(
      `${actionLabel}已启动，将处理 ${result.accountCount || 0} 个账号，请查看服务器任务日志`,
    );
  } catch (error) {
    message.error(`启动${actionLabel}失败：${error.message}`);
  } finally {
    pendingRef.value = false;
  }
};

const startNightmareLotteryNow = () => startNightmareDrawNow("lottery");
const startNightmareStarLotteryNow = () => startNightmareDrawNow("star");

const handleNightmareSettingsSaved = (nightmare) => {
  batchSettings.nightmare = cloneNightmareSettings(nightmare);
  localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
};

// ======================
// Legacy Gift Feature
// ======================

// Legacy Gift Modal State
const showLegacyGiftModal = ref(false);
const recipientIdInput = ref("");
const recipientIdError = ref("");
const recipientInfo = ref(null);
const isQueryingRecipient = ref(false);
const giftQuantity = ref(10);
const securityPassword = ref(""); // 安全密码
let supplementalSettingsSaveTimer = null;
watch([weirdTowerMaxClimb, giftQuantity], () => {
  if (supplementalSettingsSaveTimer) {
    clearTimeout(supplementalSettingsSaveTimer);
  }
  supplementalSettingsSaveTimer = setTimeout(() => {
    saveServerBatchSettings(serverBatchSettingsPayload()).catch((error) => {
      console.warn("保存服务器扩展任务设置失败:", error.message);
    });
  }, 500);
});
// 头像加载状态
const isAvatarLoading = ref(false);
const avatarLoadError = ref(false);

// ======================
// Scheduled Tasks Feature
// ======================

// Scheduled Tasks State Management
const scheduledTasks = ref([]); // List of all scheduled tasks
const scheduledTasksLoading = ref(false);
const serverAccounts = ref([]);
const showServerAccountsModal = ref(false);
const syncingNasAccounts = ref(false);
const nasTokenIdMap = ref(readNasTokenIdMap());
const showTaskModal = ref(false); // Control the visibility of the add/edit task modal
const showTasksModal = ref(false); // Control the visibility of the tasks list modal
const showTaskRunLogsModal = ref(false);
const taskRunLogsTask = ref(null);
const taskRunLogs = ref([]);
const taskRunLogsLoading = ref(false);
const taskRunLogsMeta = ref(selectLastTaskRunLogs());
const taskRunLogType = ref("all");
let taskRunLogsRequestId = 0;
const filteredTaskRunLogs = computed(() =>
  taskRunLogs.value.filter((entry) =>
    matchesLogType(entry.level || entry.status, taskRunLogType.value),
  ),
);
const taskRunLogsEmptyDescription = computed(() =>
  taskRunLogs.value.length
    ? `当前没有 ${taskRunLogType.value} 类型的执行日志`
    : "暂无可用的上次执行日志，日志可能已按保留策略清理",
);
const taskListPage = ref(1);
const taskListPageSize = ref(10);
const taskPageSizeOptions = [5, 10, 20, 50].map((value) => ({
  label: `${value} 条/页`,
  value,
}));
const taskListSearch = ref("");
const showRedeemCodeModal = ref(false); // Control the visibility of the redeem code modal
const editingTask = ref(null); // Currently editing task
const MONTH_END_TOP_UP_TASKS = new Set(["batchTopUpFish", "batchTopUpArena"]);

const isMonthEndTopUpTask = (task) =>
  (task?.selectedTasks || []).some((key) => MONTH_END_TOP_UP_TASKS.has(key));

function scheduleTokenValue(token) {
  return getScheduleTokenValue(token, nasTokenIdMap.value);
}

const scheduleTokens = computed(() => {
  const seen = new Set();
  return sortedTokens.value.filter((token) => {
    const id = String(scheduleTokenValue(token));
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
});
const taskForm = reactive({
  name: "", // Task name
  runType: "daily", // 'daily' or 'cron'
  runTime: null, // Daily run time (HH:mm format)
  cronExpression: "", // Cron expression for complex scheduling
  selectedTokens: [], // Selected token IDs
  selectedTasks: [], // Selected task function names
  legionApplyTargetId: null, // Target legion for batchApplyLegion
  nightmareTeamId: null,
  charmLayers: [1, 2, 3, 4, 5, 6],
  charmTargets: { ...defaultNightmareCharmSettings.targets },
  arenaTicketCount: 100,
  enabled: true, // Whether the task is enabled
});

const showClubStoreConfigModal = ref(false);
const clubStoreConfigAccountIds = ref([]);
const clubStoreConfigActiveAccountId = ref("");
const clubStoreConfigActiveStoreId = ref("1");
const clubStoreProfileDraft = ref({});
const clubStoreConfigGroups = Object.keys(CLUB_STORE_DEFINITIONS).map(
  (storeId) => {
    const definition = CLUB_STORE_DEFINITIONS[storeId];
    return {
      ...definition,
      items: CLUB_STORE_ITEMS.filter(
        (item) => item.storeId === definition.storeId,
      ),
    };
  },
);
const clubStoreConfigAccounts = computed(() => {
  return clubStoreConfigAccountIds.value.map((accountId) => {
    const id = String(accountId);
    const account = serverAccounts.value.find(
      (entry) => String(entry.id) === id,
    );
    const token = scheduleTokens.value.find(
      (entry) => String(scheduleTokenValue(entry)) === id,
    );
    return {
      id,
      name: account?.name || token?.name || id,
      server: account?.server || token?.server || "",
    };
  });
});

const charmLayerOptions = [1, 2, 3, 4, 5, 6].map((layer) => ({
  label: `第 ${layer} 层`,
  value: layer,
}));

function resetTaskSpecificOptions() {
  taskForm.charmLayers = [1, 2, 3, 4, 5, 6];
  taskForm.charmTargets = { ...defaultNightmareCharmSettings.targets };
  taskForm.arenaTicketCount = 100;
}

function cloneClubStoreProfiles(value) {
  return normalizeClubStoreProfiles(JSON.parse(JSON.stringify(value || {})));
}

function createLegacyClubStoreProfile() {
  return normalizeClubStoreProfile({
    items: [8, 9, 205].map((goodsId) => ({
      goodsId,
      targetQuantity: getClubStoreItem(goodsId)?.limit || 1,
    })),
  });
}

function getClubStoreConfigProfile(accountId, create = true) {
  const id = String(accountId || "");
  if (!id) return null;
  if (!clubStoreProfileDraft.value[id] && create) {
    clubStoreProfileDraft.value[id] = normalizeClubStoreProfile({
      items: [],
    });
  }
  return clubStoreProfileDraft.value[id] || null;
}

function clubStoreAccountConfiguredCount(accountId) {
  const profile = getClubStoreConfigProfile(accountId, false);
  return profile?.items?.length || 0;
}

function clubStoreGroupSelectedCount(accountId, storeId) {
  const goodsIds = new Set(
    CLUB_STORE_ITEMS.filter((item) => item.storeId === Number(storeId)).map(
      (item) => item.goodsId,
    ),
  );
  return (
    getClubStoreConfigProfile(accountId, false)?.items?.filter((item) =>
      goodsIds.has(Number(item.goodsId)),
    ).length || 0
  );
}

function isClubStoreItemSelected(accountId, goodsId) {
  return Boolean(
    getClubStoreConfigProfile(accountId, false)?.items?.some(
      (item) => Number(item.goodsId) === Number(goodsId),
    ),
  );
}

function clubStoreTargetQuantity(accountId, goodsId) {
  const selected = getClubStoreConfigProfile(accountId, false)?.items?.find(
    (item) => Number(item.goodsId) === Number(goodsId),
  );
  return selected?.targetQuantity || getClubStoreItem(goodsId)?.limit || 1;
}

function toggleClubStoreItem(accountId, goodsId, checked) {
  const profile = getClubStoreConfigProfile(accountId);
  const catalogItem = getClubStoreItem(goodsId);
  if (!profile || !catalogItem) return;
  if (checked) {
    if (
      profile.items.some((item) => Number(item.goodsId) === Number(goodsId))
    ) {
      return;
    }
    profile.items.push({
      goodsId: catalogItem.goodsId,
      targetQuantity: catalogItem.limit,
      maxUnitPrice: null,
    });
    return;
  }
  profile.items = profile.items.filter(
    (item) => Number(item.goodsId) !== Number(goodsId),
  );
}

function updateClubStoreTargetQuantity(accountId, goodsId, value) {
  const profile = getClubStoreConfigProfile(accountId);
  const catalogItem = getClubStoreItem(goodsId);
  const entry = profile?.items?.find(
    (item) => Number(item.goodsId) === Number(goodsId),
  );
  if (!entry || !catalogItem) return;
  entry.targetQuantity = Math.max(
    1,
    Math.min(catalogItem.limit, Math.trunc(Number(value) || catalogItem.limit)),
  );
}

function toggleClubStoreGroup(accountId, storeId, checked) {
  for (const item of CLUB_STORE_ITEMS.filter(
    (entry) => entry.storeId === Number(storeId),
  )) {
    toggleClubStoreItem(accountId, item.goodsId, checked);
  }
}

function clearClubStoreAccount(accountId) {
  clubStoreProfileDraft.value[String(accountId)] = normalizeClubStoreProfile({
    items: [],
  });
}

function copyClubStoreProfileToAllAccounts() {
  const sourceId = String(clubStoreConfigActiveAccountId.value || "");
  const source = getClubStoreConfigProfile(sourceId, false);
  if (!source) return;
  for (const accountId of clubStoreConfigAccountIds.value) {
    if (String(accountId) === sourceId) continue;
    clubStoreProfileDraft.value[String(accountId)] = normalizeClubStoreProfile(
      JSON.parse(JSON.stringify(source)),
    );
  }
  message.success("已将当前账号配置复制到其他账号");
}

async function openClubStoreConfigModal() {
  try {
    await loadServerAccounts({ quiet: true });
  } catch (error) {
    message.error(`读取服务器账号失败：${error.message}`);
    return;
  }
  const accounts = serverAccounts.value.filter((account) => account?.id);
  if (accounts.length === 0) {
    message.warning("服务器中还没有可配置账号");
    return;
  }

  clubStoreConfigAccountIds.value = accounts.map((account) =>
    String(account.id),
  );
  clubStoreConfigActiveAccountId.value =
    clubStoreConfigAccountIds.value[0] || "";
  clubStoreConfigActiveStoreId.value = "1";
  clubStoreProfileDraft.value = cloneClubStoreProfiles(
    batchSettings.clubStoreProfiles,
  );

  const legacyAccountIds = new Set(
    scheduledTasks.value
      .filter(
        (task) =>
          task.selectedTasks?.includes("clubMonthlyStorePurchase") &&
          !task.serverOptions?.clubStoreProfilesRequired,
      )
      .flatMap((task) => task.selectedTokens || [])
      .map(String),
  );
  for (const accountId of clubStoreConfigAccountIds.value) {
    if (Object.hasOwn(clubStoreProfileDraft.value, accountId)) continue;
    clubStoreProfileDraft.value[accountId] = legacyAccountIds.has(accountId)
      ? createLegacyClubStoreProfile()
      : normalizeClubStoreProfile({ items: [] });
  }
  showClubStoreConfigModal.value = true;
}

async function saveClubStoreProfiles() {
  try {
    const normalized = normalizeClubStoreProfiles(clubStoreProfileDraft.value);
    const saved = await saveServerBatchSettings({
      clubStoreProfiles: normalized,
    });
    batchSettings.clubStoreProfiles = normalizeClubStoreProfiles(
      saved?.clubStoreProfiles || normalized,
    );
    localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
    showClubStoreConfigModal.value = false;
    message.success("俱乐部商店账号配置已保存");
  } catch (error) {
    message.error(`保存俱乐部商店账号配置失败：${error.message}`);
  }
}

function taskHasConfiguredClubStoreItems(storeIds) {
  return scheduleTokens.value.some((token) => {
    const selected = taskForm.selectedTokens
      .map(String)
      .some(
        (id) =>
          id === String(token.id) || id === String(scheduleTokenValue(token)),
      );
    if (!selected) return false;
    const resolved = resolveClubStoreProfile(
      batchSettings.clubStoreProfiles,
      scheduleTokenValue(token),
      { storeIds },
    );
    return resolved.targets.length > 0;
  });
}

function toggleTaskCharmLayer(layer, checked) {
  const targetLayer = Number(layer);
  if (checked) {
    if (!taskForm.charmLayers.includes(targetLayer)) {
      taskForm.charmLayers.push(targetLayer);
    }
    taskForm.charmLayers.sort((left, right) => left - right);
    if (!Number(taskForm.charmTargets[targetLayer])) {
      taskForm.charmTargets[targetLayer] = 1;
    }
    return;
  }
  taskForm.charmLayers = taskForm.charmLayers.filter(
    (entry) => Number(entry) !== targetLayer,
  );
}

function getScheduleGroupTokenIds(groupId) {
  return mapLocalTokenIdsToScheduleIds(
    tokenStore.getValidGroupTokenIds(groupId),
    tokens.value,
    nasTokenIdMap.value,
  );
}

function isScheduleGroupSelected(groupId) {
  return hasSelectedScheduleTokens(
    getScheduleGroupTokenIds(groupId),
    taskForm.selectedTokens,
  );
}

function toggleScheduleGroupSelection(groupId) {
  const groupTokenIds = getScheduleGroupTokenIds(groupId);
  if (groupTokenIds.length === 0) return;

  if (isScheduleGroupSelected(groupId)) {
    const selectedIds = new Set(groupTokenIds.map(String));
    taskForm.selectedTokens = taskForm.selectedTokens.filter(
      (id) => !selectedIds.has(String(id)),
    );
    return;
  }

  const selectedIds = new Set(taskForm.selectedTokens.map(String));
  for (const id of groupTokenIds) {
    if (selectedIds.has(String(id))) continue;
    taskForm.selectedTokens.push(id);
    selectedIds.add(String(id));
  }
}

// 任务分组定义
const taskGroupDefinitions = [
  {
    name: "daily",
    label: "日常",
    tasks: [
      "startBatch",
      "claimHangUpRewards",
      "batchAddHangUpTime",
      "resetBottles",
      "batchlingguanzi",
      "batchclubsign",
      "batchApplyLegion",
      "batchStudy",
      "batcharenafight",
      "batchArenaClearTickets",
      "batchCampChallenge",
      "batchCampChallengePet",
      "batchCampClaimTasks",
      "warGuessClaimRewards",
      "store_syncpurchaseconfig",
      "store_purchase",
      "collection_claimfreereward",
      "activity_claimrolluppack",
      "activity_buystoregoods",
      "batchGenieSweep",
      "batchXuanwuBlessing",
    ],
  },
  {
    name: "dungeon",
    label: "副本",
    tasks: [
      "climbTower",
      "batchmengjing",
      "skinChallenge",
      "batchClaimPeachTasks",
      "batchBuyDreamItems",
      "batchApexGuess",
    ],
  },
  {
    name: "weirdTower",
    label: "怪异塔",
    tasks: ["climbWeirdTower", "batchUseAndMergeItems"],
  },
  {
    name: "resource",
    label: "资源",
    tasks: [
      "batchOpenBox",
      "batchOpenBoxByPoints",
      "batchClaimBoxPointReward",
      "batchFish",
      "batchRecruit",
      "batchRedeemCodes",
      "legion_storebuygoods",
    ],
  },
  {
    name: "legacy",
    label: "功法",
    tasks: ["batchLegacyClaim", "batchLegacyGiftSendEnhanced"],
  },
  {
    name: "monthly",
    label: "月度",
    tasks: ["batchTopUpFish", "batchTopUpArena"],
  },
  {
    name: "clubStore",
    label: "俱乐部商店",
    tasks: ["clubMonthlyStorePurchase", "clubWeeklyStorePurchase"],
  },
  {
    name: "nightmare",
    label: "十殿",
    tasks: [
      "nightmareChallenge",
      "nightmareCharmPurchase",
      "nightmareAutoLottery",
      "nightmareStarChallenge",
    ],
  },
];

// 计算属性，根据 taskGroupDefinitions 将 availableTasks 分组
const groupedAvailableTasks = computed(() => {
  const groups = {};
  taskGroupDefinitions.forEach((group) => {
    groups[group.name] = availableTasks.filter((task) =>
      group.tasks.includes(task.value),
    );
  });

  // 处理未分组的任务
  const groupedTaskValues = taskGroupDefinitions.flatMap((g) => g.tasks);
  const otherTasks = availableTasks.filter(
    (task) => !groupedTaskValues.includes(task.value),
  );
  if (otherTasks.length > 0) {
    groups.other = otherTasks;
  }

  return groups;
});

const enabledNightmareTeams = computed(() =>
  (batchSettings.nightmare?.teams || []).filter((team) => team.enabled),
);
const enabledNightmareTeamNames = computed(() =>
  enabledNightmareTeams.value
    .map((team) => team.name || team.id)
    .filter(Boolean)
    .join(" → "),
);

const isClubStoreScheduledTask = computed(() =>
  taskForm.selectedTasks.some((taskKey) =>
    ["clubMonthlyStorePurchase", "clubWeeklyStorePurchase"].includes(taskKey),
  ),
);
const isNightmareStarScheduledTask = computed(() =>
  taskForm.selectedTasks.includes("nightmareStarChallenge"),
);

function applyClubStoreSchedulePreset(taskKey) {
  taskForm.runType = "cron";
  taskForm.cronExpression =
    taskKey === "clubMonthlyStorePurchase"
      ? CLUB_MONTHLY_STORE_SCHEDULE
      : CLUB_WEEKLY_STORE_SCHEDULE;
  parseCronExpression(taskForm.cronExpression);
}

function updateTaskSelection(values) {
  const previous = new Set(taskForm.selectedTasks);
  let selected = [...new Set((values || []).map(String))];
  if (selected.includes("nightmareStarChallenge") && selected.length > 1) {
    selected = ["nightmareStarChallenge"];
    message.warning("十殿星级挑战必须单独创建定时任务");
  }
  taskForm.selectedTasks = selected;
  if (!showTaskModal.value) return;

  const addedClubStoreTasks = selected.filter(
    (taskKey) =>
      !previous.has(taskKey) &&
      ["clubMonthlyStorePurchase", "clubWeeklyStorePurchase"].includes(taskKey),
  );
  if (addedClubStoreTasks.length === 0) return;

  const hasMonthly = selected.includes("clubMonthlyStorePurchase");
  const hasWeekly = selected.includes("clubWeeklyStorePurchase");
  if (hasMonthly && hasWeekly) {
    message.warning("俱乐部月度和周商品必须分别创建定时任务");
    return;
  }
  applyClubStoreSchedulePreset(addedClubStoreTasks[0]);
}

watch(
  () => taskForm.selectedTasks.includes("nightmareChallenge"),
  (selected) => {
    if (!selected) return;
    taskForm.runType = "cron";
    taskForm.cronExpression = "50 23 * * 0";
    taskForm.nightmareTeamId = null;
  },
);

watch(
  () => taskForm.selectedTasks.includes("nightmareStarChallenge"),
  (selected) => {
    if (!selected) return;
    taskForm.runType = "cron";
    if (!taskForm.cronExpression || taskForm.cronExpression === "50 23 * * 0") {
      taskForm.cronExpression = "55 23 * * 0";
    }
    taskForm.nightmareTeamId = null;
  },
);

// Cron表达式解析相关变量
const cronValidation = ref({ valid: true, message: "" });
const cronNextRuns = ref([]);

// ======================
// Scheduled Tasks Storage
// ======================

// Track executing tasks for UI loading state
const executingTaskIds = ref([]);

// Manual execute task
const manualExecuteTask = async (task) => {
  if (executingTaskIds.value.includes(task.id)) return;

  executingTaskIds.value.push(task.id);
  try {
    message.info(`已在服务器触发任务: ${task.name}`);
    await runServerSchedule(task.id);
    if (logSource.value === "server") await loadServerLogs();
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const runtime = await loadServerTaskRuntime();
      if (!runtime.runningTaskIds?.includes(task.id)) break;
      await loadServerLogs();
    }
    await Promise.all([loadScheduledTasks(), loadServerLogs()]);
    message.success(`${task.name} 已在服务器执行结束`);
  } catch (e) {
    console.error(`执行任务 ${task.name} 失败:`, e);
    message.error(`服务器任务 ${task.name} 执行失败：${e.message}`);
  } finally {
    executingTaskIds.value = executingTaskIds.value.filter(
      (id) => id !== task.id,
    );
  }
};

const taskLogTagType = (entry) => {
  const status = String(entry?.level || entry?.status || "info").toLowerCase();
  if (status === "error") return "error";
  if (status === "warning" || status === "warn") return "warning";
  if (status === "success") return "success";
  return "default";
};

const taskLogStatusLabel = (entry) => {
  const status = String(entry?.level || entry?.status || "info").toLowerCase();
  if (status === "error") return "错误";
  if (status === "warning" || status === "warn") return "警告";
  if (status === "success") return "成功";
  return "信息";
};

const loadTaskRunLogs = async () => {
  const task = taskRunLogsTask.value;
  if (!task) return;
  const requestId = ++taskRunLogsRequestId;
  taskRunLogsLoading.value = true;
  try {
    const entries = await loadServerTaskLogs({
      taskId: task.id,
      limit: 5000,
    });
    if (requestId !== taskRunLogsRequestId) return;
    const selection = selectLastTaskRunLogs(entries);
    taskRunLogs.value = selection.logs;
    taskRunLogsMeta.value = selection;
  } catch (error) {
    if (requestId !== taskRunLogsRequestId) return;
    taskRunLogs.value = [];
    taskRunLogsMeta.value = selectLastTaskRunLogs();
    message.error(`读取上次执行日志失败：${error.message}`);
  } finally {
    if (requestId === taskRunLogsRequestId) {
      taskRunLogsLoading.value = false;
    }
  }
};

const openTaskRunLogs = async (task) => {
  taskRunLogsTask.value = task;
  taskRunLogs.value = [];
  taskRunLogsMeta.value = selectLastTaskRunLogs();
  taskRunLogType.value = "all";
  showTaskRunLogsModal.value = true;
  await loadTaskRunLogs();
};

const loadWeeklyActivityStatus = async () => {
  try {
    weeklyActivityState.value = await loadWeeklyActivityState();
  } catch (error) {
    console.error("Failed to load weekly activity state:", error);
  }
};

// Load scheduled tasks from the server
const loadScheduledTasks = async () => {
  scheduledTasksLoading.value = true;
  try {
    scheduledTasks.value = await loadServerSchedules();
  } catch (error) {
    console.error("Failed to load server scheduled tasks:", error);
    message.error(`读取服务器定时任务失败：${error.message}`);
  } finally {
    scheduledTasksLoading.value = false;
  }
};

function scheduleFingerprint(task) {
  const cron =
    task.runType === "daily"
      ? `daily:${task.runTime}`
      : `cron:${String(task.cronExpression || "")
          .trim()
          .replace(/\s+/g, " ")}`;
  return JSON.stringify([
    cron,
    [...(task.selectedTasks || [])].sort(),
    [...(task.selectedTokens || [])].map(String).sort(),
  ]);
}

const migrateLegacyScheduledTasks = async () => {
  let legacyTasks;
  try {
    legacyTasks = JSON.parse(localStorage.getItem("scheduledTasks") || "[]");
  } catch {
    return { imported: 0, skipped: 0, failed: 0 };
  }
  if (!Array.isArray(legacyTasks) || legacyTasks.length === 0) {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  const existing = await loadServerSchedules();
  const existingLegacyIds = new Set(
    existing.map((task) => task.legacyId).filter(Boolean),
  );
  const fingerprints = new Set(existing.map(scheduleFingerprint));
  const serverIds = new Set(
    serverAccounts.value.map((account) => String(account.id)),
  );
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const legacy of legacyTasks) {
    try {
      if (legacy.id && existingLegacyIds.has(legacy.id)) {
        skipped += 1;
        continue;
      }
      const selectedTokens = (legacy.selectedTokens || [])
        .map((id) => nasTokenIdMap.value[id] || id)
        .map(String)
        .filter((id) => serverIds.has(id));
      if (
        selectedTokens.length !== (legacy.selectedTokens || []).length ||
        selectedTokens.length === 0
      ) {
        failed += 1;
        continue;
      }
      const candidate = {
        ...legacy,
        id: undefined,
        legacyId: legacy.id || null,
        selectedTokens,
        serverOptions: {},
      };
      const fingerprint = scheduleFingerprint(candidate);
      if (fingerprints.has(fingerprint)) {
        skipped += 1;
        continue;
      }
      await saveServerSchedule(candidate);
      fingerprints.add(fingerprint);
      if (legacy.id) existingLegacyIds.add(legacy.id);
      imported += 1;
    } catch {
      failed += 1;
    }
  }

  localStorage.setItem(
    "scheduledTasks.browserBackup",
    JSON.stringify(legacyTasks),
  );
  return { imported, skipped, failed };
};

// Open task modal for adding new task
const openTaskModal = async () => {
  try {
    await syncAccountsToNas({ quiet: true });
  } catch (error) {
    message.error(`同步账号后才能创建定时任务：${error.message}`);
    return;
  }
  editingTask.value = null;
  Object.assign(taskForm, {
    name: "",
    runType: "daily",
    runTime: undefined,
    cronExpression: "",
    selectedTokens: [],
    selectedTasks: [],
    legionApplyTargetId: null,
    nightmareTeamId: null,
    enabled: true,
  });
  resetTaskSpecificOptions();
  showTaskModal.value = true;
};

// Edit existing task
const editTask = async (task) => {
  try {
    await syncAccountsToNas({ quiet: true });
  } catch (error) {
    message.error(`同步账号后才能编辑定时任务：${error.message}`);
    return;
  }
  editingTask.value = task;
  const taskData = { ...task };
  if (
    task.runType === "daily" &&
    task.runTime &&
    typeof task.runTime === "string"
  ) {
    const [hours, minutes] = task.runTime.split(":").map(Number);
    const now = new Date();
    taskData.runTime = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hours,
      minutes,
    );
  }
  Object.assign(taskForm, {
    name: "",
    runType: "daily",
    runTime: undefined,
    cronExpression: "",
    selectedTokens: [],
    selectedTasks: [],
    legionApplyTargetId: null,
    nightmareTeamId: null,
    enabled: true,
  });
  resetTaskSpecificOptions();
  Object.assign(taskForm, taskData);
  showTaskModal.value = true;
};

let cronPreviewTimer = null;
let cronPreviewSequence = 0;

// Validate and preview Cron with the server as the authoritative source.
const parseCronExpression = (expression) => {
  if (cronPreviewTimer) clearTimeout(cronPreviewTimer);
  const value = String(expression || "").trim();
  if (!value) {
    cronValidation.value = { valid: false, message: "请输入 Cron 表达式" };
    cronNextRuns.value = [];
    return;
  }
  const sequence = ++cronPreviewSequence;
  cronPreviewTimer = setTimeout(async () => {
    try {
      const preview = await previewServerCron(value);
      if (sequence !== cronPreviewSequence) return;
      cronValidation.value = {
        valid: Boolean(preview.valid),
        message: preview.message,
      };
      cronNextRuns.value = (preview.nextRuns || []).map((run) =>
        new Date(run).toLocaleString("zh-CN", {
          timeZone: "Asia/Shanghai",
          hour12: false,
        }),
      );
    } catch (error) {
      if (sequence !== cronPreviewSequence) return;
      cronValidation.value = { valid: false, message: error.message };
      cronNextRuns.value = [];
    }
  }, 300);
};

// Save task (create or update)
const saveTask = async () => {
  if (!taskForm.name.trim()) {
    message.warning("请输入任务名称");
    return;
  }

  const isNightmareSequence =
    taskForm.selectedTasks.includes("nightmareChallenge");
  const isNightmareStarChallenge = isNightmareStarScheduledTask.value;
  if (isNightmareSequence) {
    taskForm.runType = "cron";
    taskForm.cronExpression = "50 23 * * 0";
  }
  if (isNightmareStarChallenge) {
    taskForm.runType = "cron";
  }

  const clubStoreTaskKeys = taskForm.selectedTasks.filter((taskKey) =>
    ["clubMonthlyStorePurchase", "clubWeeklyStorePurchase"].includes(taskKey),
  );
  if (clubStoreTaskKeys.length > 1) {
    message.warning("俱乐部月度和周商品必须分别创建定时任务");
    return;
  }
  if (clubStoreTaskKeys.length === 1) {
    applyClubStoreSchedulePreset(clubStoreTaskKeys[0]);
  }

  if (taskForm.runType === "daily" && !taskForm.runTime) {
    message.warning("请选择运行时间");
    return;
  }

  if (taskForm.runType === "cron") {
    if (!taskForm.cronExpression) {
      message.warning("请输入Cron表达式");
      return;
    }

    try {
      const preview = await previewServerCron(taskForm.cronExpression);
      if (!preview.valid) {
        message.warning(preview.message);
        return;
      }
    } catch (error) {
      message.warning(error.message);
      return;
    }
  }

  if (taskForm.selectedTasks.length === 0) {
    message.warning("请选择至少一个任务");
    return;
  }

  if (
    taskForm.selectedTasks.includes("nightmareCharmPurchase") &&
    taskForm.charmLayers.length === 0
  ) {
    message.warning("抢符咒任务至少要选择一个层级");
    return;
  }

  if (isNightmareSequence) {
    if (taskForm.selectedTasks.length !== 1) {
      message.warning("自动十殿必须单独创建定时任务，不能与其他任务混用");
      return;
    }
    if (enabledNightmareTeams.value.length === 0) {
      message.warning("十殿配置中没有启用中的队伍");
      return;
    }
    taskForm.selectedTokens = [
      ...new Set(
        enabledNightmareTeams.value.flatMap((team) =>
          (team.members || []).map((entry) => String(entry.tokenId)),
        ),
      ),
    ].filter(Boolean);
  }

  if (isNightmareStarChallenge) {
    if (taskForm.selectedTasks.length !== 1) {
      message.warning("十殿星级挑战必须单独创建定时任务，不能与其他任务混用");
      return;
    }
    if (enabledNightmareTeams.value.length === 0) {
      message.warning("十殿配置中没有启用中的队伍");
      return;
    }
    taskForm.selectedTokens = [
      ...new Set(
        enabledNightmareTeams.value.flatMap((team) =>
          (team.members || []).map((entry) => String(entry.tokenId)),
        ),
      ),
    ].filter(Boolean);
  }

  if (taskForm.selectedTokens.length === 0) {
    message.warning("请选择至少一个账号");
    return;
  }

  if (
    taskForm.selectedTasks.includes("clubMonthlyStorePurchase") &&
    !taskHasConfiguredClubStoreItems(CLUB_MONTHLY_STORE_IDS)
  ) {
    message.warning("请至少为一个已选账号配置俱乐部月度商品");
    openClubStoreConfigModal();
    return;
  }

  if (
    taskForm.selectedTasks.includes("clubWeeklyStorePurchase") &&
    !taskHasConfiguredClubStoreItems(CLUB_WEEKLY_STORE_IDS)
  ) {
    message.warning("请至少为一个已选账号配置盐锭商店商品");
    openClubStoreConfigModal();
    return;
  }

  if (
    taskForm.selectedTasks.includes("batchApplyLegion") &&
    !Number(taskForm.legionApplyTargetId)
  ) {
    message.warning("请为批量申请俱乐部任务填写目标俱乐部ID");
    return;
  }

  // Format runTime as string for storage
  let formattedRunTime = null;
  if (taskForm.runType === "daily" && taskForm.runTime) {
    if (typeof taskForm.runTime === "string") {
      formattedRunTime = taskForm.runTime;
    } else {
      const time = new Date(taskForm.runTime);
      formattedRunTime = `${String(time.getHours()).padStart(2, "0")}:${String(
        time.getMinutes(),
      ).padStart(2, "0")}`;
    }
  }

  const charmLayers = [
    ...new Set(
      (taskForm.charmLayers || [])
        .map(Number)
        .filter((layer) => Number.isInteger(layer) && layer >= 1 && layer <= 6),
    ),
  ].sort((left, right) => left - right);
  const charmTargets = Object.fromEntries(
    charmLayers.map((layer) => [
      layer,
      Math.max(
        1,
        Math.min(50, Math.trunc(Number(taskForm.charmTargets[layer]) || 1)),
      ),
    ]),
  );
  const taskData = {
    id: editingTask.value?.id,
    name: taskForm.name.trim(),
    runType: taskForm.runType,
    runTime: formattedRunTime,
    cronExpression: taskForm.runType === "cron" ? taskForm.cronExpression : "",
    selectedTokens: [...taskForm.selectedTokens],
    selectedTasks: [...taskForm.selectedTasks],
    legionApplyTargetId: Number(taskForm.legionApplyTargetId || 0) || null,
    nightmareTeamId: null,
    charmLayers,
    charmTargets,
    arenaTicketCount: Math.max(
      1,
      Math.min(100, Math.trunc(Number(taskForm.arenaTicketCount) || 100)),
    ),
    enabled: taskForm.enabled,
  };

  const isNew = !editingTask.value;
  try {
    await saveServerSchedule(taskData, {
      taskId: editingTask.value?.id,
      existingOptions: editingTask.value?.serverOptions || {},
    });
    await loadScheduledTasks();
  } catch (error) {
    message.error(`保存服务器定时任务失败：${error.message}`);
    return;
  }

  // Add log entry for task save
  addTaskSaveLog(taskData, isNew, addLog);

  showTaskModal.value = false;
  message.success("定时任务已保存");
};

// Delete task only after an explicit confirmation.
const deleteTask = (taskId) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (!task) return;

  confirmScheduledTaskDeletion(task, {
    confirm: (options) => dialog.warning(options),
    onConfirm: async (confirmedTask) => {
      try {
        await deleteServerSchedule(confirmedTask.id);
        await loadScheduledTasks();
      } catch (error) {
        message.error(`删除服务器定时任务失败：${error.message}`);
        return;
      }
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务 ${confirmedTask.name} 已删除 ===`,
        type: "info",
      });
      message.success("定时任务已删除");
    },
  });
};

// Toggle task enabled state
const toggleTaskEnabled = async (taskId, enabled) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (task) {
    try {
      await setServerScheduleEnabled(taskId, enabled);
      await loadScheduledTasks();
    } catch (error) {
      message.error(`更新服务器定时任务失败：${error.message}`);
      return;
    }
    message.success(`定时任务已${enabled ? "启用" : "禁用"}`);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务 ${task.name} 已${enabled ? "启用" : "禁用"} ===`,
      type: "info",
    });
  }
};

// 注: addTaskSaveLog 已从 @/utils/batch 导入，调用时需传入 addLog

// Reset run type related fields
const resetRunType = () => {
  if (taskForm.runType === "daily") {
    taskForm.cronExpression = "";
  } else {
    taskForm.runTime = undefined;
  }
};

// Select all tokens
const selectAllTokens = () => {
  taskForm.selectedTokens = tokens.value
    .map((token) => scheduleTokenValue(token))
    .filter(Boolean)
    .filter((value, index, values) => values.indexOf(value) === index);
};

// Deselect all tokens
const deselectAllTokens = () => {
  taskForm.selectedTokens = [];
};

// Select all tasks
const selectAllTasks = () => {
  taskForm.selectedTasks = availableTasks.map((task) => task.value);
};

// Deselect all tasks
const deselectAllTasks = () => {
  taskForm.selectedTasks = [];
};

// ======================
// Import/Export Config
// ======================

// Export all tokens and scheduled tasks configuration
const exportConfig = () => {
  try {
    const serverToLocal = new Map(
      tokens.value.map((token) => [
        String(scheduleTokenValue(token)),
        token.id,
      ]),
    );
    const validTokenIds = new Set(tokens.value.map((token) => token.id));

    // Filter scheduled tasks: remove invalid token IDs from selectedTokens
    const filteredScheduledTasks = scheduledTasks.value
      .map((task) => ({
        ...task,
        selectedTokens:
          task.selectedTokens
            ?.map((tokenId) => serverToLocal.get(String(tokenId)))
            .filter((tokenId) => tokenId && validTokenIds.has(tokenId)) || [],
      }))
      .filter((task) => task.selectedTokens.length > 0); // Remove tasks with no valid tokens

    // Gather token settings
    const tokenSettings = [];
    tokens.value.forEach((token) => {
      const settings = localStorage.getItem(`daily-settings:${token.id}`);
      if (settings) {
        try {
          tokenSettings.push({
            tokenId: token.id,
            settings: JSON.parse(settings),
          });
        } catch (e) {
          console.warn(`Failed to parse settings for token ${token.id}`, e);
        }
      }
    });

    const exportData = {
      version: "1.1",
      exportTime: new Date().toISOString(),
      tokens: tokens.value.map((t) => ({
        id: t.id,
        name: t.name,
        token: t.token,
        server: t.server,
        wsUrl: t.wsUrl,
        remark: t.remark,
        importMethod: t.importMethod,
        sourceUrl: t.sourceUrl,
        upgradedToPermanent: true,
        upgradedAt: t.upgradedAt,
        updatedAt: t.updatedAt,
      })),
      scheduledTasks: filteredScheduledTasks,
      batchSettings: {
        ...serverBatchSettingsPayload(),
        commandDelay: batchSettings.commandDelay,
        taskDelay: batchSettings.taskDelay,
        actionDelay: batchSettings.actionDelay,
        battleDelay: batchSettings.battleDelay,
        refreshDelay: batchSettings.refreshDelay,
        longDelay: batchSettings.longDelay,
        maxActive: batchSettings.maxActive,
        tokenListColumns: batchSettings.tokenListColumns,
      },
      tokenSettings,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `xyzw_config_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    message.success(
      `导出成功: ${exportData.tokens.length} 个账号, ${exportData.scheduledTasks.length} 个定时任务`,
    );
  } catch (error) {
    console.error("Export failed:", error);
    message.error(`导出失败: ${error.message}`);
  }
};

// Import tokens and scheduled tasks configuration
const importConfig = async ({ file }) => {
  try {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const importData = JSON.parse(e.target.result);

        // Validate structure
        if (
          !importData.version ||
          !importData.tokens ||
          !importData.scheduledTasks
        ) {
          message.error("无效的配置文件格式");
          return;
        }

        let importedTokens = 0;
        let importedTasks = 0;

        // Import tokens
        if (Array.isArray(importData.tokens)) {
          importData.tokens.forEach((token) => {
            // Check if token already exists
            const exists = gameTokens.value.some(
              (t) => t.token === token.token || t.id === token.id,
            );
            if (!exists && token.token) {
              // Add new token directly to gameTokens (useLocalStorage)
              gameTokens.value.push({
                id:
                  token.id ||
                  `token_${Date.now()}${Math.random().toString(36).slice(2)}`,
                name: token.name || "",
                token: token.token,
                server: token.server || "",
                wsUrl: token.wsUrl || null,
                remark: token.remark || "",
                importMethod: "import",
                sourceUrl: token.sourceUrl || null,
                upgradedToPermanent: true,
                upgradedAt: token.upgradedAt || null,
                updatedAt: token.updatedAt || new Date().toISOString(),
                createdAt: new Date().toISOString(),
                lastUsed: new Date().toISOString(),
              });
              importedTokens++;
            }
          });
        }

        // Stage browser-format tasks for idempotent migration after tokens sync.
        if (Array.isArray(importData.scheduledTasks)) {
          let staged = [];
          try {
            staged = JSON.parse(localStorage.getItem("scheduledTasks") || "[]");
          } catch {
            staged = [];
          }
          const stagedIds = new Set(staged.map((task) => task.id));
          for (const task of importData.scheduledTasks) {
            const id = task.id || `import_${Date.now()}_${staged.length}`;
            if (!stagedIds.has(id)) {
              staged.push({ ...task, id });
              stagedIds.add(id);
              importedTasks += 1;
            }
          }
          localStorage.setItem("scheduledTasks", JSON.stringify(staged));
        }

        // Import batch settings if provided
        if (importData.batchSettings) {
          Object.assign(batchSettings, importData.batchSettings);
          weirdTowerMaxClimb.value =
            Number(importData.batchSettings.weirdTowerMaxClimb) ||
            weirdTowerMaxClimb.value;
          giftQuantity.value =
            Number(importData.batchSettings.giftQuantity) || giftQuantity.value;
          batchSettings.blackMarketPurchaseList =
            normalizeBlackMarketPurchaseList(
              batchSettings.blackMarketPurchaseList?.length
                ? batchSettings.blackMarketPurchaseList
                : createDefaultBlackMarketPurchaseList(),
            );
          batchSettings.clubStoreProfiles = normalizeClubStoreProfiles(
            batchSettings.clubStoreProfiles,
          );
          await saveServerBatchSettings(serverBatchSettingsPayload());
          localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
        }

        // Import token settings
        if (Array.isArray(importData.tokenSettings)) {
          importData.tokenSettings.forEach((item) => {
            if (item.tokenId && item.settings) {
              localStorage.setItem(
                `daily-settings:${item.tokenId}`,
                JSON.stringify(item.settings),
              );
            }
          });
        }

        await syncAccountsToNas({ quiet: true });
        const migrated = await migrateLegacyScheduledTasks();
        await loadScheduledTasks();
        message.success(
          `导入成功: ${importedTokens} 个新账号, ${importedTasks} 个新配置项；服务器新增 ${migrated.imported} 个任务`,
        );
      } catch (parseError) {
        console.error("Parse error:", parseError);
        message.error("解析配置文件失败");
      }
    };
    reader.readAsText(file.file);
  } catch (error) {
    console.error("Import failed:", error);
    message.error(`导入失败: ${error.message}`);
  }
};

// ======================
// Scheduled Tasks Countdown
// ======================

// 注: calculateNextExecutionTime 与 formatTimeDifference 已从 @/utils/batch 导入

// Task countdowns ref
const taskCountdowns = ref({});
const nextExecutionTimes = ref({});

// Update countdowns for all tasks
const updateCountdowns = () => {
  const now = Date.now();

  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) {
      // Clear countdown for disabled tasks
      delete taskCountdowns.value[task.id];
      return;
    }

    if (!nextExecutionTimes.value[task.id] && task.nextRunAt) {
      nextExecutionTimes.value[task.id] = new Date(task.nextRunAt).getTime();
    }

    if (
      !nextExecutionTimes.value[task.id] ||
      nextExecutionTimes.value[task.id] <= now
    ) {
      nextExecutionTimes.value[task.id] =
        calculateNextExecutionTime(task) || null;
    }

    if (nextExecutionTimes.value[task.id]) {
      const timeDiff = nextExecutionTimes.value[task.id] - now;
      taskCountdowns.value[task.id] = {
        remainingTime: Math.max(0, timeDiff),
        formatted: formatTimeDifference(Math.max(0, timeDiff)),
        isNearExecution: timeDiff < 5 * 60 * 1000, // Less than 5 minutes
      };
    }
  });
};

// 计算最短倒计时任务
const hasEnabledScheduledTasks = computed(() =>
  scheduledTasks.value.some((task) => task.enabled),
);

const shortestCountdownTask = computed(() => {
  if (scheduledTasks.value.length === 0) return null;

  let shortestTask = null;
  let shortestTime = Infinity;

  // 遍历所有任务，找到倒计时最短的任务
  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) return;
    if (!isScheduledTaskAllowedInWeeklyWindow(task, weeklyActivityState.value))
      return;

    const countdown = taskCountdowns.value[task.id];
    if (countdown && countdown.remainingTime < shortestTime) {
      shortestTime = countdown.remainingTime;
      shortestTask = {
        task,
        countdown,
      };
    }
  });

  return shortestTask;
});

const sortedScheduledTasks = computed(() =>
  sortScheduledTasks(scheduledTasks.value, (task) => {
    if (!task.enabled) return Number.POSITIVE_INFINITY;
    const cached = Number(nextExecutionTimes.value[task.id]);
    if (Number.isFinite(cached) && cached > 0) return cached;
    const serverNext = new Date(task.nextRunAt).getTime();
    if (Number.isFinite(serverNext)) return serverNext;
    return Number(calculateNextExecutionTime(task)) || Number.POSITIVE_INFINITY;
  }),
);

const filteredScheduledTasks = computed(() => {
  const query = taskListSearch.value.trim().toLowerCase();
  if (!query) return sortedScheduledTasks.value;
  return sortedScheduledTasks.value.filter((task) =>
    [task.name, task.runType, task.runTime, task.cronExpression]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query)),
  );
});

const taskListPageCount = computed(() =>
  Math.max(
    1,
    Math.ceil(filteredScheduledTasks.value.length / taskListPageSize.value),
  ),
);

const paginatedScheduledTasks = computed(() => {
  const start = (taskListPage.value - 1) * taskListPageSize.value;
  return filteredScheduledTasks.value.slice(
    start,
    start + taskListPageSize.value,
  );
});

const formatTaskLastRun = (value) => {
  if (!value) return "从未";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
};

const formatTaskNextRun = (task) => {
  if (!task.enabled) return "已禁用";
  const serverNext = new Date(task.nextRunAt).getTime();
  const calculatedNext = Number(nextExecutionTimes.value[task.id]);
  const next =
    Number.isFinite(serverNext) && serverNext > 0
      ? serverNext
      : Number.isFinite(calculatedNext) && calculatedNext > 0
        ? calculatedNext
        : Number(calculateNextExecutionTime(task));
  if (!Number.isFinite(next) || next <= 0) return "未知";
  return new Date(next).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
};

watch(taskListSearch, () => {
  taskListPage.value = 1;
});

watch(taskListPageSize, () => {
  taskListPage.value = 1;
});

watch(
  () => filteredScheduledTasks.value.length,
  () => {
    taskListPage.value = Math.min(taskListPage.value, taskListPageCount.value);
  },
);

watch(showTasksModal, (shown) => {
  if (shown) taskListPage.value = 1;
});

// Start countdown interval
let countdownInterval = null;

const startCountdown = () => {
  // Clear any existing interval
  if (countdownInterval) {
    clearInterval(countdownInterval);
  }

  // Update countdowns immediately
  updateCountdowns();

  // Update countdowns every second
  countdownInterval = setInterval(updateCountdowns, 1000);
};

// ======================
// Scheduled Tasks Scheduler
// ======================

// Watch for changes to scheduledTasks for debugging
watch(
  scheduledTasks,
  () => {
    // Reset countdowns when tasks change
    nextExecutionTimes.value = {};
    taskCountdowns.value = {};
    updateCountdowns();
  },
  { deep: true },
);

// 修复TimePicker的"Invalid time value"错误：确保runTime的初始值不是null
watch(
  () => showTaskModal.value,
  (isVisible) => {
    if (isVisible && !taskForm.runTime) {
      // 当模态框显示且runTime为null时，将其设置为undefined
      taskForm.runTime = undefined;
    }
  },
);

let nextRunRefreshTimer = null;
let accountSyncPromise = null;

const loadServerAccounts = async ({ quiet = false } = {}) => {
  try {
    const accounts = await requestBatchServer("/api/tokens");
    serverAccounts.value = Array.isArray(accounts) ? accounts : [];
    return serverAccounts.value;
  } catch (error) {
    if (!quiet) message.error(`读取服务器账号失败：${error.message}`);
    throw error;
  }
};

const syncAccountsToNas = ({ quiet = false } = {}) => {
  if (accountSyncPromise) return accountSyncPromise;
  syncingNasAccounts.value = true;
  accountSyncPromise = (async () => {
    try {
      const result = await syncLocalTokensToServer({
        tokens: tokenStore.gameTokens,
        request: requestBatchServer,
        getRefreshCredential: async (token) =>
          (await getRefreshCredentialBin(token.id)) ||
          (await getRefreshCredentialBin(token.name)),
      });
      for (const duplicate of result.localDuplicates || []) {
        if (duplicate.removable) {
          await tokenStore.removeToken(duplicate.id);
          delete nasTokenIdMap.value[duplicate.id];
        }
      }
      nasTokenIdMap.value = result.tokenIdMap || {};
      localStorage.setItem(
        "xyzw_nas_token_id_map",
        JSON.stringify(nasTokenIdMap.value),
      );
      serverAccounts.value = result.accounts || [];
      if (!quiet) {
        const notice = buildTokenSyncNotice(result);
        message[notice.type](notice.message);
      }
      return result;
    } catch (error) {
      if (!quiet) message.error(`同步服务器账号失败：${error.message}`);
      throw error;
    } finally {
      syncingNasAccounts.value = false;
      accountSyncPromise = null;
    }
  })();
  return accountSyncPromise;
};

const openServerAccounts = async () => {
  showServerAccountsModal.value = true;
  try {
    await loadServerAccounts();
  } catch {
    // Error has already been shown.
  }
};

const toggleServerAccount = async (account, enabled) => {
  try {
    await requestBatchServer(`/api/tokens/${encodeURIComponent(account.id)}`, {
      method: "PATCH",
      body: { enabled: Boolean(enabled) },
    });
    await loadServerAccounts({ quiet: true });
  } catch (error) {
    message.error(`更新服务器账号失败：${error.message}`);
  }
};

const deleteServerAccount = (account) => {
  dialog.warning({
    title: "删除服务器账号",
    content: `确定从服务器删除“${account.name}”吗？对应本机缓存也会移除。`,
    positiveText: "删除",
    negativeText: "取消",
    onPositiveClick: async () => {
      try {
        await requestBatchServer(
          `/api/tokens/${encodeURIComponent(account.id)}`,
          { method: "DELETE" },
        );
        const localToken = tokenStore.gameTokens.find(
          (token) =>
            String(scheduleTokenValue(token)) === String(account.id) ||
            (account.roleId != null &&
              String(token.roleId) === String(account.roleId)),
        );
        if (localToken) {
          await tokenStore.removeToken(localToken.id);
          localStorage.removeItem(`daily-settings:${localToken.id}`);
          delete nasTokenIdMap.value[localToken.id];
          localStorage.setItem(
            "xyzw_nas_token_id_map",
            JSON.stringify(nasTokenIdMap.value),
          );
        }
        if (batchSettings.clubStoreProfiles?.[account.id]) {
          const profiles = cloneClubStoreProfiles(
            batchSettings.clubStoreProfiles,
          );
          delete profiles[account.id];
          const saved = await saveServerBatchSettings({
            clubStoreProfiles: profiles,
          });
          batchSettings.clubStoreProfiles = normalizeClubStoreProfiles(
            saved?.clubStoreProfiles || profiles,
          );
          localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
        }
        await loadServerAccounts({ quiet: true });
        await loadScheduledTasks();
        message.success("服务器账号已删除");
      } catch (error) {
        message.error(`删除服务器账号失败：${error.message}`);
      }
    },
  });
};

// Token刷新等待处理函数
const handleTokenRefreshWaiting = (data) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `Token刷新限流等待中，预计等待 ${data.waitSeconds} 秒（队列: ${data.queueSize}）`,
    type: "warning",
  });
};

const handleManualLeaseLost = (event) => {
  shouldStop.value = true;
  for (const tokenId of selectedTokens.value) {
    tokenStore.closeWebSocketConnection(tokenId);
  }
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `服务器手动执行租约已失效，正在停止手动任务：${event.detail?.error || "未知原因"}`,
    type: "error",
  });
  message.error("服务器手动执行租约已失效，手动任务已停止");
};

// Debug: Log initial state when component mounts
onMounted(() => {
  startBrowserLogPersistence();
  startCountdown();
  loadTaskTemplates();
  $emit.on("token:refresh:waiting", handleTokenRefreshWaiting);
  window.addEventListener("xyzw:manual-lease-lost", handleManualLeaseLost);
  (async () => {
    await loadWeeklyActivityStatus();
    await syncAccountsToNas({ quiet: true });
    await loadBatchSettings({ fromServer: true });
    const migrated = await migrateLegacyScheduledTasks();
    await loadScheduledTasks();
    if (migrated.failed) {
      message.warning(
        `浏览器定时任务迁移完成：新增 ${migrated.imported}，跳过 ${migrated.skipped}，失败 ${migrated.failed}`,
      );
    } else if (migrated.imported) {
      message.success(`已迁移 ${migrated.imported} 个浏览器定时任务到服务器`);
    }
  })().catch((error) => {
    console.warn("初始化服务器批量任务状态失败:", error.message);
    message.error(`初始化服务器定时任务失败：${error.message}`);
  });
  nextRunRefreshTimer = setInterval(() => {
    loadScheduledTasks().catch(() => {});
    loadWeeklyActivityStatus();
  }, 60_000);
});

// Cleanup countdown interval on unmount
onBeforeUnmount(() => {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }

  // 移除Token刷新等待事件监听
  $emit.off("token:refresh:waiting", handleTokenRefreshWaiting);
  window.removeEventListener("xyzw:manual-lease-lost", handleManualLeaseLost);
  if (nextRunRefreshTimer) clearInterval(nextRunRefreshTimer);
  nextRunRefreshTimer = null;
  if (cronPreviewTimer) clearTimeout(cronPreviewTimer);
  if (supplementalSettingsSaveTimer) {
    clearTimeout(supplementalSettingsSaveTimer);
  }
  if (manualLeaseReleaseTimer) clearTimeout(manualLeaseReleaseTimer);
  clearBrowserLogContext();
  releaseManualLease();
  stopBrowserLogPersistence();
});

// 注: boxTypeOptions, fishTypeOptions 已从 @/utils/batch 导入

const openHelperModal = (type) => {
  helperType.value = type;
  showHelperModal.value = true;
};

// 批量功法残卷赠送相关方法
const clearRecipientError = () => {
  recipientIdError.value = "";
};

// 头像处理方法
const handleAvatarLoad = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = false;
};

const handleAvatarError = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = true;
};

const resetAvatarState = () => {
  isAvatarLoading.value = true;
  avatarLoadError.value = false;
};

const queryRecipientInfo = async () => {
  // 1. 输入验证
  if (!recipientIdInput.value || recipientIdInput.value === "") {
    recipientIdError.value = "请输入接收者ID";
    return;
  }

  const recipientId = Number(recipientIdInput.value);
  if (!Number.isInteger(recipientId) || recipientId <= 0) {
    recipientIdError.value = "请输入有效的数字ID";
    return;
  }

  // 2. 检查选中账号
  if (selectedTokens.value.length === 0) {
    recipientIdError.value = "请先选择要操作的角色";
    return;
  }

  // 3. 初始化状态
  isQueryingRecipient.value = true;
  let ownsSlot = false;
  recipientIdError.value = "";
  recipientInfo.value = null;
  // 重置头像状态
  resetAvatarState();

  const firstTokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === firstTokenId);

  // 记录开始查询
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询接收者信息: 使用账号 ${token.name} (ID: ${firstTokenId}) ===`,
    type: "info",
  });

  try {
    // 确保WebSocket连接
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在建立WebSocket连接...`,
      type: "info",
    });

    // 使用现有的ensureConnection函数，它已经包含了重连机制
    await ensureConnection(firstTokenId, 2, (owned) => {
      ownsSlot = owned;
    });

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `WebSocket连接成功`,
      type: "success",
    });

    // 发送查询命令
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在发送查询命令，接收者ID: ${recipientId}`,
      type: "info",
    });

    // 延长超时时间到10秒，确保有足够时间处理
    const resp = await tokenStore.sendMessageWithPromise(
      firstTokenId,
      "rank_getroleinfo",
      {
        bottleType: 0,
        includeBottleTeam: false,
        isSearch: false,
        roleId: recipientId,
      },
      10000,
    );

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `查询命令发送成功，正在处理响应...`,
      type: "info",
    });

    // 处理查询结果
    console.log("rank_getroleinfo 响应结果:", resp);

    // 兼容不同的响应结构
    const roleData = resp?.role || resp?.roleInfo;

    if (roleData) {
      // 构建完整的角色信息，移除等级和VIP字段
      recipientInfo.value = {
        roleId: roleData.roleId || roleData.role?.roleId,
        name: roleData.name || roleData.role?.name,
        // 添加头像URL
        avatarUrl:
          resp?.roleInfo?.headImg ||
          roleData?.headImg ||
          roleData?.role?.headImg ||
          "",
        // 战力转换为亿为单位
        power: (function (p) {
          const billion = 100000000;
          return (p / billion).toFixed(2);
        })(roleData.power || roleData.role?.power || 0),
        powerUnit: "亿",
        // 扩展更多角色信息
        serverName: roleData.serverName || roleData.role?.serverName || "",
        legionName: resp?.legionInfo?.name || "",
        legionId: resp?.legionInfo?.id || 0,
      };

      // 格式化角色名，处理特殊字符
      const displayName = recipientInfo.value.name || "未知角色";

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 查询成功: 找到角色 ${displayName} (ID: ${recipientInfo.value.roleId})，战力: ${recipientInfo.value.power}${recipientInfo.value.powerUnit} ===`,
        type: "success",
      });

      message.success("查询成功");
    } else {
      const errorMsg = "未找到该角色信息";
      recipientIdError.value = errorMsg;

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 查询失败: ${errorMsg} ===`,
        type: "error",
      });

      message.error(errorMsg);
    }
  } catch (error) {
    // 详细的错误处理
    console.error("查询接收者信息失败:", error);

    let errorMsg = "查询失败";
    let logType = "error";

    // 根据错误类型提供更友好的错误信息
    if (error.message.includes("连接失败")) {
      errorMsg = "WebSocket连接失败，请检查网络或账号状态";
    } else if (
      error.message.includes("timeout") ||
      error.message.includes("超时")
    ) {
      errorMsg = "查询超时，请稍后重试";
      logType = "warning";
    } else if (error.message.includes("200160")) {
      errorMsg = "功法系统未开启";
    } else {
      errorMsg = `查询失败: ${error.message}`;
    }

    recipientIdError.value = errorMsg;

    // 记录错误日志
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== ${errorMsg} ===`,
      type: logType,
    });

    // 显示用户友好的错误提示
    message.error(errorMsg);
  } finally {
    isQueryingRecipient.value = false;
    tokenStore.closeWebSocketConnection(firstTokenId);
    if (ownsSlot) releaseConnectionSlot();
    await releaseManualLease();

    // 记录查询完成
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 查询操作完成 ===`,
      type: "info",
    });
  }
};

const confirmLegacyGift = async () => {
  if (!recipientIdInput.value || !recipientInfo.value) {
    message.error("请先查询并确认接收者信息");
    return;
  }

  if (!securityPassword.value) {
    message.error("请输入安全密码");
    return;
  }

  // 调用增强版批量赠送功能
  await batchLegacyGiftSendEnhanced();

  // 关闭模态框
  showLegacyGiftModal.value = false;
  // 清空安全密码
  securityPassword.value = "";
};

const executeHelper = () => {
  if (helperType.value !== "pointsBox") {
    if (helperSettings.count % 10 !== 0 || helperSettings.count < 10) {
      message.warning("消耗数量必须是10的整数倍，最小为10");
      return;
    }
  }
  showHelperModal.value = false;
  if (helperType.value === "box") {
    batchOpenBox();
  } else if (helperType.value === "fish") {
    batchFish();
  } else if (helperType.value === "recruit") {
    batchRecruit();
  } else if (helperType.value === "pointsBox") {
    batchOpenBoxByPoints();
  }
};

const openRedeemCodeModal = () => {
  loadBatchSettings();
  batchSettings.cdkCodes = batchSettings.cdkCodes || "";
  batchSettings.cdkPlatformType = batchSettings.cdkPlatformType || "h5";
  showRedeemCodeModal.value = true;
};

const saveRedeemCodeConfig = async () => {
  batchSettings.cdkCodes = batchSettings.cdkCodes || "";
  batchSettings.cdkPlatformType = batchSettings.cdkPlatformType || "h5";
  localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
  await saveServerBatchSettings(serverBatchSettingsPayload());
  message.success("兑换码配置已保存");
};

const executeRedeemCodes = async () => {
  if (!batchSettings.cdkCodes?.trim()) {
    message.error("请先填写兑换码");
    return;
  }

  await saveRedeemCodeConfig();
  showRedeemCodeModal.value = false;
  await batchRedeemCodes();
};

// Dream Buy Modal Logic
const showDreamBuyModal = ref(false);
const dreamBuyList = ref([]);

// Black Market Purchase Modal Logic
const showBlackMarketPurchaseModal = ref(false);
const blackMarketPurchaseList = ref(createDefaultBlackMarketPurchaseList());

const openBlackMarketPurchaseModal = () => {
  blackMarketPurchaseList.value = normalizeBlackMarketPurchaseList(
    batchSettings.blackMarketPurchaseList?.length
      ? batchSettings.blackMarketPurchaseList
      : createDefaultBlackMarketPurchaseList(),
  ).map((item) => ({ ...item }));

  showBlackMarketPurchaseModal.value = true;
};

const addBlackMarketPurchaseItem = () => {
  blackMarketPurchaseList.value.push(createBlackMarketPurchaseEntry());
};

const applyBlackMarketCatalogItem = (index, itemId) => {
  blackMarketPurchaseList.value[index] = {
    ...blackMarketPurchaseList.value[index],
    ...createBlackMarketPurchaseEntry(itemId),
  };
};

const removeBlackMarketPurchaseItem = (index) => {
  blackMarketPurchaseList.value.splice(index, 1);
};

const resetBlackMarketPurchaseList = () => {
  blackMarketPurchaseList.value = createDefaultBlackMarketPurchaseList();
};

const saveBlackMarketPurchaseConfig = async () => {
  const normalized = normalizeBlackMarketPurchaseList(
    blackMarketPurchaseList.value,
  );

  if (normalized.length === 0) {
    message.error("请至少配置一项黑市采购条目");
    return;
  }

  batchSettings.blackMarketPurchaseList = normalized;
  await saveBatchSettings();

  showBlackMarketPurchaseModal.value = false;
  message.success("黑市采购清单已保存");
};

const openDreamBuyModal = () => {
  // Load saved settings
  dreamBuyList.value = batchSettings.dreamPurchaseList || [];
  showDreamBuyModal.value = true;
};

const toggleDreamItem = (itemKey, checked) => {
  if (checked) {
    if (!dreamBuyList.value.includes(itemKey)) {
      dreamBuyList.value.push(itemKey);
    }
  } else {
    dreamBuyList.value = dreamBuyList.value.filter((k) => k !== itemKey);
  }
};

const saveDreamBuyConfig = async () => {
  // Save settings
  batchSettings.dreamPurchaseList = [...dreamBuyList.value];
  await saveBatchSettings();

  showDreamBuyModal.value = false;
  message.success("梦境购买配置已保存");
};

const selectGoldItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in goldItemsConfig) {
    const items = goldItemsConfig[merchantId];
    items.forEach((index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const selectAllItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in merchantConfig) {
    const items = merchantConfig[merchantId].items;
    items.forEach((_, index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const clearAllItems = () => {
  dreamBuyList.value = [];
};

// 注: formationOptions, bossTimesOptions 已从 @/utils/batch 导入

const loadSettings = (tokenId) => {
  try {
    const raw = localStorage.getItem(`daily-settings:${tokenId}`);
    const defaultSettings = {
      arenaFormation: 1,
      towerFormation: 1,
      bossFormation: 1,
      bossTimes: 2,
      claimBottle: true,
      payRecruit: true,
      openBox: true,
      arenaEnable: true,
      claimHangUp: true,
      claimEmail: true,
      blackMarketPurchase: true,
    };
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
  } catch (error) {
    console.error("Failed to load settings:", error);
    return null;
  }
};

const openSettings = async (token) => {
  currentSettingsTokenId.value = token.id;
  currentSettingsTokenName.value = token.name;
  try {
    await syncAccountsToNas({ quiet: true });
    const serverId = scheduleTokenValue(token);
    const account = serverAccounts.value.find(
      (item) => String(item.id) === String(serverId),
    );
    const settings = normalizeTaskSettingsValue(account?.daily_settings);
    if (settings) {
      localStorage.setItem(
        `daily-settings:${token.id}`,
        JSON.stringify(settings),
      );
    }
  } catch {
    // Keep the local mirror when the server is temporarily unavailable.
  }
  const saved = loadSettings(token.id);
  Object.assign(currentSettings, saved);
  showSettingsModal.value = true;
};

const normalizeTaskSettingsValue = (value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
};

const saveSettings = async () => {
  if (currentSettingsTokenId.value) {
    try {
      await syncAccountsToNas({ quiet: true });
      const token = tokenStore.gameTokens.find(
        (item) => item.id === currentSettingsTokenId.value,
      );
      const serverId = token ? scheduleTokenValue(token) : null;
      if (!serverId) throw new Error("没有找到对应的服务器账号");
      const settings = { ...currentSettings };
      await requestBatchServer(`/api/tokens/${encodeURIComponent(serverId)}`, {
        method: "PATCH",
        body: { daily_settings: settings },
      });
      localStorage.setItem(
        `daily-settings:${currentSettingsTokenId.value}`,
        JSON.stringify(settings),
      );
      message.success(`已保存 ${currentSettingsTokenName.value} 的设置`);
      showSettingsModal.value = false;
    } catch (error) {
      message.error(`保存账号设置失败：${error.message}`);
    }
  }
};

// Task Template Functions

const loadTaskTemplates = () => {
  const templates = localStorage.getItem("task-templates");
  const parsed = templates ? JSON.parse(templates) : [];
  taskTemplates.value = parsed;
  return parsed;
};

const openApplyTemplateModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  // 重置选择
  selectedTemplateId.value = null;
  selectedTokensForApply.value = [];
  showApplyTemplateModal.value = true;
};

const handleSelectAllForApply = (checked) => {
  if (checked) {
    selectedTokensForApply.value = sortedTokens.value.map((token) => token.id);
  } else {
    selectedTokensForApply.value = [];
  }
};

const applyTemplate = async () => {
  if (!selectedTemplateId.value || selectedTokensForApply.value.length === 0) {
    message.error("请选择模板和要应用的账号");
    return;
  }

  // 找到选中的模板
  const templates = loadTaskTemplates();
  const template = templates.find((t) => t.id === selectedTemplateId.value);
  if (!template) {
    message.error("模板不存在");
    return;
  }

  await syncAccountsToNas({ quiet: true });
  let successCount = 0;
  let failedCount = 0;
  for (const tokenId of selectedTokensForApply.value) {
    try {
      const token = tokenStore.gameTokens.find((item) => item.id === tokenId);
      const serverId = token ? scheduleTokenValue(token) : null;
      if (!serverId) throw new Error("账号未同步到服务器");
      const accountSettings = {
        ...template.settings,
        templateId: template.id,
      };
      await requestBatchServer(`/api/tokens/${encodeURIComponent(serverId)}`, {
        method: "PATCH",
        body: { daily_settings: accountSettings },
      });
      localStorage.setItem(
        `daily-settings:${tokenId}`,
        JSON.stringify(accountSettings),
      );
      successCount++;
    } catch {
      failedCount++;
    }
  }

  if (failedCount) {
    message.warning(`模板已应用 ${successCount} 个账号，${failedCount} 个失败`);
  } else {
    message.success(`已成功应用模板到 ${successCount} 个账号`);
  }
  showApplyTemplateModal.value = false;
};

// Template Manager Functions
const openTemplateManagerModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  showTemplateManagerModal.value = true;
};

const openEditTemplateModal = (template) => {
  // 加载模板数据到当前编辑模板
  currentTemplateId.value = template.id;
  currentTemplateName.value = template.name;
  Object.assign(currentTemplate, template.settings);
  showTaskTemplateModal.value = true;
};

const updateTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  // 找到并更新模板
  const templates = loadTaskTemplates();
  const templateIndex = templates.findIndex(
    (t) => t.id === currentTemplateId.value,
  );
  if (templateIndex === -1) {
    message.error("模板不存在");
    return;
  }

  // 更新模板
  templates[templateIndex] = {
    ...templates[templateIndex],
    name: currentTemplateName.value.trim(),
    settings: {
      ...currentTemplate,
    },
    updatedAt: new Date().toISOString(),
  };

  // 保存模板到localStorage
  localStorage.setItem("task-templates", JSON.stringify(templates));

  // 更新模板列表
  taskTemplates.value = templates;

  message.success(`已更新模板 "${templates[templateIndex].name}"`);
  showTaskTemplateModal.value = false;

  // 重置编辑状态
  resetTemplateForm();
};

const deleteTaskTemplate = (templateId) => {
  // 确认删除
  // eslint-disable-next-line no-alert -- Preserve the existing native notification or confirmation flow.
  if (confirm("确定要删除这个模板吗？")) {
    // 找到并删除模板
    const templates = loadTaskTemplates();
    const filteredTemplates = templates.filter((t) => t.id !== templateId);

    // 保存模板到localStorage
    localStorage.setItem("task-templates", JSON.stringify(filteredTemplates));

    // 更新模板列表
    taskTemplates.value = filteredTemplates;

    message.success("模板已删除");
  }
};

const resetTemplateForm = () => {
  currentTemplateId.value = null;
  currentTemplateName.value = "";
  Object.assign(currentTemplate, {
    arenaFormation: 1,
    towerFormation: 1,
    bossFormation: 1,
    bossTimes: 2,
    claimBottle: true,
    payRecruit: true,
    openBox: true,
    arenaEnable: true,
    claimHangUp: true,
    claimEmail: true,
    blackMarketPurchase: true,
  });
};

const openAccountTemplateModal = () => {
  // 加载账号模板引用关系
  loadAccountTemplateReferences();
  showAccountTemplateModal.value = true;
};

const loadAccountTemplateReferences = () => {
  const templates = loadTaskTemplates();
  const references = [];

  // 遍历所有账号，获取其模板引用
  sortedTokens.value.forEach((token) => {
    const settingsStr = localStorage.getItem(`daily-settings:${token.id}`);
    if (settingsStr) {
      try {
        const settings = JSON.parse(settingsStr);
        const templateId = settings.templateId;
        const template = templates.find((t) => t.id === templateId);

        references.push({
          tokenId: token.id,
          tokenName: token.name,
          templateId,
          templateName: template ? template.name : "未引用模板",
        });
      } catch (e) {
        console.error(`解析账号 ${token.name} 的设置失败:`, e);
      }
    } else {
      // 没有设置的账号
      references.push({
        tokenId: token.id,
        tokenName: token.name,
        templateId: null,
        templateName: "未引用模板",
      });
    }
  });

  accountTemplateReferences.value = references;
  filteredAccountTemplates.value = references;
};

const filterAccountTemplates = () => {
  if (!selectedTemplateForFilter.value) {
    filteredAccountTemplates.value = accountTemplateReferences.value;
  } else {
    filteredAccountTemplates.value = accountTemplateReferences.value.filter(
      (item) => item.templateId === selectedTemplateForFilter.value,
    );
  }
};

const openNewTemplateModal = () => {
  // 重置表单，准备创建新模板
  resetTemplateForm();
  showTaskTemplateModal.value = true;
};

// 修改saveTaskTemplate函数，支持新增和编辑
const saveTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  const templates = loadTaskTemplates();

  if (currentTemplateId.value) {
    // 更新现有模板
    updateTaskTemplate();
  } else {
    // 创建新模板
    const template = {
      id: Date.now().toString(),
      name: currentTemplateName.value.trim(),
      settings: {
        ...currentTemplate,
      },
      createdAt: new Date().toISOString(),
    };

    // 添加新模板
    templates.push(template);
    localStorage.setItem("task-templates", JSON.stringify(templates));

    // 更新模板列表
    taskTemplates.value = templates;

    message.success(`已保存模板 "${template.name}"`);
    showTaskTemplateModal.value = false;

    // 重置表单
    resetTemplateForm();
  }
};

const currentRunningTokenId = ref(null);
const batchProgress = computed(() =>
  calculateBatchProgress(
    selectedTokens.value,
    tokenStatus.value,
    isRunning.value,
  ),
);
const logs = ref([]);
const serverLogs = ref([]);
const serverLogsLoading = ref(false);
const logSource = ref("local");
const logContainer = ref(null);
const autoScrollLog = ref(true);
const logTypeFilter = ref("all");

const normalizedServerLogs = computed(() =>
  serverLogs.value.map((entry) => {
    const status = String(entry.level || entry.status || "info");
    return {
      time: formatLogTime(entry.created_at),
      type:
        status === "error"
          ? "error"
          : status === "success"
            ? "success"
            : status === "warning" || status === "warn"
              ? "warning"
              : "info",
      message: entry.message || "",
    };
  }),
);

const displayLogs = computed(() =>
  logSource.value === "server" ? normalizedServerLogs.value : logs.value,
);

const filteredLogs = computed(() => {
  return displayLogs.value.filter((log) =>
    matchesLogType(log.type, logTypeFilter.value),
  );
});

const errorCount = computed(() => {
  return filteredLogs.value.filter((log) => log.type === "error").length;
});

const currentRunningTokenName = computed(() => {
  const t = tokens.value.find((x) => x.id === currentRunningTokenId.value);
  return t ? t.name : "";
});

// Selection logic
const isAllSelected = computed(
  () =>
    selectedTokens.value.length === tokens.value.length &&
    tokens.value.length > 0,
);
const isIndeterminate = computed(
  () =>
    selectedTokens.value.length > 0 &&
    selectedTokens.value.length < tokens.value.length,
);

const handleSelectAll = (checked) => {
  if (checked) {
    selectedTokens.value = tokens.value.map((t) => t.id);
  } else {
    selectedTokens.value = [];
  }
};

const getStatusType = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "running") return "info";
  return "default";
};

const getStatusText = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "已完成";
  if (status === "failed") return "失败";
  if (status === "stopped") return "已停止";
  if (status === "pending") return "待继续";
  if (status === "running") return "执行中";
  return "等待中";
};

// =====================
// Token分组管理相关方法
// =====================

/**
 * 创建新分组
 */
const createNewGroup = () => {
  if (!newGroupName.value.trim()) {
    message.warning("请输入分组名称");
    return;
  }

  const newGroup = tokenStore.createTokenGroup(
    newGroupName.value.trim(),
    newGroupColor.value,
  );

  // 添加选中的Token到新分组
  if (newGroupSelectedTokens.value.length > 0) {
    newGroupSelectedTokens.value.forEach((tokenId) => {
      tokenStore.addTokenToGroup(newGroup.id, tokenId);
    });
  }

  message.success("分组创建成功");
  newGroupName.value = "";
  newGroupColor.value = "#1677ff";
  newGroupSelectedTokens.value = [];
};

const selectAllNewGroup = () => {
  newGroupSelectedTokens.value = sortedTokens.value.map((t) => t.id);
};

const deselectAllNewGroup = () => {
  newGroupSelectedTokens.value = [];
};

/**
 * 删除分组
 */
const deleteGroup = (groupId) => {
  // eslint-disable-next-line no-alert -- Preserve the existing native notification or confirmation flow.
  if (confirm("确定要删除这个分组吗？分组中的token不会被删除。")) {
    tokenStore.deleteTokenGroup(groupId);
    message.success("分组已删除");
  }
};

/**
 * 保存编辑的分组
 */
const saveEditGroup = () => {
  if (!editingGroupId.value) return;

  if (!editingGroupName.value.trim()) {
    message.warning("请输入分组名称");
    return;
  }

  tokenStore.updateTokenGroup(editingGroupId.value, {
    name: editingGroupName.value.trim(),
    color: editingGroupColor.value,
  });

  message.success("分组已更新");
  editingGroupId.value = null;
  editingGroupName.value = "";
  editingGroupColor.value = "";
};

/**
 * 开始编辑分组
 */
const startEditGroup = (groupId) => {
  const group = tokenGroups.value.find((g) => g.id === groupId);
  if (group) {
    editingGroupId.value = groupId;
    editingGroupName.value = group.name;
    editingGroupColor.value = group.color;
  }
};

/**
 * 取消编辑分组
 */
const cancelEditGroup = () => {
  editingGroupId.value = null;
  editingGroupName.value = "";
  editingGroupColor.value = "";
};

/**
 * 切换分组选择状态
 */
const toggleGroupSelection = (groupId) => {
  const index = selectedGroups.value.indexOf(groupId);
  if (index > -1) {
    selectedGroups.value.splice(index, 1);
  } else {
    selectedGroups.value.push(groupId);
  }

  // 更新selectedTokens
  updateSelectedTokensFromGroups();
};

/**
 * 判断分组是否被选中
 */
const isGroupSelected = (groupId) => {
  return selectedGroups.value.includes(groupId);
};

/**
 * 根据选中的分组更新selectedTokens
 */
const updateSelectedTokensFromGroups = () => {
  const tokenIds = new Set();

  selectedGroups.value.forEach((groupId) => {
    const validTokenIds = tokenStore.getValidGroupTokenIds(groupId);
    validTokenIds.forEach((id) => tokenIds.add(id));
  });

  selectedTokens.value = Array.from(tokenIds);
};

/**
 * 一键清除所有分组选择
 */
const clearAllGroupSelection = () => {
  selectedGroups.value = [];
  selectedTokens.value = [];
};

/**
 * 添加token到分组
 */
const addTokenToSelectedGroup = (groupId, tokenId) => {
  tokenStore.addTokenToGroup(groupId, tokenId);
  message.success("已将token添加到分组");
};

/**
 * 从分组移除token
 */
const removeTokenFromSelectedGroup = (groupId, tokenId) => {
  tokenStore.removeTokenFromGroup(groupId, tokenId);
  message.success("已将token从分组移除");
};

/**
 * 获取分组中有效的token ID列表（用于模板中展示）
 */
const getValidGroupTokenIds = (groupId) => {
  return tokenStore.getValidGroupTokenIds(groupId);
};

/**
 * 获取分组中的token列表
 */

// 注: pickArenaTargetId, FISH_TARGET, ARENA_TARGET, getTodayStartSec, isTodayAvailable, calculateMonthProgress 已从 @/utils/batch 导入

const addLog = (log) => {
  const normalizedLog = {
    ...log,
    time: formatLogTime(log.time),
  };
  // 添加日志数据到数组
  logs.value.push(normalizedLog);
  queueBrowserLog(normalizedLog);

  // 限制logs数组大小，防止内存占用过大
  const maxLogEntries = batchSettings.maxLogEntries || 1000;
  if (logs.value.length > maxLogEntries) {
    logs.value = logs.value.slice(-maxLogEntries);
  }

  // 尝试DOM操作，但不依赖nextTick确保日志显示
  // 在后台运行时，浏览器可能会限制DOM操作
  try {
    if (logContainer.value && autoScrollLog.value) {
      // 直接尝试滚动，不使用nextTick
      logContainer.value.scrollTop = logContainer.value.scrollHeight;
    }
  } catch (error) {
    // 忽略DOM操作错误，确保日志数据仍然被记录
    console.warn("Failed to scroll log container:", error);
  }

  // 同时使用nextTick作为后备，确保在页面回到前台时能正确滚动
  nextTick(() => {
    try {
      if (logContainer.value && autoScrollLog.value) {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      }
    } catch (error) {
      // 忽略错误
    }
  });
};

watch(autoScrollLog, (newValue) => {
  if (newValue && logContainer.value) {
    nextTick(() => {
      try {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      } catch (error) {
        // 忽略DOM操作错误
        console.warn("Failed to scroll log container:", error);
      }
    });
  }
});

const copyLogs = () => {
  if (filteredLogs.value.length === 0) {
    message.warning("没有可复制的日志");
    return;
  }
  const logText = filteredLogs.value
    .map((log) => `${log.time} ${log.message}`)
    .join("\n");
  navigator.clipboard
    .writeText(logText)
    .then(() => {
      message.success("日志已复制到剪贴板");
    })
    .catch((err) => {
      message.error(`复制日志失败: ${err.message}`);
    });
};

const clearLogs = () => {
  if (logSource.value === "server") serverLogs.value = [];
  else logs.value = [];
  message.success("日志已清空");
};

const loadServerLogs = async () => {
  serverLogsLoading.value = true;
  try {
    serverLogs.value = await loadServerTaskLogs({
      limit: logTypeFilter.value === "all" ? 300 : 5000,
    });
  } catch (error) {
    message.error(`读取服务器日志失败：${error.message}`);
  } finally {
    serverLogsLoading.value = false;
  }
};

watch(logSource, (source) => {
  if (source === "server") loadServerLogs();
});

watch(logTypeFilter, () => {
  if (logSource.value === "server") loadServerLogs();
});

const waitForConnection = async (
  tokenId,
  timeout = batchSettings.connectionTimeout,
) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const status = tokenStore.getWebSocketStatus(tokenId);
    if (status === "connected") return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};

// 全局连接队列控制 - 限制并发连接数
const connectionQueue = { active: 0 };

const waitForConnectionSlot = async () => {
  while (connectionQueue.active >= batchSettings.maxActive) {
    if (shouldStop.value) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (shouldStop.value) {
    const error = new Error("批量任务已停止，取消等待连接槽位");
    error.interrupted = true;
    throw error;
  }
  connectionQueue.active++;
};

const releaseConnectionSlot = () => {
  if (connectionQueue.active > 0) {
    connectionQueue.active--;
  }
};

/**
 * Establish a connection and report whether this caller owns a queue slot.
 * @param {string} tokenId Account identity.
 * @param {number} maxRetries Whether connection retry is allowed.
 * @param {Function|null} onSlotChange Optional ownership notification.
 * @returns {Promise<boolean>} True after connection initialization.
 */
const ensureConnection = async (
  tokenId,
  maxRetries = 2,
  onSlotChange = null,
) => {
  const latestToken = tokens.value.find((t) => t.id === tokenId);
  if (!latestToken) {
    throw new Error(`Token not found: ${tokenId}`);
  }

  const leaseTokenIds = (
    selectedTokens.value.length ? selectedTokens.value : [tokenId]
  )
    .map((id) => {
      const token = tokens.value.find((item) => item.id === id);
      return token ? scheduleTokenValue(token) : id;
    })
    .filter(Boolean);
  await ensureManualLease(leaseTokenIds).catch((error) => {
    throw new Error(`获取服务器手动执行租约失败：${error.message}`);
  });

  const status = tokenStore.getWebSocketStatus(tokenId);
  let connected = status === "connected";

  if (!connected) {
    // 等待连接槽位，限制并发连接数
    await waitForConnectionSlot();
    onSlotChange?.(true);

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在连接... (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
      type: "info",
    });

    tokenStore.createWebSocketConnection(
      tokenId,
      latestToken.token,
      latestToken.wsUrl,
    );
    connected = await waitForConnection(tokenId);

    if (!connected && maxRetries > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `连接超时，尝试重连...`,
        type: "warning",
      });

      tokenStore.closeWebSocketConnection(tokenId);
      await new Promise((r) => setTimeout(r, batchSettings.reconnectDelay));

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `正在重连...`,
        type: "info",
      });

      const refreshedToken = tokens.value.find((t) => t.id === tokenId);
      tokenStore.createWebSocketConnection(
        tokenId,
        refreshedToken.token,
        refreshedToken.wsUrl,
      );

      connected = await waitForConnection(tokenId);
    }

    if (!connected) {
      // 连接失败，释放槽位
      try {
        tokenStore.closeWebSocketConnection(tokenId);
      } finally {
        releaseConnectionSlot();
        onSlotChange?.(false);
      }
      throw new Error("连接失败 (重试后仍超时)");
    }
  }

  // 连接成功，槽位保持占用，直到任务完成后手动释放

  // Initialize Game Data (Critical for Battle Version and Session)
  try {
    // Fetch Role Info first (Standard flow)
    await tokenStore.sendMessageWithPromise(
      tokenId,
      "role_getroleinfo",
      {},
      5000,
    );

    // Fetch Battle Version
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "fight_startlevel",
      {},
      5000,
    );
    if (res?.battleData?.version) {
      tokenStore.setBattleVersion(res.battleData.version);
    }
  } catch (e) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `初始化数据失败: ${e.message}`,
      type: "warning",
    });
  }

  return true;
};

let manualLeaseReleaseTimer = null;
watch(isRunning, (running, previous) => {
  if (manualLeaseReleaseTimer) clearTimeout(manualLeaseReleaseTimer);
  if (!previous || running) return;
  manualLeaseReleaseTimer = setTimeout(() => {
    if (!isRunning.value) releaseManualLease();
  }, 1500);
});

const createTaskDeps = () => ({
  selectedTokens,
  tokens,
  tokenStatus,
  isRunning,
  shouldStop,
  ensureConnection,
  releaseConnectionSlot,
  connectionQueue,
  batchSettings,
  tokenStore,
  addLog,
  message,
  currentRunningTokenId,
  // 延迟配置
  delayConfig: {
    command: batchSettings.commandDelay,
    task: batchSettings.taskDelay,
    action: batchSettings.actionDelay,
    battle: batchSettings.battleDelay,
    refresh: batchSettings.refreshDelay,
    long: batchSettings.longDelay,
  },
  // 其他特定依赖
  logs,
  logContainer,
  autoScrollLog,
  nextTick,
  // 设置相关
  currentSettings,
  helperSettings,
  weirdTowerMaxClimb,
  // 功法赠送相关
  recipientIdInput,
  recipientInfo,
  securityPassword,
  giftQuantity,
  // 竞技场相关辅助函数
  pickArenaTargetId,
  getTodayStartSec,
  isTodayAvailable,
  calculateMonthProgress,
  // 配置加载函数
  loadSettings,
});

// 初始化任务模块
const tasksHangUp = createTasksHangUp(createTaskDeps());
const {
  claimHangUpRewards,
  batchAddHangUpTime,
  batchclubsign,
  batchApplyLegion,
  batchWarGuessCheer,
  batchWarGuessClaimRewards,
  queryLegionById,
} = tasksHangUp;

const runServerStudyManual = async () => {
  if (selectedTokens.value.length === 0) return;
  const serverTokenIds = selectedTokens.value
    .map((tokenId) => {
      const token = tokens.value.find(
        (entry) => String(entry.id) === String(tokenId),
      );
      return token ? scheduleTokenValue(token) : null;
    })
    .filter(Boolean)
    .map(String);
  if (serverTokenIds.length === 0) {
    message.error("所选账号尚未映射到服务器，请先同步账号");
    return;
  }
  try {
    const result = await runServerStudy(serverTokenIds);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `服务器已开始一键答题，共 ${result.accountCount || serverTokenIds.length} 个账号；有剩余题目时会持续尝试`,
      type: "info",
    });
    message.success("服务器答题任务已启动，请到服务器日志查看结果");
  } catch (error) {
    message.error(`启动服务器答题失败：${error.message}`);
  }
};

const tasksBottle = createTasksBottle(createTaskDeps());
const { resetBottles, batchlingguanzi } = tasksBottle;

const tasksTower = createTasksTower(createTaskDeps());
const { climbTower, climbWeirdTower, skinChallenge, batchUseAndMergeItems } =
  tasksTower;

const tasksItem = createTasksItem(createTaskDeps());
const {
  batchOpenBox,
  batchOpenBoxByPoints,
  batchClaimBoxPointReward,
  batchFish,
  batchRecruit,
  batchRedeemCodes,
  batchHeroUpgrade,
  batchBookUpgrade,
  batchClaimStarRewards,
  batchClaimPeachTasks,
  batchGenieSweep,
} = tasksItem;

const tasksDungeon = createTasksDungeon(createTaskDeps());
const { batchmengjing, batchBuyDreamItems } = tasksDungeon;

const tasksArena = createTasksArena(createTaskDeps());
const {
  batcharenafight,
  batchArenaClearTickets,
  batchTopUpFish,
  batchTopUpArena,
} = tasksArena;

const handleArenaClearTickets = async () => {
  showArenaClearModal.value = false;
  await batchArenaClearTickets(arenaClearCount.value);
};

const tasksStore = createTasksStore(createTaskDeps());
const {
  legion_storebuygoods,
  legionStoreBuySkinCoins,
  clubMonthlyStorePurchase,
  clubWeeklyStorePurchase,
  store_syncpurchaseconfig,
  store_purchase,
  collection_claimfreereward,
  activity_claimrolluppack,
  activity_buystoregoods,
} = tasksStore;

const tasksLegacy = createTasksLegacy(createTaskDeps());
const { batchLegacyClaim, batchLegacyGiftSendEnhanced } = tasksLegacy;

const tasksFootball = createTasksFootball(createTaskDeps());
const { batchFootballBet } = tasksFootball;

const tasksApex = createTasksApex(createTaskDeps());
const { batchApexGuess } = tasksApex;

const tasksCampChallenge = createTasksCampChallenge(createTaskDeps());
const { batchCampChallenge, batchCampChallengePet, batchCampClaimTasks } =
  tasksCampChallenge;
const tasksXuanwuBlessing = createTasksXuanwuBlessing(createTaskDeps());
const { batchXuanwuBlessing } = tasksXuanwuBlessing;

// 营地挑战模式选择
const campChallengeMode = ref("pet");
const campChallengeModeOptions = [
  { label: "挑战宠物", value: "pet" },
  { label: "随机挑战人员", value: "random" },
  { label: "领取任务奖励", value: "claim" },
];
const campChallengeModeLabel = computed(() => {
  return (
    campChallengeModeOptions.find((o) => o.value === campChallengeMode.value)
      ?.label || ""
  );
});
const onCampChallengeModeChange = async (val) => {
  campChallengeMode.value = val;
  if (val === "pet") {
    await batchCampChallengePet();
  } else if (val === "claim") {
    await batchCampClaimTasks();
  } else {
    await batchCampChallenge();
  }
};

// 盐杯竞猜 pick 选择
const footballPick = ref(3);
const footballPickOptions = [
  { label: "主胜", value: 1 },
  { label: "平局", value: 2 },
  { label: "客胜", value: 3 },
];
const footballPickLabel = computed(() => {
  return (
    footballPickOptions.find((o) => o.value === footballPick.value)?.label || ""
  );
});
const onFootballPickChange = async (val) => {
  footballPick.value = val;
  await batchFootballBet(val);
};

const startBatch = async () => {
  if (isRunning.value || selectedTokens.value.length === 0) return;

  isRunning.value = true;
  shouldStop.value = false;
  setBrowserLogContext({
    runId: `browser_${Date.now()}`,
    taskType: "startBatch",
    source: "browser-manual",
  });

  // Reset status
  selectedTokens.value.forEach((id) => {
    tokenStatus.value[id] = "waiting";
  });

  // 并行执行任务，但通过connectionQueue限制并发连接数
  const taskPromises = selectedTokens.value.map(async (tokenId) => {
    if (shouldStop.value) return;

    tokenStatus.value[tokenId] = "running";

    const token = tokens.value.find((t) => t.id === tokenId);
    if (!token) {
      tokenStatus.value[tokenId] = "failed";
      addLog({
        time: new Date().toLocaleTimeString(),
        message: "账号已移除，跳过执行",
        type: "error",
      });
      return;
    }
    let ownsSlot = false;
    try {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 开始执行: ${token.name} ===`,
        type: "info",
      });
      await ensureConnection(tokenId, 2, (owned) => {
        ownsSlot = owned;
      });
      const runner = new DailyTaskRunner(tokenStore, {
        commandDelay: batchSettings.commandDelay,
        taskDelay: batchSettings.taskDelay,
      });
      const manualSettings = runner.loadSettings?.(tokenId) || {};
      manualSettings.boxType = batchSettings.defaultBoxType;
      manualSettings.blackMarketPurchaseList = (
        batchSettings.blackMarketPurchaseList || []
      ).map((item) => ({ ...item }));
      const result = await runner.run(
        tokenId,
        {
          shouldStop: () => shouldStop.value,
          onLog: (log) =>
            addLog({ ...log, message: `${token.name}: ${log.message}` }),
          onProgress: (progress) =>
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name}: 服务器每日任务完成并领奖 ${progress}%`,
              type: "info",
            }),
        },
        manualSettings,
      );
      const incomplete = Number(result.incomplete) || 0;
      const failed = Number(result.failed) || 0;
      const deferred = Number(result.deferred) || 0;
      const complete = incomplete === 0 && failed === 0 && deferred === 0;
      tokenStatus.value[tokenId] = complete ? "completed" : "pending";
      addLog({
        time: new Date().toLocaleTimeString(),
        message: complete
          ? `=== ${token.name} 执行完成 ===`
          : `=== ${token.name} 本轮未完成，${incomplete} 个步骤待继续，${deferred} 个步骤延期，${failed} 个步骤失败 ===`,
        type: complete ? "success" : "warning",
      });
    } catch (error) {
      tokenStatus.value[tokenId] = error.interrupted ? "stopped" : "failed";
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name}: ${error.message}`,
        type: error.interrupted ? "warning" : "error",
      });
    } finally {
      if (ownsSlot) {
        try {
          tokenStore.closeWebSocketConnection(tokenId);
        } finally {
          releaseConnectionSlot();
        }
      }
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name} 连接清理结束  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
        type: "info",
      });
    }
  });

  try {
    await Promise.all(taskPromises);
  } finally {
    isRunning.value = false;
    currentRunningTokenId.value = null;
  }
  if (shouldStop.value)
    message.info("批量任务已停止，再次开始将按服务器任务列表补差");
  else if (
    selectedTokens.value.some((id) =>
      ["failed", "pending", "stopped"].includes(tokenStatus.value[id]),
    )
  )
    message.warning("本轮结束，仍有未完成任务，可再次开始继续");
  else message.success("批量任务执行结束");
  clearBrowserLogContext();
  flushBrowserLogs().catch(() => {});
};

const stopBatch = () => {
  shouldStop.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: "正在停止...",
    type: "warning",
  });
};
</script>

<style scoped>
.batch-daily-tasks {
  padding: 20px;
  height: 100vh;
  box-sizing: border-box;
  overflow: hidden;
}

.main-layout {
  display: flex;
  gap: 20px;
  height: 100%;
  overflow: hidden;
}

.left-column {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  padding-right: 8px;
}

.right-column {
  width: 400px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  height: 700px;
}

.page-header {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 20px;
  min-width: 0;
}

.page-header-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  min-width: 0;
}

.page-title {
  margin: 0;
  font-size: 24px;
  white-space: nowrap;
}

.primary-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px;
  background: #f8f9fa;
  border: 1px solid #e9ecef;
  border-radius: 8px;
}

.schedule-toolbar {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  min-width: 0;
  padding: 10px 12px;
  background: #f8f9fa;
  border: 1px solid #e9ecef;
  border-radius: 8px;
}

.schedule-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  color: #495057;
}

.schedule-next {
  font-size: 13px;
  color: #1677ff;
  overflow-wrap: anywhere;
}

.schedule-next strong {
  white-space: nowrap;
}

.schedule-empty {
  font-size: 13px;
  color: #6c757d;
}

.schedule-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  align-items: center;
  width: 100%;
  gap: 8px;
  min-width: 0;
}

.schedule-actions :deep(.n-button),
.schedule-actions :deep(.n-upload) {
  width: 100%;
}

.weekly-activity-status {
  font-size: 13px;
  color: #64748b;
  line-height: 1.4;
}

.token-item {
  display: flex;
  align-items: center;
}

.log-card {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.custom-card-header {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.log-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.card-title {
  min-width: 0;
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.log-count {
  margin-left: 8px;
  color: #86909c;
  font-size: 12px;
  font-weight: 400;
}

.log-source-switch {
  flex-shrink: 0;
}

.log-header-controls {
  display: flex;
  align-items: center;
  gap: 8px 12px;
  justify-content: flex-start;
  flex-wrap: wrap;
}

/* Cron Parser Styles */
.cron-parser {
  margin-top: 12px;
  padding: 12px;
  background-color: var(--bg-tertiary);
  border-radius: 8px;
}

.cron-validation {
  margin-bottom: 12px;
  padding: 8px;
  border-radius: 4px;
}

.cron-validation.success {
  background-color: rgba(24, 160, 88, 0.12);
}

.cron-validation.error {
  background-color: rgba(235, 87, 87, 0.12);
}

.cron-next-runs h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.cron-next-runs ul {
  list-style: none;
  padding: 0;
  margin: 0;
}

.cron-next-runs li {
  padding: 6px 0;
  font-size: 13px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-color);
}

.cron-next-runs li:last-child {
  border-bottom: none;
}

.log-card :deep(.n-card__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.batch-progress-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  color: var(--text-secondary);
  font-size: 12px;

  > span {
    flex: none;
    white-space: nowrap;
  }

  :deep(.n-progress) {
    flex: 1;
    min-width: 0;
  }
}

.log-container {
  flex: 1;
  overflow-y: auto;
  background: #f5f5f5;
  padding: 10px;
  border-radius: 4px;
  margin-top: 10px;
  font-family: monospace;
  min-height: 200px;
}

.log-item {
  margin-bottom: 4px;
  font-size: 12px;
}

.log-item.error {
  color: #d03050;
}

.log-item.success {
  color: #18a058;
}

.log-item.warning {
  color: #f0a020;
}

.log-item.info {
  color: #333;
}

.time {
  color: #999;
  margin-right: 8px;
  display: inline-block;
  min-width: 110px;
  white-space: nowrap;
}

.task-table-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.task-table-toolbar-meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}

.task-table-wrap {
  max-height: 62vh;
  overflow: auto;
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.task-table {
  width: 100%;
  min-width: 900px;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;
}

.task-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 10px 12px;
  background: var(--bg-tertiary, #f7f8fa);
  color: var(--text-secondary, #667085);
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
  border-bottom: 1px solid var(--border-color);
}

.task-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color);
  vertical-align: middle;
}

.task-table tbody tr:last-child td {
  border-bottom: none;
}

.task-table tbody tr:hover td {
  background: var(--bg-tertiary, #fafafa);
}

.task-row-disabled td {
  color: #98a2b3;
}

.task-name-cell {
  min-width: 150px;
  max-width: 240px;
}

.task-name {
  display: inline-block;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
  font-weight: 600;
}

.task-schedule-cell {
  white-space: nowrap;
}

.task-schedule-cell code {
  margin-left: 8px;
  color: #475467;
  font-size: 12px;
}

.task-time-cell {
  min-width: 150px;
  white-space: nowrap;
}

.task-next-cell {
  color: #1677ff;
  font-weight: 600;
}

.task-table-actions {
  position: sticky;
  right: 0;
  min-width: 300px;
  background: var(--card-color, #fff);
}

.task-table th.task-table-actions {
  z-index: 2;
}

.task-row-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.task-table-empty {
  padding: 36px 16px !important;
  color: #98a2b3;
  text-align: center;
}

.task-run-log-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.task-run-log-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.log-type-select,
.task-run-log-type-select {
  width: 112px;
}

.task-run-log-list {
  max-height: 62vh;
  overflow: auto;
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.task-run-log-row {
  display: grid;
  grid-template-columns: 170px 54px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-color);
}

.task-run-log-row:last-child {
  border-bottom: none;
}

.task-run-log-row:hover {
  background: var(--bg-tertiary, #fafafa);
}

.task-run-log-time {
  color: #667085;
  font-size: 12px;
  white-space: nowrap;
}

.task-run-log-message {
  min-width: 0;
  color: #344054;
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.task-table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 12px;
}

.token-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

/* Settings Modal Styles */
.settings-grid {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.setting-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.setting-label {
  font-size: 14px;
  color: #666;
}

.club-store-config-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.club-store-tabs :deep(.n-tabs-nav) {
  margin-bottom: 8px;
}

.club-store-tab-period {
  color: #667085;
  font-size: 12px;
}

.club-store-config-card {
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--card-color, #fff);
}

.club-store-config-card.selected {
  border-color: #1677ff;
  background: rgba(22, 119, 255, 0.06);
}

.club-store-config-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.club-store-config-meta {
  display: block;
  margin-top: 4px;
  color: #667085;
  font-size: 12px;
  line-height: 1.45;
}

.charm-layer-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 18px;
}

.charm-layer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

@media (max-width: 640px) {
  .charm-layer-grid {
    grid-template-columns: 1fr;
  }

  .club-store-config-grid {
    grid-template-columns: 1fr;
  }
}

.setting-switches {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.switch-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid #eee;
}

.switch-row:last-child {
  border-bottom: none;
}

.switch-label {
  font-size: 14px;
  color: #666;
}

.weird-tower-count-input {
  width: 86px;
  flex-shrink: 0;
}

.weird-tower-count-unit {
  display: inline-flex;
  align-items: center;
  height: 28px;
  color: #666;
  font-size: 14px;
}

/* Responsive Design */
@media (max-width: 1200px) {
  .right-column {
    width: 380px;
  }

  .schedule-toolbar {
    gap: 10px;
  }

  .schedule-actions {
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  }
}

@media (max-width: 992px) {
  .batch-daily-tasks {
    height: auto;
    overflow: visible;
  }

  .main-layout {
    flex-direction: column;
    height: auto;
    overflow: visible;
  }

  .left-column {
    overflow-y: visible;
    padding-right: 0;
  }

  .right-column {
    width: 100%;
    height: auto;
    flex-shrink: 0;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
  }
}

@media (max-width: 768px) {
  .batch-daily-tasks {
    padding: 12px;
    height: auto;
    min-width: 0;
    overflow: visible;
  }

  .main-layout {
    width: 100%;
    min-width: 0;
    height: auto;
    overflow: visible;
    flex-direction: column;
  }

  .left-column {
    overflow: visible;
    padding-right: 0;
    flex: none;
    height: auto;
  }

  .right-column {
    height: auto;
    width: 100%;
    flex: none;
  }

  .page-header {
    gap: 12px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
  }

  .page-header-main {
    flex-direction: column;
    align-items: stretch;
    flex-wrap: wrap;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    overflow-wrap: anywhere;
  }

  .page-title {
    flex: 0 0 auto;
    font-size: 22px;
    white-space: nowrap;
  }

  .primary-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    flex-wrap: wrap;
    gap: 8px;
  }

  .primary-actions :deep(.n-button) {
    width: 100%;
    min-width: 0;
    height: auto;
    min-height: 34px;
    padding-block: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .schedule-toolbar {
    gap: 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    overflow-wrap: anywhere;
  }

  .schedule-summary {
    align-items: flex-start;
    max-width: 100%;
    min-width: 0;
  }

  .schedule-next strong {
    white-space: normal;
  }

  .weekly-activity-status {
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .schedule-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    max-width: 100%;
    min-width: 0;
    gap: 8px;
  }

  .schedule-actions :deep(.n-button) {
    min-width: 0;
    height: auto;
    min-height: 34px;
    padding-block: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .log-title-row {
    align-items: center;
  }

  .card-title {
    flex: 1 1 160px;
    white-space: normal;
  }

  .log-card {
    height: auto !important;
  }

  .log-card :deep(.n-card__content) {
    flex: none !important;
    overflow: visible !important;
    display: block !important;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
    flex: none !important;
  }

  .log-header-controls {
    align-items: center;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 8px 12px;
  }

  .task-table-toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .task-table-toolbar :deep(.n-input) {
    width: 100%;
    max-width: none !important;
  }

  .task-table-toolbar-meta {
    align-items: stretch;
    flex-direction: column;
  }

  .task-table-toolbar-meta :deep(.n-select) {
    width: 100% !important;
  }

  .task-table-footer {
    justify-content: center;
  }

  /* 批量功法残卷赠送样式 */
  .recipient-info:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12);
  }

  /* 头像悬停效果 */
  .avatar-container:hover {
    transform: scale(1.05);
    box-shadow: 0 6px 16px rgba(102, 126, 234, 0.3);
  }

  /* 加载动画 */
  @keyframes spin {
    0% {
      transform: rotate(0deg);
    }

    100% {
      transform: rotate(360deg);
    }
  }

  /* Token分组管理样式 */
  .group-selection-section {
    padding: 12px;
    background-color: #f5f7fa;
    border-radius: 8px;
    border: 1px solid #e5e7eb;
  }

  .group-tag {
    padding: 8px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.3s ease;
    user-select: none;
    text-align: center;
    font-weight: 500;
  }

  .group-tag:hover {
    transform: translateY(-2px);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .group-tag-selected {
    color: white;
    font-weight: 600;
  }

  /* 响应式设计 */
  @media (max-width: 600px) {
    .recipient-info {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }

    .avatar-container {
      margin-bottom: 12px;
    }
  }
}
</style>
