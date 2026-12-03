import type { RocketConfig, RocketState, Detached } from './rocket.ts';
import type { Condition, ConditionMemory, WindowMemory } from './conditions.ts';
import type { Vec } from '../physics/vector.ts';
export type Body = {
  id: string;
  name: string;
  kind: 'star' | 'planet' | 'moon' | 'black-hole' | 'barycenter';
  position: Vec;
  radius: number;
  mu: number;
  color: string;
  dynamic?: { velocity: Vec; epoch?: number };
  atmosphere?: { height: number; density: number; scaleHeight: number };
  spin?: number;
  hiddenGravity: boolean;
  estimateMu: number;
  motion?: { parentId: string; radius: number; phase: number; angularSpeed?: number };
};
export type DeviceKind = 'speed' | 'gravity' | 'distance' | 'direction' | 'clock';
export type WorldObject = {
  id: string;
  kind: 'sensor' | 'gate' | 'hazard' | 'station' | 'path' | 'satellite' | 'debris' | 'landing-site';
  name: string;
  position: Vec;
  radius: number;
  angle: number;
  points?: Vec[];
  sensor: DeviceKind;
  motion?: Body['motion'];
  dynamic?: { velocity: Vec; epoch?: number };
  surface?: { bodyId: string; angle: number };
  /** Old station records described a tracking point, not collision geometry. */
  physicalRadius?: number;
};
export type Goal = {
  editorSeed?: string;
  id: string;
  title: string;
  condition: Condition;
  position: Vec;
  startTime: number;
  endTime: number;
  endTimeUnlimited?: boolean;
  dependsOn: string[];
  display?: { targetId: string; min: number; max: number };
  /** Editor recipe only; the condition tree remains the sole runtime predicate. */
  outcome?: import('../stages/outcomes').Outcome;
  intent?: import('../stages/mission-intent').MissionIntent;
  sketch?: import('../stages/goal-sketch').GoalSketch;
  marker?: import('../stages/goal-marker').GoalMarker;
};
export type Impulse = {
  id: string;
  time: number;
  vector: Vec;
  /** Relative push: resolved in the orbit frame at its time; `vector` is then ignored. */
  heading?: import('./heading').Heading;
  magnitude?: number;
  /** Relative to where the nose points as it fires (degrees, + counter-clockwise; 0 = straight
   * ahead along the nose, the default). Used with `magnitude`; `heading`/`vector` ignored. */
  rotate?: number;
  /** Fire at the next apsis or on coming down to `altitude`, after `time`. */
  at?: import('./heading').Apsis;
  altitude?: number;
  /** Trigger 'after': seconds after reservation `ref` finished. */
  delay?: number;
  ref?: string;
  /** Trigger 'angle' / 'phase': the angle in degrees; 'phase' measures toward `phaseTarget`. */
  atAngle?: number;
  phaseTarget?: string;
  /** The body its height, apsis and angle are measured around (unset: fixed when armed). */
  body?: string;
};
/** Engine burn measured in delivered speed change: turn, ignite when aligned, stop at Δv. */
export type DvBurn = {
  dv: number;
  heading: import('./heading').Heading;
  throttle?: number;
  /** Fire at the next apoapsis/periapsis, or on coming down to `altitude`, after the command's time. */
  at?: import('./heading').Apsis;
  altitude?: number;
  /** Trigger 'after': seconds after reservation `ref` finished. */
  delay?: number;
  ref?: string;
  /** Trigger 'angle' / 'phase': the angle in degrees; 'phase' measures toward `phaseTarget`. */
  atAngle?: number;
  phaseTarget?: string;
  /** The body its height, apsis and angle are measured around (unset: fixed when armed). */
  body?: string;
};
export type RoutePlan = {
  launch: Vec;
  /** Powered launch: stop the first burn after this speed change (u/s). Unset: burn until told. */
  launchDv?: number;
  /** Cold-gas launch window: wait on the pad until this angle is reached, then launch.
   * The wait costs mission time, not the maneuver budget. */
  launchHold?: { at: 'phase' | 'angle'; atAngle: number; phaseTarget?: string };
  impulses: Impulse[];
  engineCommands?: {
    id: string;
    time: number;
    actorId: string;
    throttle?: number;
    direction?: Vec;
    separate?: boolean;
    releasePayload?: string;
    burn?: DvBurn;
    /** Turn to a direction read from the craft's orbit when the command acts. */
    heading?: import('./heading').Heading;
    /**
     * Turn by this many degrees from where the hull points when the command acts
     * (+ counter-clockwise, − clockwise): 0° is always the current facing.
     */
    rotate?: number;
    /** When it acts: a clock time, `delay` s after `ref` finished, or an orbital event
     * (apsis, angle, phase, approach, height) — the same triggers as pushes. */
    at?: import('./heading').Apsis;
    ref?: string;
    delay?: number;
    atAngle?: number;
    phaseTarget?: string;
    altitude?: number;
    /** The body its trigger is measured around (unset: fixed when armed). */
    body?: string;
  }[];
  deployments?: { id: string; time: number; kind: DeviceKind }[];
  /** The player's own measurements: recorded each flight, never change it. */
  probes?: Probe[];
};
/**
 * A measurement the player sets up: the least or greatest of one quantity relative to a
 * body or object, from the start or from when one reservation acted.
 */
