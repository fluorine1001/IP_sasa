import type { Stage } from '../world/types';
/**
 * The campaign: five chapters in order of difficulty, each a list of mission ids in
 * ascending difficulty (reservations needed, how often an early error breaks it, flights to
 * recover in the human model; scripts/_diff.mjs). Chapter 1 stays near "올라가기와 옆으로
 * 밀기" in difficulty (user, 2026-11-23: more chapters and missions, each with its own
 * physics/astronomy point).
 */
export const defaultChapters = [
  {
    id: 'departure',
    title: '첫 항해',
    order: 1,
    subtitle: '올라가기 · 내려앉기 · 첫 궤도',
    color: '#8bc9ac',
    stages: [
      '03932525-ba06-485c-bbe4-b3544c9ca766', // 처음 올라가기 — 높이와 속도(에너지)
      'd1882ece-0767-4e60-8ade-36cf9fe229fd', // 달에 내려앉기 — 약한 중력, 감속 착륙
      '919de805-2d96-41aa-b665-3e5a56e7ffc4', // 연료를 남긴 착륙 — 감속 시점
      'cb18a810-056f-478e-a028-efb3c74ccb02', // 작은 달의 궤도 — 원궤도 속도
      'aefa2afd-1717-4954-9413-a63c077320e8', // 올라가기와 옆으로 밀기 — 원지점에서 원궤도
    ],
  },
  {
    id: 'orbits',
    title: '궤도의 법칙',
    order: 2,
    subtitle: '단 분리 · 궤도 옮기기 · 회수',
    color: '#7fb4d8',
    stages: [
      '25a45313-185d-4dfa-ab2f-df6e68c46404', // 무거운 행성에 내리기 — 강한 중력, 추력 대 무게
      '8bd96b65-4665-436c-b0da-e691771ac9e0', // 대기권의 문을 지나 — 단 분리, 대기
      'e2f965c4-0b94-4581-8470-28c961032e41', // 두 궤도 사이 — 호만 전이
      'c5480107-cd96-43ff-b3d9-092d5e59896e', // 두 위성의 궤도 — 분리 후 각자 궤도
      '828dda53-5ef3-4326-b415-96c2937b8352', // 부스터의 귀환 — 회수
    ],
  },
  {
    id: 'rendezvous',
    title: '궤도 위의 만남',
    order: 3,
    subtitle: '발사 창 · 따라잡기 · 속도 맞추기',
    color: '#b4a2d4',
    stages: [
      '1e0d4c42-347c-45b3-887b-4dee0562498b', // 궤도 위의 동행 — 상대 운동 없애기
      'a4f88ff2-e93d-462f-8c08-c138b4759975', // 낮은 위성과 만나기 — 빠른 낮은 궤도
      '87a30e7d-7ffe-4c70-8d9a-258882d5e7cc', // 우편 위성 — 직접 상승 랑데부
      '7ed6c106-745d-48a3-9e39-423bb6f12999', // 먼 궤도의 중계 위성 — 느린 높은 궤도
    ],
  },
  {
    id: 'moon',
    title: '달과 함께',
    order: 4,
    subtitle: '착륙 · 근접 통과 · 중력 도움',
    color: '#d8c38a',
    stages: [
      '142e7c6e-0185-4a3a-90ec-9878691285d1', // 지구에서 달에 내려놓기
      '5cc6f9e4-aa6a-4b8b-a64f-154016eb18d8', // 큰 위성 곁을 스치며 — 질량과 꺾임
      'ac6286eb-23b2-4638-841d-fca4c00dec3e', // 달의 도움을 빌려 — 중력 도움
    ],
  },
  {
    id: 'expedition',
    title: '먼 곳의 신호',
    order: 5,
    subtitle: '행성 사이 · 탈출 · 극한 중력',
    color: '#e5ae60',
    stages: [
      '4b8dc121-43af-4bdc-8eb7-7d3351e8ca93', // 검은 별의 중력 우물 — 탈출
      'efbf631d-ade7-4f04-8b76-5fd39a47a0d3', // 지구에서 태양 너머로 — 태양계 탈출
      'a0cbdf82-660a-4e97-8033-00e0cc0f4c0a', // 지구에서 화성의 위성으로 — 궤도 수정
    ],
  },
];
/** Where a mission sits: its own authored chapter, the campaign table, or (for missions made
 * in the workshop without one) a chapter by its number. */
function placed(stage: Stage) {
  for (const c of defaultChapters) {
    const at = c.stages.indexOf(stage.id);
    if (at >= 0) return { chapter: c, at };
  }
  return undefined;
}
export function chapterOf(stage: Stage) {
  const strip = ({ stages: _stages, ...c }: (typeof defaultChapters)[number]) => c;
  if (stage.chapter)
    return {
      ...stage.chapter,
      subtitle: defaultChapters.find((c) => c.id === stage.chapter!.id)?.subtitle ?? '제작자 임무',
      color: defaultChapters.find((c) => c.id === stage.chapter!.id)?.color ?? '#84bbd0',
    };
  const p = placed(stage);
  if (p) return strip(p.chapter);
  return strip(defaultChapters[stage.order <= 3 ? 0 : stage.order <= 8 ? 4 : 2]);
}
/** A mission's number inside its chapter (1-based), for "임무 03". */
export function missionNumber(stage: Stage) {
  const p = placed(stage);
  return p ? p.at + 1 : stage.order;
}
export function chapterChoices(stages: readonly Stage[]) {
  const choices = new Map(
    defaultChapters.map((c) => [c.id, { id: c.id, title: c.title, order: c.order }]),
  );
  for (const s of stages) if (s.chapter) choices.set(s.chapter.id, { ...s.chapter });
  return [...choices.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
export function campaignChapters(stages: readonly Stage[], completed: ReadonlySet<string>) {
  const groups = new Map<
    string,
    ReturnType<typeof chapterOf> & { stages: Stage[]; completed: number }
  >();
  // Campaign missions in their table order; others after them, by number.
  const rank = (s: Stage) => {
    const p = placed(s);
    return p ? p.chapter.order * 1000 + p.at : 100000 + s.order;
  };
  for (const s of [...stages]
    .filter((s) => s.track !== 'tutorial')
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))) {
    const chapter = chapterOf(s);
    let group = groups.get(chapter.id);
    if (!group) {
      group = { ...chapter, stages: [], completed: 0 };
      groups.set(chapter.id, group);
    }
    group.stages.push(s);
    group.completed += Number(completed.has(s.id));
  }
  return [...groups.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
