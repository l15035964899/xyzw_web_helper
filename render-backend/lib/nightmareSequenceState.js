function nowIso(now) {
  return (typeof now === "function" ? now() : new Date()).toISOString();
}

export function createNightmareSequenceState({
  taskId,
  teams,
  arenaFormations = {},
  startedAt = new Date(),
} = {}) {
  const timestamp = startedAt.toISOString();
  return {
    taskId: String(taskId),
    mode: "sequence",
    phase: "running",
    startedAt: timestamp,
    updatedAt: timestamp,
    resumeAt: null,
    teamSnapshots: teams.map((team) => ({ ...team })),
    teams: Object.fromEntries(
      teams.map((team, index) => [
        String(team.id),
        {
          id: String(team.id),
          name: team.name,
          order: index,
          crossWeek: Boolean(team.crossWeek),
          status: "pending",
          success: null,
          error: null,
          challengeState: null,
        },
      ]),
    ),
    arenaFormations: { ...arenaFormations },
  };
}

export function getNightmareSequenceGroups(state) {
  const snapshots = Array.isArray(state?.teamSnapshots)
    ? state.teamSnapshots
    : [];
  const terminal = new Set(["completed", "skipped"]);
  return {
    crossWeek: snapshots.filter(
      (team) =>
        team.crossWeek && !terminal.has(state.teams?.[String(team.id)]?.status),
    ),
    sequential: snapshots.filter(
      (team) =>
        !team.crossWeek &&
        !terminal.has(state.teams?.[String(team.id)]?.status),
    ),
  };
}

/**
 * Choose the next runnable team that can inherit a released cross-week anchor.
 * When another cross-week team is still pending or paused, no second anchor
 * is chosen because overlapping members could otherwise enter two rooms.
 */
export function findNightmareCrossWeekReplacement(
  state,
  { canPromote = () => true } = {},
) {
  const groups = getNightmareSequenceGroups(state);
  if (groups.crossWeek.length > 0) return null;
  return groups.sequential.find((team) => canPromote(team)) || null;
}

/**
 * Mutate a sequence snapshot so a sequential team becomes the active
 * cross-week anchor. Both the runtime snapshot and progress tracker must carry
 * the flag because pause/resume and restart recovery read different fields.
 */
export function promoteNightmareCrossWeekTeam(
  state,
  teamId,
  { promotedFrom = null, at = new Date() } = {},
) {
  const key = String(teamId);
  const snapshot = state?.teamSnapshots?.find(
    (team) => String(team.id) === key,
  );
  if (!snapshot || snapshot.crossWeek) return null;
  const tracker = state.teams?.[key];
  if (!tracker || ["completed", "skipped"].includes(tracker.status)) {
    return null;
  }
  snapshot.crossWeek = true;
  snapshot.crossWeekPromoted = true;
  snapshot.crossWeekPromotedFrom = promotedFrom ? String(promotedFrom) : null;
  tracker.crossWeek = true;
  tracker.crossWeekPromoted = true;
  tracker.crossWeekPromotedFrom = promotedFrom ? String(promotedFrom) : null;
  tracker.crossWeekPromotedAt = new Date(at).toISOString();
  return snapshot;
}

export class NightmareSequenceStateStore {
  constructor({ taskId, state, saveState }) {
    this.taskId = String(taskId);
    this.state = state;
    this.saveState = saveState;
    this.pending = Promise.resolve();
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.state));
  }

  update(mutator, { now = () => new Date() } = {}) {
    this.pending = this.pending.then(async () => {
      const next = this.snapshot();
      await mutator(next);
      next.taskId = this.taskId;
      next.updatedAt = nowIso(now);
      this.state = next;
      await this.saveState(this.snapshot());
      return this.snapshot();
    });
    return this.pending;
  }

  setPhase(phase, patch = {}) {
    return this.update((state) => {
      state.phase = phase;
      Object.assign(state, patch);
    });
  }

  updateTeam(teamId, patch = {}) {
    return this.update((state) => {
      const key = String(teamId);
      state.teams[key] = {
        ...(state.teams[key] || { id: key }),
        ...patch,
      };
    });
  }
}
