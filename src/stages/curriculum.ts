/**
 * What a player meets for the first time in each campaign mission (author audit, never shown
 * in play; plan v2, 2026-12-03). A "unit" is something the player has to understand to use:
 * a chip key, a way to cut or to wait for a moment, a kind of craft, a kind of thing in the
 * sky, a kind of goal. Controls are read from what the screen offers and from the mission's
 * reference plan (the controls the intended solution needs); world and goal units from the
 * stage. Internal condition parts (metrics, all/hold) are not units.
 */
import type { RoutePlan, Stage } from '../world/types';

export type UnitKind = 'control' | 'craft' | 'world' | 'goal';
export type Unit = { id: string; kind: UnitKind; label: string };

const control = (id: string, label: string): Unit => ({ id, kind: 'control', label });

/** The chip keys this mission's palette shows (same rule as the planner); no plan needed. */
export function paletteTools(stage: Stage): string[] {
  const limits = (stage.rules.commandLimits ?? {}) as Record<string, number | undefined>;
  return [
    ...(stage.rocket ? ['turn', 'ignite', 'stop'] : []),
    ...((stage.rocket?.parts.length ?? 0) > 1 ? ['separate'] : []),
    ...(!stage.rocket && stage.rules.maneuverBudget > 0 ? ['push'] : []),
    ...(stage.rocket?.payloads?.length ? ['deploy'] : []),
  ].filter((k) => limits[k] !== 0);
}
export const TOOL_NAMES: Record<string, string> = {
  turn: '회전',
  ignite: '출력',
  stop: '끄기',
  separate: '분리',
  push: '추진',
  deploy: '위성 분리',
};
function tools(stage: Stage): Unit[] {
  return paletteTools(stage).map((k) => control('tool:' + k, TOOL_NAMES[k] + ' 칩'));
}

/** Ways of timing a chip the intended solution uses. */
function timing(plan: RoutePlan | undefined): Unit[] {
  if (!plan) return [];
  const out: Unit[] = [];
  const names: Record<string, string> = {
    speed: '속력에서 끄기',
    'apo-height': '궤도 높이에서 끄기',
    'peri-height': '궤도 높이에서 끄기',
    apoapsis: '원점·근점에 맞추기',
    periapsis: '원점·근점에 맞추기',
    altitude: '높이에 맞추기',
    near: '목표에 다가갈 때 맞추기',
    phase: '목표 각도에 맞추기',
    angle: '위치각에 맞추기',
    after: '앞 순간 뒤에 맞추기',
  };
  const ids: Record<string, string> = {
    'apo-height': 'orbit-height',
    'peri-height': 'orbit-height',
    apoapsis: 'apsis',
    periapsis: 'apsis',
  };
  for (const c of [...(plan.engineCommands ?? []), ...plan.impulses]) {
    const at = (c as { burn?: { at?: string } }).burn?.at ?? (c as { at?: string }).at;
    if (at && names[at] && !(at === 'after' && (c as { ref?: string }).ref === 'launch'))
      out.push(control('at:' + (ids[at] ?? at), names[at]));
    if ((c as { actorId?: string }).actorId && (c as { actorId?: string }).actorId !== 'craft')
      out.push({ id: 'craft:dropped', kind: 'craft', label: '분리한 단 조작' });
  }
  if (plan.launchHold) out.push(control('at:launch-hold', '발사 기다리기'));
  return out;
}

export function missionUnits(stage: Stage): Unit[] {
  const units: Unit[] = [];
  if (stage.rocket) units.push(control('launch:burn', '발사 연소'));
  else if (stage.rules.launchLimit > 0) units.push(control('launch:cold', '냉가스 발사 세기·방향'));
  units.push({
    id: stage.rocket ? 'craft:rocket' : 'craft:cold-gas',
    kind: 'craft',
    label: stage.rocket ? '로켓' : '냉가스 기체',
  });
  if ((stage.rocket?.parts.length ?? 0) > 1)
    units.push({ id: 'craft:stages', kind: 'craft', label: '여러 단' });
  if (stage.rocket?.payloads?.length)
    units.push({ id: 'craft:payloads', kind: 'craft', label: '실은 위성' });
  units.push(...tools(stage), ...timing(stage.referencePlans[0]));
  const objectNames: Record<string, string> = {
    station: '움직이는 목표물',
    satellite: '움직이는 목표물',
    gate: '관문',
    'landing-site': '착륙 지점',
    hazard: '위험 구역',
  };
  for (const o of stage.objects)
    if (objectNames[o.kind])
      units.push({
        id: 'world:' + (o.kind === 'satellite' ? 'station' : o.kind),
        kind: 'world',
        label: objectNames[o.kind],
      });
  if (stage.bodies.filter((b) => b.mu > 0 && b.kind !== 'barycenter').length > 1)
    units.push({ id: 'world:bodies', kind: 'world', label: '여러 천체' });
  if (stage.bodies.some((b) => b.kind === 'black-hole'))
    units.push({ id: 'world:black-hole', kind: 'world', label: '블랙홀' });
  if (stage.bodies.some((b) => b.kind === 'star') && stage.bodies.some((b) => b.motion))
    units.push({ id: 'world:sun', kind: 'world', label: '태양 둘레의 행성들' });
  if (stage.bodies.some((b) => b.atmosphere))
    units.push({ id: 'world:atmosphere', kind: 'world', label: '대기' });
  if (stage.rules.maxTimeUnlimited)
    units.push({ id: 'world:endless', kind: 'world', label: '시간 제한 없음' });
  const text = JSON.stringify(stage.goals);
  const goal = (id: string, label: string) => units.push({ id: 'goal:' + id, kind: 'goal', label });
  if (/"landed"|touchdownSafe/.test(text)) goal('landing', '착륙');
  if (/"orbitTurns"/.test(text)) goal('lap', '궤도 한 바퀴');
  if (
    /"metric":"speed","targetId":"[^"]+"/.test(text.replace(/\s/g, '')) ||
    /rendezvous/.test(text)
  )
    goal('together', '목표 곁에서 함께');
  if (/"energy"/.test(text)) goal('energy', '에너지');
  if (/"event":"gate"/.test(text.replace(/\s/g, ''))) goal('gate', '관문 지나기');
  if (/"metric":"altitude"/.test(text.replace(/\s/g, '')) && /"hold"/.test(text))
    goal('band', '높이 띠에 머무르기');
  const seen = new Set<string>();
  return units.filter((u) => (seen.has(u.id) ? false : (seen.add(u.id), true)));
}

/** Per mission in campaign order: the units it shows for the first time. */
export function curriculum(missions: Stage[]) {
  const seen = new Set<string>();
  return missions.map((stage) => {
    const fresh = missionUnits(stage).filter((u) => !seen.has(u.id));
    fresh.forEach((u) => seen.add(u.id));
    return { stage, fresh };
  });
}
