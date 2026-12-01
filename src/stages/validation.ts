import { goalReferences, objectiveGoals } from '../world/goals';
import { compileMarker, upgradeOrbitCorridors } from './goal-marker';
import { upgradeVisibleOrbitBands } from './orbit-band-migration';
import { upgradeLandingRules } from './landing-migration';
import { missionTimeLimit } from '../world/program';
import { planConstraints } from '../world/program';
import { fixedEnvironment } from './fixed-environment';
import { surfaceLaunch } from '../world/launch.ts';
import { conditionIssues, conditionCost } from '../world/conditions.ts';
import { length, sub } from '../physics/vector.ts';
import { type Stage } from '../world/types.ts';
export function issues(stage: Stage, allowIncomplete = false): string[] {
  const out: string[] = [];
  if (stage.version !== 2) out.push('지원하지 않는 스테이지 버전입니다.');
  if (
    stage.chapter &&
    (!/^[a-z0-9_:-]{1,128}$/i.test(stage.chapter.id) ||
      typeof stage.chapter.title !== 'string' ||
      !stage.chapter.title.trim() ||
      stage.chapter.title.length > 80 ||
      !Number.isFinite(stage.chapter.order))
  )
    out.push('챕터 이름·식별자·순서를 확인하세요.');
  if (
    stage.rules?.gravitationalConstant !== undefined &&
    (!Number.isFinite(stage.rules.gravitationalConstant) || stage.rules.gravitationalConstant <= 0)
  )
    out.push('G는 0보다 큰 유한한 값이어야 합니다.');
  if (
    stage.rules?.landingMode !== undefined &&
    !['standard', 'precision'].includes(stage.rules.landingMode)
  )
    out.push('착륙 판정 모드를 확인하세요.');
  if (stage.track !== undefined && !['campaign', 'tutorial'].includes(stage.track))
    out.push('스테이지 구분은 본편 또는 튜토리얼이어야 합니다.');
  if (stage.track === 'tutorial') {
    const t = stage.tutorial;
    if (
      !t ||
      !Number.isInteger(t.lesson) ||
      t.lesson < 1 ||
      !t.objective?.trim() ||
      !Array.isArray(t.steps) ||
      !t.steps.length ||
      // Two lessons hold every control (2026-12-01), told in parts: up to 40 steps each.
      t.steps.length > 40 ||
      new Set(t.steps.map((step) => step.id)).size !== t.steps.length ||
      t.steps.some(
        (step) =>
          !/^[a-z][a-z0-9-]{0,31}$/.test(step.id) ||
          !step.label?.trim() ||
          (step.detail !== undefined &&
            (typeof step.detail !== 'string' || step.detail.length > 2000)) ||
          (step.target !== undefined &&
            (typeof step.target !== 'string' ||
              step.target.length > 240 ||
              /[<>{}]/.test(step.target))) ||
          (step.part !== undefined && (typeof step.part !== 'string' || step.part.length > 40)) ||
          (step.passing !== undefined && typeof step.passing !== 'boolean') ||
          (step.check !== undefined &&
            (typeof step.check !== 'object' ||
              Object.keys(step.check).length !== 1 ||
              !['action', 'plan', 'flight', 'won'].includes(Object.keys(step.check)[0]))),
      )
    )
      out.push('튜토리얼 단계와 조작 체크를 확인하세요.');
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(stage.id))
    out.push('스테이지 ID는 UUID여야 합니다.');
  if (!stage.title?.trim()) out.push('스테이지 이름이 필요합니다.');
  if (!Array.isArray(stage.bodies) || !Array.isArray(stage.goals))
    out.push('장면과 목표 목록을 확인하세요.');
  if (!allowIncomplete && !stage.goals?.length) out.push('판정 오브젝트를 하나 이상 배치하세요.');
  if (!allowIncomplete && stage.spawn?.placed === false) out.push('로켓과 출발 위치를 배치하세요.');
  const records = [
    ...(stage.bodies ?? []),
    ...(stage.objects ?? []),
    ...(stage.goals ?? []),
    ...(stage.rocket?.parts ?? []),
    ...(stage.rocket?.payloads ?? []),
  ];
  const ids = new Set<string>();
  for (const r of records) {
    if (
      typeof r.id !== 'string' ||
      !/^[a-z0-9_:-]{1,128}$/i.test(r.id) ||
      ['__proto__', 'constructor', 'prototype', 'origin'].includes(r.id) ||
      ids.has(r.id)
    )
      out.push('오브젝트 ID는 안전한 영문·숫자 식별자로 서로 달라야 합니다.');
    ids.add(r.id);
  }
  if (stage.bodies?.length > 64 || stage.objects?.length > 1000 || stage.goals?.length > 100)
    out.push('이 버전의 제작 범위를 초과했습니다 (천체 64, 오브젝트 1000, 목표 100).');
  ids.add('origin');
  for (const b of stage.bodies ?? []) {
    if (
      b.dynamic &&
      (![b.dynamic.velocity?.x, b.dynamic.velocity?.y].every(Number.isFinite) ||
        (b.dynamic.epoch !== undefined && !Number.isFinite(b.dynamic.epoch)) ||
        b.motion)
    )
      out.push('운동 천체의 초기 속도와 궤도 모드를 확인하세요.');
    if (
      b.atmosphere &&
      (![b.atmosphere.height, b.atmosphere.density, b.atmosphere.scaleHeight].every(
        Number.isFinite,
      ) ||
        b.atmosphere.height <= 0 ||
        b.atmosphere.density < 0 ||
        b.atmosphere.scaleHeight <= 0)
    )
      out.push('대기 높이·밀도·감쇠 길이를 확인하세요.');
    if (
      !['planet', 'moon', 'star', 'black-hole', 'barycenter'].includes(b.kind) ||
      !/^#[0-9a-f]{6}$/i.test(b.color)
    )
      out.push('천체 종류와 색을 확인하세요.');
    if (
      ![b.mu, b.radius, b.position?.x, b.position?.y, b.estimateMu].every(Number.isFinite) ||
      (b.kind !== 'barycenter' && b.mu <= 0) ||
      b.mu < 0 ||
      b.radius <= 0 ||
      b.estimateMu <= 0
    )
      out.push(`${b.name}: 천체 수치를 확인하세요.`);
    if (b.motion) {
      if (
        !stage.bodies.some((p) => p.id === b.motion!.parentId) ||
        b.motion.parentId === b.id ||
        b.motion.radius <= 0 ||
        ![b.motion.radius, b.motion.phase].every(Number.isFinite)
      )
        out.push(`${b.name}: 공전 중심과 반지름을 확인하세요.`);
      const visited = new Set([b.id]);
      let parent = stage.bodies.find((p) => p.id === b.motion?.parentId);
      while (parent) {
        if (visited.has(parent.id)) {
          out.push(`${b.name}: 공전 관계가 순환합니다.`);
          break;
        }
        visited.add(parent.id);
        parent = stage.bodies.find((p) => p.id === parent!.motion?.parentId);
      }
    }
  }
  for (const o of stage.objects ?? []) {
    if (
      o.physicalRadius !== undefined &&
      (!Number.isFinite(o.physicalRadius) || o.physicalRadius <= 0)
    )
      out.push('실제 물체의 충돌 크기를 확인하세요.');
    if (
      o.dynamic &&
      (![o.dynamic.velocity?.x, o.dynamic.velocity?.y].every(Number.isFinite) ||
        o.motion ||
        o.surface)
    )
      out.push('비행 물체의 초기 속도와 운동 모드를 확인하세요.');
    if (
      o.surface &&
      (!stage.bodies.some((b) => b.id === o.surface!.bodyId) ||
        !Number.isFinite(o.surface.angle) ||
        o.motion ||
        o.dynamic)
    )
      out.push('착륙 지점의 기준 천체와 표면 위치를 확인하세요.');
    if (o.kind === 'landing-site' && !o.surface) out.push('착륙 지점은 천체 표면에 배치하세요.');
    if (
      o.kind === 'path' &&
      (!Array.isArray(o.points) ||
        o.points.length < 2 ||
        o.points.length > 512 ||
        o.points.some((p) => ![p.x, p.y].every(Number.isFinite)))
    )
      out.push('목표 경로에는 유효한 점 2~512개가 필요합니다.');
    if (
      o.motion &&
      (!stage.bodies.some((b) => b.id === o.motion!.parentId) ||
        !Number.isFinite(o.motion.radius) ||
        o.motion.radius <= 0 ||
        !Number.isFinite(o.motion.phase))
    )
      out.push('오브젝트의 공전 관계를 확인하세요.');
    if (
      ![
        'sensor',
        'gate',
        'hazard',
        'station',
        'path',
        'satellite',
        'debris',
        'landing-site',
      ].includes(o.kind) ||
      !['speed', 'gravity', 'distance', 'direction', 'clock'].includes(o.sensor) ||
      ![o.radius, o.angle, o.position?.x, o.position?.y].every(Number.isFinite) ||
      o.radius <= 0
    )
      out.push(`${o.name}: 오브젝트 수치를 확인하세요.`);
  }
  for (const g of stage.goals ?? []) {
    if (g.marker) {
      try {
        if (!['area', 'orbit', 'velocity', 'surface', 'state', 'passage'].includes(g.marker.kind))
          throw Error('표식 종류');
        const generated = compileMarker(stage, g);
        if (
          g.marker.managed !== false &&
          JSON.stringify(generated.condition) !== JSON.stringify(g.condition)
        )
          out.push('표식 그림과 실제 조건이 일치하지 않습니다. 다시 계산하세요.');
      } catch {
        out.push('판정 오브젝트의 배치·대상·형태를 확인하세요.');
      }
    }
    if (goalReferences(g.condition).some((id) => !stage.goals.some((goal) => goal.id === id)))
      out.push('연결 판정의 대상이 이 장면에 없습니다.');
    out.push(...conditionIssues(g.condition, ids));
    if (
      typeof g.title !== 'string' ||
      !g.title.trim() ||
      ![g.startTime, g.endTime, g.position?.x, g.position?.y].every(Number.isFinite) ||
      g.startTime < 0 ||
      (!g.endTimeUnlimited && g.endTime > missionTimeLimit(stage)) ||
      (!g.endTimeUnlimited && g.startTime > g.endTime)
    )
      out.push(`${g.title}: 목표 시간과 위치를 확인하세요.`);
    if (
      !Array.isArray(g.dependsOn) ||
      g.dependsOn.some((id) => id === g.id || !stage.goals.some((x) => x.id === id))
    )
      out.push(`${g.title}: 선행 목표를 확인하세요.`);
    if (
      g.display &&
      (!records.some((x) => x.id === g.display!.targetId) ||
        ![g.display.min, g.display.max].every(Number.isFinite) ||
        g.display.min < 0 ||
        g.display.max < g.display.min)
    )
      out.push('목표 표시 영역을 확인하세요.');
  }
  const states = new Map<string, number>();
  const visitGoal = (id: string): boolean => {
    if (states.get(id) === 1) return true;
    if (states.get(id) === 2) return false;
    states.set(id, 1);
    const goal = stage.goals.find((g) => g.id === id);
    if (goal && [...goal.dependsOn, ...goalReferences(goal.condition)].some(visitGoal)) return true;
    states.set(id, 2);
    return false;
  };
  const cyclic = stage.goals?.some((g) => visitGoal(g.id));
  if (cyclic) out.push('목표 선행 관계가 순환합니다.');
  if (!cyclic && stage.goals) {
    const costs = new Map<string, number>();
    const cost = (id: string): number => {
      if (costs.has(id)) return costs.get(id)!;
      const g = stage.goals.find((g) => g.id === id);
      const value = g ? conditionCost(g.condition, cost) : 0;
      costs.set(id, value);
      return value;
    };
    if (stage.goals.reduce((n, g) => n + cost(g.id), 0) > 32768)
      out.push(
        '판정 조합의 실시간 계산량이 너무 큽니다. 중복 연결 또는 집합의 교차 조합을 줄이세요 (확장 노드 32768 이내).',
      );
  }
  if (stage.goals?.length && !objectiveGoals(stage).length)
    out.push('완료 판정의 최상위 목표가 필요합니다.');
  if (stage.rocket) {
    const r = stage.rocket;
    if (
      r.payloads &&
      (!Array.isArray(r.payloads) ||
        r.payloads.length > 64 ||
        r.payloads.some(
          (p) =>
            ![p.mass, p.area, p.releaseSpeed].every(Number.isFinite) ||
            p.mass <= 0 ||
            p.area < 0 ||
            p.releaseSpeed < 0 ||
            p.releaseSpeed > 1 ||
            !p.name?.trim(),
        ))
    )
      out.push('탑재체는 최대 64개이며 질량·항력·분리 스프링 속력을 확인하세요.');
    if (
      !Number.isFinite(r.payloadMass) ||
      r.payloadMass <= 0 ||
      !Array.isArray(r.parts) ||
      r.parts.length < 1 ||
      r.parts.length > 6
    )
      out.push('로켓 탑재체 질량과 1~6단 구성을 확인하세요.');
    else
      for (const part of r.parts)
        if (
          ![
            part.dryMass,
            part.fuelMass,
            part.thrust,
            part.exhaustSpeed,
            part.area,
            part.maxQ,
            part.maxHeat,
            part.ignitionLimit,
          ].every(Number.isFinite) ||
          part.dryMass <= 0 ||
          part.fuelMass < 0 ||
          part.thrust <= 0 ||
          part.exhaustSpeed <= 0 ||
          part.area <= 0 ||
          part.maxQ <= 0 ||
          part.maxHeat <= 0 ||
          !Number.isInteger(part.ignitionLimit) ||
          part.ignitionLimit < 1 ||
          part.ignitionLimit > 20 ||
          (part.turnRate !== undefined &&
            (!Number.isFinite(part.turnRate) || part.turnRate <= 0 || part.turnRate > Math.PI * 4))
        )
          out.push('로켓 단의 질량·추력·연료·재점화·보호 한계를 확인하세요.');
  }
  if (stage.published !== undefined && typeof stage.published !== 'boolean')
    out.push('배포 여부는 참/거짓이어야 합니다.');
  if (
    !Number.isFinite(stage.order) ||
    typeof stage.description !== 'string' ||
    stage.title.length > 200 ||
    stage.description.length > 4000
  )
    out.push('스테이지 순서와 설명을 확인하세요.');
  const r = stage.rules;
  if (
    r.timelineDuration !== undefined &&
    (!Number.isFinite(r.timelineDuration) ||
      r.timelineDuration <= 0 ||
      (!r.maxTimeUnlimited && !r.timelineUnlimited && r.timelineDuration > r.maxTime))
  )
    out.push('타임라인 길이는 0초보다 크고 전체 임무 시간 이하여야 합니다.');
  for (const flag of [
    r.maxTimeUnlimited,
    r.timelineUnlimited,
    ...stage.goals.map((g) => g.endTimeUnlimited),
  ])
    if (flag !== undefined && typeof flag !== 'boolean')
      out.push('무제한 시간 옵션은 참/거짓이어야 합니다.');
  if (
    stage.audit.timeLimit !== undefined &&
    (!Number.isFinite(stage.audit.timeLimit) ||
      stage.audit.timeLimit <= 0 ||
      stage.audit.timeLimit > 600)
  )
    out.push('자동 검사 시간은 0~600초 사이의 유한한 양수여야 합니다.');
  if (
    r.commandLimits &&
    Object.entries(r.commandLimits).some(
      ([key, value]) =>
        !['ignite', 'stop', 'turn', 'separate', 'push', 'deploy'].includes(key) ||
        !Number.isInteger(value) ||
        value! < 0 ||
        value! > 64,
    )
  )
    out.push('예약별 한도는 0~64 사이 정수로 지정하세요.');
  if (
    !r ||
    ![r.launchLimit, r.maneuverBudget, r.maxTime, r.worldRadius, r.sensorSlots].every(
      Number.isFinite,
    ) ||
    r.launchLimit < 0 ||
    r.maneuverBudget < 0 ||
    r.maxTime <= 0 ||
    r.maxTime > 600 ||
    r.worldRadius <= 0 ||
    !Number.isInteger(r.sensorSlots) ||
    r.sensorSlots < 0 ||
    r.sensorSlots > 64
  )
    out.push('발사·시간·장비 제한을 확인하세요.');
  if (
    ![
      stage.spawn?.position?.x,
      stage.spawn?.position?.y,
      stage.spawn?.velocity?.x,
      stage.spawn?.velocity?.y,
      stage.camera?.x,
      stage.camera?.y,
      stage.camera?.zoom,
    ].every(Number.isFinite) ||
    stage.camera.zoom <= 0
  )
    out.push('시작 위치와 카메라를 확인하세요.');
  const launch = stage.bodies.find((b) => b.id === stage.launchBodyId);
  if (
    stage.launchBodyId &&
    (!launch || !['planet', 'moon'].includes(launch.kind) || !Number.isFinite(stage.launchAngle))
  )
    out.push('출발 천체와 표면 발사 위치를 지정하세요.');
  else if (
    launch &&
    (length(sub(stage.spawn.position, surfaceLaunch(stage)!.position)) > 0.00001 ||
      length(sub(stage.spawn.velocity, surfaceLaunch(stage)!.velocity)) > 0.00001)
  )
    out.push('출발점은 선택한 천체의 표면 발사대여야 합니다.');
  if (
    !stage.audit ||
    !Number.isInteger(stage.audit.samples) ||
    stage.audit.samples < 16 ||
    stage.audit.samples > 2048 ||
    !Number.isInteger(stage.audit.seed) ||
    !Number.isFinite(stage.audit.maxPassRate) ||
    stage.audit.maxPassRate < 0 ||
    stage.audit.maxPassRate > 1
  )
    out.push('설계 검사 표본과 성공률 기준을 확인하세요.');
  if (!Array.isArray(stage.referencePlans) || stage.referencePlans.length > 30)
    out.push('기준 경로 목록을 확인하세요.');
  else
    for (const plan of stage.referencePlans) {
      if (
        !plan.launch ||
        ![plan.launch.x, plan.launch.y].every(Number.isFinite) ||
        length(plan.launch) > stage.rules.launchLimit + 1e-8 ||
        !Array.isArray(plan.impulses) ||
        plan.impulses.length > 10000
      ) {
        out.push('기준 경로의 발사 추진과 명령을 확인하세요.');
        continue;
      }
      if (
        plan.launchDv !== undefined &&
        (!stage.rocket || !Number.isFinite(plan.launchDv) || plan.launchDv <= 0)
      ) {
        out.push('기준 경로의 발사 연소 Δv를 확인하세요.');
        continue;
      }
      if (
        plan.launchHold !== undefined &&
        (!['phase', 'angle'].includes(plan.launchHold.at) ||
          !Number.isFinite(plan.launchHold.atAngle))
      ) {
        out.push('기준 경로의 발사 시점을 확인하세요.');
        continue;
      }
      if (plan.engineCommands !== undefined && !Array.isArray(plan.engineCommands)) {
        out.push('엔진 명령 목록을 확인하세요.');
        continue;
      }
      out.push(...planConstraints(stage, plan));
      const ids = new Set<string>();
      let cost = 0;
      for (const burn of plan.impulses) {
        if (
          typeof burn.id !== 'string' ||
          !/^[a-z0-9_:-]{1,128}$/i.test(burn.id) ||
          ['__proto__', 'constructor', 'prototype'].includes(burn.id) ||
          ids.has(burn.id) ||
          !burn.vector ||
          ![burn.time, burn.vector?.x, burn.vector?.y].every(Number.isFinite) ||
          !validTrigger(burn) ||
          (burn.heading !== undefined &&
            (!validHeading(burn.heading) ||
              !Number.isFinite(burn.magnitude) ||
              burn.magnitude! < 0)) ||
          (burn.rotate !== undefined &&
            (!Number.isFinite(burn.rotate) ||
              Math.abs(burn.rotate) > 180 ||
              !Number.isFinite(burn.magnitude) ||
              burn.magnitude! < 0)) ||
          burn.time < 0 ||
          burn.time > missionTimeLimit(stage)
        )
          out.push('기준 경로의 추진 시각·ID·벡터를 확인하세요.');
        ids.add(burn.id);
        cost += burn.magnitude ?? length(burn.vector);
      }
      if (cost > stage.rules.maneuverBudget + 1e-8)
        out.push('기준 경로가 수정 추진 예산을 초과했습니다.');
      if (plan.engineCommands) {
        if (!Array.isArray(plan.engineCommands) || plan.engineCommands.length > 10000)
          out.push('엔진 명령 개수를 확인하세요.');
        else
          for (const command of plan.engineCommands) {
            if (
              (command.releasePayload !== undefined &&
                (!stage.rocket?.payloads?.some((p) => p.id === command.releasePayload) ||
                  command.actorId !== 'craft' ||
                  command.separate ||
                  command.throttle !== undefined ||
                  command.direction !== undefined)) ||
              typeof command.id !== 'string' ||
              !/^[a-z0-9_:-]{1,128}$/i.test(command.id) ||
              ['__proto__', 'constructor', 'prototype'].includes(command.id) ||
              ids.has(command.id) ||
              !Number.isFinite(command.time) ||
              command.time < 0 ||
              command.time > missionTimeLimit(stage) ||
              (command.throttle !== undefined &&
                (!Number.isFinite(command.throttle) ||
                  command.throttle < 0 ||
                  command.throttle > 1)) ||
              (command.direction &&
                ![command.direction.x, command.direction.y].every(Number.isFinite)) ||
              (command.burn !== undefined &&
                (!validHeading(command.burn.heading) ||
                  !validTrigger(command.burn) ||
                  !Number.isFinite(command.burn.dv) ||
                  command.burn.dv <= 0 ||
                  command.separate ||
                  command.throttle !== undefined ||
                  command.direction !== undefined)) ||
              (command.at !== undefined &&
                (command.burn !== undefined || !validTrigger(command))) ||
              (command.rotate !== undefined &&
                (!Number.isFinite(command.rotate) ||
                  Math.abs(command.rotate) > 180 ||
                  command.direction !== undefined ||
                  command.heading !== undefined ||
                  command.burn !== undefined)) ||
              (command.heading !== undefined &&
                (!validHeading(command.heading) ||
                  command.direction !== undefined ||
                  command.burn !== undefined)) ||
              (command.actorId !== 'craft' &&
                !stage.rocket?.parts.some((p) => p.id === command.actorId))
            )
              out.push('엔진 명령의 대상·시각·방향·스로틀을 확인하세요.');
            ids.add(command.id);
          }
      }
      if (plan.deployments) {
        if (!Array.isArray(plan.deployments) || plan.deployments.length > stage.rules.sensorSlots)
          out.push('기준 경로의 부표 수를 확인하세요.');
        else
          for (const release of plan.deployments) {
            if (
              !release.id ||
              ids.has(release.id) ||
              !Number.isFinite(release.time) ||
              release.time < 0 ||
              release.time > missionTimeLimit(stage) ||
              !['speed', 'gravity', 'distance', 'direction', 'clock'].includes(release.kind)
            )
              out.push('기준 경로의 부표 명령을 확인하세요.');
            ids.add(release.id);
          }
      }
    }
  if (
    stage.rules.surfaceClearance !== undefined &&
    (!Number.isFinite(stage.rules.surfaceClearance) ||
      stage.rules.surfaceClearance <= 0 ||
      stage.rules.surfaceClearance > 0.05)
  )
    out.push('발사대 지면 여유를 확인하세요.');
  if (stage.learning) {
    const d = stage.learning;
    if (
      typeof d.briefing !== 'string' ||
      !Array.isArray(d.instruments) ||
      !Array.isArray(d.cues) ||
      d.instruments.length > 32 ||
      d.cues.length > 32
    )
      out.push('단서 설계는 안내 문구와 관측·상황 단서 각 32개 이내여야 합니다.');
    else {
      const evidenceIds = new Set<string>();
      for (const i of [...d.instruments, ...d.cues]) {
        if (
          !i.id ||
          evidenceIds.has(i.id) ||
          Object.hasOwn(Object.prototype, i.id) ||
          i.id === '__proto__' ||
          i.id === 'prototype'
        )
          out.push('관측·단서 ID를 확인하세요.');
        evidenceIds.add(i.id);
      }
      for (const i of d.instruments) {
        if (
          typeof i.label !== 'string' ||
          !['min', 'max', 'last'].includes(i.summary) ||
          !i.range ||
          ![i.range.min, i.range.max].every(Number.isFinite) ||
          i.range.min > i.range.max ||
          [i.range.below, i.range.inside, i.range.above].some((x) => typeof x !== 'string')
        )
          out.push('관측 이름·집계·안내 범위를 확인하세요.');
        out.push(
          ...conditionIssues(
            {
              kind: 'all',
              children: [
                i.when,
                {
                  kind: 'compare',
                  left: i.value,
                  operator: 'gte',
                  right: { kind: 'constant', value: 0 },
                },
              ],
            },
            ids,
          ),
        );
      }
      for (const c of d.cues) {
        if (typeof c.message !== 'string' || typeof c.pause !== 'boolean')
          out.push('상황 단서의 문구와 정지 설정을 확인하세요.');
        out.push(...conditionIssues(c.when, ids));
      }
    }
  }
  return [...new Set(out)];
}
export function parseStage(value: unknown, allowIncomplete = false): Stage {
  if (!value || typeof value !== 'object') throw new Error('스테이지 객체가 필요합니다.');
  try {
    const stage = upgradeLandingRules(
      upgradeVisibleOrbitBands(upgradeOrbitCorridors(fixedEnvironment(value as Stage))),
    );
    const errors = issues(stage, allowIncomplete && stage.published === false);
    if (errors.length) throw new Error(errors.join('\n'));
    return stage;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : '스테이지 형식을 확인하세요.');
  }
}

