const SAVE_KEY = 'usti-game';

export const TASKS = [
  {
    id: 'sikma',
    kind: 'visit',
    poi: 'sikma',
    title: 'Najděte šikmou věž',
    hint: 'Kostel Nanebevzetí stojí hned na jih od Mírového náměstí. Věž se odklání k Labi.',
    score: 100,
    reach: 18,
  },
  {
    id: 'cup',
    kind: 'collect',
    poi: 'cup',
    title: 'Vyzvedněte kávu v C\'UP',
    hint: 'Kavárna je na západním okraji modelu, u ulice Palachova. Vezměte kelímek u zahrádky.',
    score: 120,
    reach: 18,
    item: 'káva',
  },
  {
    id: 'magistrat',
    kind: 'deliver',
    poi: 'magistrat',
    title: 'Doneste kávu na magistrát',
    hint: 'Úřad je na západní straně centra. Kávu odevzdejte u vchodu.',
    score: 160,
    reach: 18,
    needs: 'káva',
  },
  {
    id: 'forum',
    kind: 'collect',
    poi: 'forum',
    title: 'Vyzvedněte lístek ve Foru',
    hint: 'Zlatý lístek leží u vstupu do obchodního centra jižně od náměstí.',
    score: 120,
    reach: 16,
    item: 'lístek',
  },
  {
    id: 'divadlo',
    kind: 'deliver',
    poi: 'divadlo',
    title: 'Odneste lístek do Divadla',
    hint: 'Divadlo je západně od Mírového náměstí. Lístek patří ke vchodu.',
    score: 160,
    reach: 18,
    needs: 'lístek',
  },
  {
    id: 'benes',
    kind: 'visit',
    poi: 'benes',
    title: 'Dojděte k mostu Dr. Beneše',
    hint: 'Obloukový most vede přes Labe východně od nádraží.',
    score: 100,
    reach: 22,
  },
  {
    id: 'mariansky',
    kind: 'visit',
    poi: 'mariansky',
    title: 'Dojděte k Mariánskému mostu',
    hint: 'Zavěšený most s dvěma pylony je dál po nábřeží na východ.',
    score: 100,
    reach: 24,
  },
  {
    id: 'vetruse',
    kind: 'timed',
    poi: 'vetruse',
    title: 'Na čas: vyjděte na Větruši',
    hint: 'Od Mariánského mostu se vraťte k železniční lávce a vyjděte na kopec. Máte 150 sekund.',
    score: 200,
    reach: 20,
    seconds: 150,
  },
  {
    id: 'namesti',
    kind: 'visit',
    poi: 'namesti',
    title: 'Vraťte se na Mírové náměstí',
    hint: 'Pochůzka končí tam, kde začala.',
    score: 100,
    reach: 20,
  },
];

function loadSave() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function createGame({ pois }) {
  const byId = new Map((pois || []).map((poi) => [poi.id, poi]));
  let active = false;
  let index = 0;
  let score = 0;
  let carrying = null;
  let completed = 0;
  let startedAt = 0;
  let taskStartedAt = 0;
  let toast = null;
  let finished = false;
  let lastComplete = null;

  function poiOf(task) {
    return task ? byId.get(task.poi) || null : null;
  }

  function currentTask() {
    if (!active || finished) return null;
    return TASKS[index] || null;
  }

  function currentGoal() {
    const task = currentTask();
    const poi = poiOf(task);
    if (!task || !poi) return null;
    return { ...poi, task };
  }

  function remaining(now) {
    const task = currentTask();
    if (!task || task.kind !== 'timed') return null;
    return Math.max(0, task.seconds - (now - taskStartedAt) / 1000);
  }

  function persist() {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      active,
      index,
      score,
      carrying,
      completed,
      finished,
    }));
  }

  function start(now = performance.now()) {
    active = true;
    finished = false;
    index = 0;
    score = 0;
    carrying = null;
    completed = 0;
    startedAt = now;
    taskStartedAt = now;
    toast = {
      title: 'Pochůzka začíná',
      text: TASKS[0].title,
      until: now + 2200,
    };
    lastComplete = null;
    persist();
    return currentTask();
  }

  function stop() {
    active = false;
    finished = false;
    carrying = null;
    toast = null;
    persist();
  }

  function restart(now = performance.now()) {
    return start(now);
  }

  function complete(task, now, extra = 0) {
    const gained = task.score + extra;
    score += gained;
    completed += 1;
    lastComplete = { task, gained, score, completed, total: TASKS.length };
    if (task.kind === 'collect') carrying = task.item;
    if (task.kind === 'deliver') carrying = null;
    const last = index >= TASKS.length - 1;
    toast = {
      title: last ? 'Pochůzka hotová' : 'Úkol splněn',
      text: last
        ? `Skóre ${score}. Centrum jste prošli.`
        : `${task.title} · +${gained}`,
      until: now + (last ? 9000 : 14000),
      done: last,
    };
    if (last) {
      finished = true;
      persist();
      return lastComplete;
    }
    index += 1;
    taskStartedAt = now;
    persist();
    return lastComplete;
  }

  function tick(x, z, now = performance.now()) {
    if (!active || finished) return { toast: liveToast(now), complete: null, failSoft: false };
    const task = currentTask();
    const poi = poiOf(task);
    if (!task || !poi) return { toast: liveToast(now), complete: null, failSoft: false };
    if (task.needs && carrying !== task.needs) {
      return { toast: liveToast(now), complete: null, failSoft: false };
    }
    const dist = Math.hypot(poi.x - x, poi.z - z);
    if (dist > (task.reach || 18)) return { toast: liveToast(now), complete: null, failSoft: false };
    let extra = 0;
    let failSoft = false;
    if (task.kind === 'timed') {
      const left = remaining(now);
      if (left <= 0) {
        extra = -Math.round(task.score * 0.45);
        failSoft = true;
      } else extra = Math.round(left) * 2;
    }
    const done = complete(task, now, extra);
    return { toast: liveToast(now), complete: done, failSoft };
  }

  function liveToast(now) {
    if (toast && now > toast.until) toast = null;
    return toast;
  }

  function snapshot(now = performance.now()) {
    const task = currentTask();
    const poi = poiOf(task);
    return {
      active,
      finished,
      index,
      total: TASKS.length,
      completed,
      score,
      carrying,
      task,
      poi,
      remaining: remaining(now),
      toast: liveToast(now),
      lastComplete,
      elapsed: active ? (now - startedAt) / 1000 : 0,
    };
  }

  function kindLabel(kind) {
    if (kind === 'collect') return 'Vyzvednout';
    if (kind === 'deliver') return 'Doručit';
    if (kind === 'timed') return 'Na čas';
    return 'Navštívit';
  }

  const saved = loadSave();

  return {
    tasks: TASKS,
    start,
    stop,
    restart,
    tick,
    snapshot,
    currentTask,
    currentGoal,
    kindLabel,
    isActive: () => active,
    saved,
  };
}
