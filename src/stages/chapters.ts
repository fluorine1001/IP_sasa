import type { Stage } from '../world/types';
/**
 * The campaign: six chapters in order of difficulty, each a list of mission ids in
 * ascending difficulty (reservations needed, how often an early error breaks it, flights to
 * recover in the human model; scripts/_diff.mjs). Chapter 1 stays near "올라가기와 옆으로
 * 밀기" in difficulty (user, 2026-11-23: more chapters and missions, each with its own
 * physics/astronomy point).
 */
export const defaultChapters = [
  {
    id: 'departure',
    // The real milestone this chapter retraces, shown once when it is completed.
    milestone: '1957년 스푸트니크 1호가 처음으로 지구 궤도를 돌았습니다.',
    title: '첫 항해',
    order: 1,
    subtitle: '올라가기 · 다시 켜기 · 내려앉기 · 옆으로 · 첫 궤도',
    color: '#8bc9ac',
    // One new control per mission (plan v2, 2026-12-03): launch burn → light again and cut
    // at a time → cut on a speed or height → turn the nose → the first orbit (cut-offs on
    // orbit heights, a burn matched to the far point).
    stages: [
      '03932525-ba06-485c-bbe4-b3544c9ca766', // 처음 올라가기 — 발사 연소만
      'b6f2a0c4-1d7e-4a3b-9c58-2e4f7a91d0b3', // 다시 켜기 — 출력·끄기(시각)
      '919de805-2d96-41aa-b665-3e5a56e7ffc4', // 연료를 남긴 착륙 — 높이에서 켜고 속력에서 끄기
      'e3a7c1d9-5b2f-4e8a-b6c4-9d0f2a7e1c35', // 옆으로 — 회전(엔진은 기수 쪽으로)
      'aefa2afd-1717-4954-9413-a63c077320e8', // 올라가기와 옆으로 밀기 — 원지점에서 원궤도
    ],
  },
  {
    id: 'orbits',
    milestone: '1961년 보스토크 1호가 지구를 한 바퀴 돌고 역추진으로 내려왔습니다.',
    title: '궤도의 법칙',
    order: 2,
    subtitle: '단 분리 · 궤도 이탈 · 냉가스 기체',
    color: '#7fb4d8',
    stages: [
      '8bd96b65-4665-436c-b0da-e691771ac9e0', // 빈 단을 버리고 더 높이 — 단 분리
      '574342ee-254b-4d13-b91d-dfacceb34a25', // 궤도에서 내려오기 — 옆 속도 없애기(궤도 이탈)
      // The craft changes once, at the chapter's end: cold gas instead of an engine.
      'e2f965c4-0b94-4581-8470-28c961032e41', // 두 궤도 사이 — 냉가스 기체, 호만 전이
    ],
  },
  {
    id: 'rendezvous',
    milestone: '1965년 제미니 6A호와 7호가 궤도에서 처음으로 만났습니다.',
    title: '궤도 위의 작업',
    order: 3,
    subtitle: '따라잡기 · 만나기 · 내려놓기 · 회수',
    color: '#b4a2d4',
    stages: [
      '1e0d4c42-347c-45b3-887b-4dee0562498b', // 앞선 정거장 따라잡기 — 궤도 위상(느려져야 따라잡음)
      '87a30e7d-7ffe-4c70-8d9a-258882d5e7cc', // 우편 위성 — 직접 상승 랑데부
      'c5480107-cd96-43ff-b3d9-092d5e59896e', // 두 위성의 궤도 — 분리 후 각자 궤도
      '828dda53-5ef3-4326-b415-96c2937b8352', // 부스터의 귀환 — 회수
    ],
  },
  {
    id: 'moon',
    milestone: '1969년 아폴로 11호가 달에 내렸다가 지구로 돌아왔습니다.',
    title: '달과 함께',
    order: 4,
    subtitle: '착륙 · 자유 귀환 · 중력 도움',
    color: '#d8c38a',
    stages: [
      '142e7c6e-0185-4a3a-90ec-9878691285d1', // 지구에서 달에 내려놓기
      '42d65089-0828-4728-b762-91fc136eadf4', // 달을 돌아 돌아오기 — 자유 귀환 궤도(아폴로 13)
      'ac6286eb-23b2-4638-841d-fca4c00dec3e', // 달의 도움을 빌려 — 중력 도움
    ],
  },
  {
    id: 'expedition',
    milestone: '1973년 파이어니어 10호가 목성 곁을 지나며 태양을 벗어날 속도를 얻었습니다.',
    title: '먼 곳의 신호',
    order: 5,
    subtitle: '오베르트 효과 · 대기 포획 · 탈출 · 행성 사이',
    color: '#e5ae60',
    stages: [
      '4b8dc121-43af-4bdc-8eb7-7d3351e8ca93', // 검은 별의 중력 우물 — 오베르트 효과
      '2dec0cdf-026a-487f-a00e-cfc24d7a34ba', // 대기로 붙잡히기 — 대기 포획(에어로캡처)
      'efbf631d-ade7-4f04-8b76-5fd39a47a0d3', // 지구에서 태양 너머로 — 태양계 탈출
      'a0cbdf82-660a-4e97-8033-00e0cc0f4c0a', // 지구에서 화성의 위성으로 — 궤도 수정
    ],
  },
  {
    // No clock (user, 2026-12-03): each mission asks for a state, not a moment, and leaves
    // the when and the how to the player (scripts/chapter6/build.mjs).
    id: 'endless',
    milestone: '2012년 보이저 1호가 태양권 계면을 넘어 성간 공간에 들어섰습니다.',
    title: '끝없는 시간',
    order: 6,
    subtitle: '시간 제한 없음 · 긴 궤도 · 기다리기 · 다듬기 · 오르트 구름',
    color: '#9fb6e0',
    stages: [
      '3d9c12f4-3d75-4ed7-80dc-554733e7accd', // 멀리 갔다 돌아오기 — 긴 타원, 몇 분짜리 궤도
      'cc8c1ab8-b6a3-43fd-9165-04b2422abe8d', // 기다렸다 만나기 — 위상 맞추기, 호만 전이
      '8f77bfc8-93bc-4bd3-a626-e95bfd72ceb1', // 한 바퀴 내내 둥글게 — 원궤도 다듬기
      '97f60c04-7985-4775-8a6c-f2f24a663f69', // 오르트 구름까지 — 태양 탈출 속도, 보이저 1호
    ],
  },
  {
    id: 'proving-ground',
    order: 7,
    title: '시험장',
    subtitle: '쉬운 목표로 칩을 마음껏 시험하기',
    color: '#b8b2a4',
    // Not a step of the course: every rocket chip is open and the goals ask little.
    free: true,
    stages: [
      'a91c4e27-0d3b-4f6a-8e15-7b2c9d0e4f61', // 시험 비행 · 높이
      'c5d82b19-6e4a-4f03-9a7c-2b8e1f6d0a48', // 시험 비행 · 궤도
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