function validTrigger(t: {
  at?: unknown;
  altitude?: unknown;
  // 'near' stores its distance in `altitude` and its target in `phaseTarget`.
  delay?: unknown;
  ref?: unknown;
  atAngle?: unknown;
  phaseTarget?: unknown;
  body?: unknown;
}) {
  if (t.body !== undefined && typeof t.body !== 'string') return false;
  if (t.at === undefined) return t.altitude === undefined;
  if (
    ![
      'apoapsis',
      'periapsis',
      'altitude',
      'after',
      'angle',
      'phase',
      'near',
      'speed',
      'apo-height',
      'peri-height',
    ].includes(t.at as string)
  )
    return false;
  if (t.at === 'near')
    return (
      Number.isFinite(t.altitude) && (t.altitude as number) > 0 && typeof t.phaseTarget === 'string'
    );
  if (t.at === 'altitude') return Number.isFinite(t.altitude) && (t.altitude as number) >= 0;
  // 'speed' stores the speed (u/s) in `altitude`; with `phaseTarget`, relative to it.
  if (t.at === 'speed' || t.at === 'apo-height' || t.at === 'peri-height')
    return Number.isFinite(t.altitude) && (t.altitude as number) >= 0;
  if (t.at === 'after')
    return typeof t.ref === 'string' && Number.isFinite(t.delay) && (t.delay as number) >= 0;
  if (t.at === 'angle') return Number.isFinite(t.atAngle);
  if (t.at === 'phase') return Number.isFinite(t.atAngle) && typeof t.phaseTarget === 'string';
  return true;
}
function validHeading(h: unknown) {
  const v = h as { frame?: unknown; angle?: unknown; body?: unknown } | undefined;
  return (
    !!v &&
    (v.body === undefined || typeof v.body === 'string') &&
    ['prograde', 'retrograde', 'outward', 'inward', 'match'].includes(v.frame as string) &&
    Number.isFinite(v.angle) &&
    Math.abs(v.angle as number) <= 180
  );
}