export type Probe = {
  id: string;
  metric: 'altitude' | 'speed' | 'radialSpeed';
  targetId: string;
  summary: 'min' | 'max';
  /** Only after this reservation acted (unset: the whole flight). */
  after?: string;
};
/**
 * One step of a training lesson. `check` says what completes it: a control the player
 * used on screen (`action`), something now in the plan (`plan`), something the flight did
 * (`flight`), or the lesson's goal (`won`). `target` is where the guide points: CSS
 * selectors separated by `||`, the first one visible wins.
 */
export type TutorialStep = {
  id: string;
  label: string;
  detail?: string;
  target?: string;
  check?: { action: string } | { plan: string } | { flight: string } | { won: true };
  /** The part of the lesson this step belongs to ("1부 · 계획 다루기"), shown above it. */
  part?: string;
  /** A plan check met on the way to a later step (a new cut starts as a burn length and
   *  then becomes an orbit-height cut): the finished plan need not still meet it. */
  passing?: boolean;
};
export type Stage = {
  version: 2;
  /** Presentation metadata; never changes physical goals or completion UUIDs. */
  chapter?: { id: string; title: string; order: number };
  track?: 'campaign' | 'tutorial';
  tutorial?: {
    lesson: number;
    objective: string;
    steps: TutorialStep[];
    /** The controls the lesson teaches, as one short line for the course list. */
    summary?: string;
    /** The plan the lesson starts from (a mistake to remove, a burn already set up). */
    startPlan?: RoutePlan;
  };
  learning?: import('./evidence').LearningDesign;
  randomization?: import('./variation').VariationBank;
  published?: boolean;
  launchBodyId?: string;
  launchAngle?: number;
  rocket?: RocketConfig;
  id: string;
  title: string;
  description: string;
  order: number;
  theme: string;
  bodies: Body[];
  objects: WorldObject[];
  goals: Goal[];
  goalMode: 'all' | 'any';
  spawn: {
    position: Vec;
    velocity: Vec;
    /** Incomplete editor drafts only. Absent means placed. */ placed?: boolean;
  };
  rules: {
    /** SI G. GM remains the stored acceleration parameter for legacy documents. */
    gravitationalConstant?: number;
    landingMode?: 'standard' | 'precision';
    surfaceClearance?: number;
    /** Craft size multiplier (hull, drawing and collision together); default 1. */
    craftScale?: number;
    launchLimit: number;
    maneuverBudget: number;
    maxTime: number;
    maxTimeUnlimited?: boolean;
    /** Planning rail duration; remaining mission time is observation/coasting. */
    timelineDuration?: number;
    timelineUnlimited?: boolean;
    commandLimits?: Partial<
      Record<'burn' | 'ignite' | 'stop' | 'turn' | 'separate' | 'push' | 'deploy', number>
    >;
    worldRadius: number;
    sensorSlots: number;
    /** Read-only legacy field, removed on import. Flights have no attempt limit. */
    attempts?: number;
  };
  camera: { x: number; y: number; zoom: number };
  referencePlans: RoutePlan[];
  audit: { samples: number; maxPassRate: number; seed: number; timeLimit?: number };
};
export type GoalProgress = {
  complete: boolean;
  ratio: number;
  completedAt?: number;
  closest?: Record<
    string,
    {
      metric: string;
      targetId: string;
      operator: string;
      target: number;
      value: number;
      time: number;
      distance: number;
      /** For an "all" goal: every part as it stood at that one moment. */
      parts?: import('./conditions').JointPart[];
    }
  >;
  /** Sampled values of each compared quantity, kept only when the run asks for it (flight log graph). */
  series?: Record<string, MeasuredSeries>;
  conditionMemory?: ConditionMemory;
  checkpoints?: Record<string, { value: number; time: number }>;
  windows?: Record<string, WindowMemory>;
};
export type Observation = {
  id: string;
  deviceId: string;
  kind: DeviceKind;
  position: Vec;
  time: number;
  value: number;
  vector: Vec;
  text: string;
};
export type MeasuredSeries = {
  metric: string;
  targetId: string;
  operator: string;
  target: number;
  t: number[];
  v: number[];
};
/** A cold-gas push waiting for its trigger (see Impulse.at). */
export type ArmedPush = {
  id: string;
  trigger: import('./heading').TriggerSpec;
  last?: import('./heading').TriggerReading;
  push: Impulse;
  /** The held launch: given by the launcher, outside the maneuver budget. */
  free?: boolean;
};
/** An engine command (출력·끄기·회전·분리) waiting for its orbital event. */
export type ArmedCommand = {
  id: string;
  trigger: import('./heading').TriggerSpec;
  last?: import('./heading').TriggerReading;
  /** The reading before `last` (a speed cut-off extrapolates its crossing from the two). */
  prev?: import('./heading').TriggerReading;
  /** An orbit-height cut-off whose height this burn has been bringing closer. */
  closing?: boolean;
  command: NonNullable<RoutePlan['engineCommands']>[number];
};
export type Run = {
  /** Engine commands waiting for their event, and turns still swinging round. */
  armedCommands?: ArmedCommand[];
  /** Clocked reservations whose time came while the one ahead of them had not acted. */
  deferred?: string[];
  turning?: { id: string; actorId: string; direction: Vec }[];
  /** Attitude holds: a part keeps pointing along an orbit frame (진행 방향 등) until turned again. */
  holding?: { actorId: string; heading: import('./heading').Heading }[];
  /** When each reservation finished (burn delivered, push given, separation done). */
  firedAt?: Record<string, number>;
  /**
   * For each turn or push that acted: the way the hull pointed as it began and the way it
   * was sent. Lets an older direction be restated as an angle from the nose.
   */
  aimed?: Record<string, { from: Vec; to: Vec }>;
  /** What each reservation actually met when it acted (src/world/blackbox.ts). */
  blackbox?: import('./blackbox').Blackbox;
  armedPushes?: ArmedPush[];
  /** Record per-condition value series for the flight log graph. Off for audits and search. */
  recordSeries?: boolean;
  peakLoad?: number;
  evidence: import('./evidence').EvidenceState;
  time: number;
  position: Vec;
  velocity: Vec;
  used: number;
  status: 'running' | 'won' | 'failed' | 'observed' | 'impact' | 'aborted';
  reason: string;
  probe: boolean;
  applied: Set<string>;
  trail: {
    position: Vec;
    time: number;
    velocity: Vec;
    targets?: Record<string, Vec>;
    load?: number;
  }[];
  observations: Observation[];
  sampled: Set<string>;
  goals: Record<string, GoalProgress>;
  goalRoots?: string[];
  frames?: import('./replay').FlightFrame[];
  initialPlan?: RoutePlan;
  lastTrail: number;
  plan: RoutePlan;
  attitude?: Vec;
  /** A cold-gas craft has pushed: its nose stays the way it last pushed. */
  pushedAttitude?: boolean;
  rocket?: RocketState;
  detached: Detached[];
  bodies?: Record<string, import('./dynamics.ts').BodyState>;
  objects?: Record<string, import('./dynamics.ts').BodyState>;
  landed?: { bodyId: string; angle: number };
  touchdownSpeed?: number;
  touchdownNormalSpeed?: number;
  touchdownTangentialSpeed?: number;
  touchdownTilt?: number;
  impact?: import('./impact').Impact;
  buoys: { id: string; kind: DeviceKind; position: Vec; velocity: Vec; lastSample: number }[];
};
export type GoalContext = {
  stage: Stage;
  run: Run;
  before: Vec;
  beforeActors?: Record<string, Vec>;
  dt: number;
  previousTime: number;
  collisionBodyId?: string;
  actorId?: string;
  primary?: { position: Vec; velocity: Vec };
  bindings?: { actorId?: string; targetId?: string; scope: string };
  references?: string[];
};
