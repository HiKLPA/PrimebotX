import {Q1_MOTIONS} from './q1_motion_data.js?v=4';
import {STREET_DANCE, STREET_DANCE_REST_POSE} from './street_dance_data.js?v=4';
import {BELLY_LAUGH, BELLY_LAUGH_REST_POSE} from './belly_laugh_data.js?v=4';
import {MECHANICAL_DANCE, MECHANICAL_DANCE_REST_POSE} from './mechanical_dance_data.js?v=4';
import {DISCO_DANCE, DISCO_DANCE_REST_POSE} from './disco_dance_data.js?v=4';
import {COMPANION_MOTIONS, COMPANION_REST} from './companion_motion_data.js?v=3';
import {
  Q1_OFFICIAL_JOINT_NAMES,
  Q1_OFFICIAL_REST_POSE,
  clampOfficialJoint,
} from './q1_official_config.js?v=1';

export const Q1_UNSUPPORTED_MOTION_IDS = Object.freeze([
  'bow_thanks',
  'happy_steps',
]);

const TIMELINE_MOTIONS = Object.freeze([
  STREET_DANCE,
  BELLY_LAUGH,
  MECHANICAL_DANCE,
  DISCO_DANCE,
  ...COMPANION_MOTIONS,
]);
const TIMELINE_REST = new Map([
  [STREET_DANCE.id, STREET_DANCE_REST_POSE],
  [BELLY_LAUGH.id, BELLY_LAUGH_REST_POSE],
  [MECHANICAL_DANCE.id, MECHANICAL_DANCE_REST_POSE],
  [DISCO_DANCE.id, DISCO_DANCE_REST_POSE],
  ...COMPANION_MOTIONS.map((motion) => [motion.id, COMPANION_REST]),
]);
const TIMELINE_BY_ID = Object.freeze(Object.fromEntries(
  TIMELINE_MOTIONS.map((motion) => [motion.id, motion]),
));
const UNSUPPORTED = new Set(Q1_UNSUPPORTED_MOTION_IDS);

export const Q1_OFFICIAL_MOTIONS = Object.freeze([
  ...Object.entries(Q1_MOTIONS)
    .filter(([id]) => !UNSUPPORTED.has(id))
    .map(([id, motion]) => ({
      id,
      label: motion.label,
      description: motion.description,
      aliases: motion.aliases,
      duration: motion.duration,
      kind: 'pose',
      hasBaseMotion: false,
    })),
  ...TIMELINE_MOTIONS
    .filter((motion) => !UNSUPPORTED.has(motion.id))
    .map((motion) => ({
      id: motion.id,
      label: motion.label,
      description: motion.description,
      aliases: motion.aliases,
      duration: motion.duration,
      kind: 'timeline',
      hasBaseMotion: !!motion.root,
    })),
]);

const MOTION_BY_ID = Object.freeze(Object.fromEntries(
  Q1_OFFICIAL_MOTIONS.map((motion) => [motion.id, motion]),
));

function smoothstep(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function sampleTrack(points, beat, easing = 'smooth') {
  if (!points?.length) return 0;
  if (beat <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (beat >= last[0]) return last[1];
  for (let index = 1; index < points.length; index += 1) {
    const [endBeat, endValue] = points[index];
    if (beat > endBeat) continue;
    const [startBeat, startValue] = points[index - 1];
    const raw = (beat - startBeat) / (endBeat - startBeat || 1);
    const progress = smoothstep(easing === 'snap' ? Math.min(1, raw / 0.18) : raw);
    return startValue + (endValue - startValue) * progress;
  }
  return last[1];
}

function transitionWeight(progress) {
  return Math.min(
    smoothstep(progress / 0.1),
    smoothstep((1 - progress) / 0.1),
  );
}

function officialPose(pose) {
  return Object.fromEntries(Q1_OFFICIAL_JOINT_NAMES.map((name) => [
    name,
    clampOfficialJoint(name, pose[name] ?? Q1_OFFICIAL_REST_POSE[name]),
  ]));
}

function mixPose(target, weight) {
  return Object.fromEntries(Q1_OFFICIAL_JOINT_NAMES.map((name) => {
    const rest = Q1_OFFICIAL_REST_POSE[name];
    const value = rest + ((target[name] ?? rest) - rest) * weight;
    return [name, clampOfficialJoint(name, value)];
  }));
}

function samplePoseMotion(motion, progress) {
  const time = progress * motion.duration;
  const target = {...Q1_OFFICIAL_REST_POSE};
  Object.entries(motion.pose || {}).forEach(([joint, value]) => {
    target[joint] = value;
  });
  Object.entries(motion.oscillation || {}).forEach(([joint, values]) => {
    const [amplitude = 0, omega = 0, phase = 0] = values;
    target[joint] += amplitude * Math.sin(omega * time + phase);
  });
  return {
    pose: mixPose(officialPose(target), transitionWeight(progress)),
    base: {side: 0, yaw: 0},
  };
}

function sampleTimelineMotion(motion, progress) {
  const time = progress * motion.duration;
  const beat = time * motion.bpm / 60;
  const target = {...(TIMELINE_REST.get(motion.id) || Q1_OFFICIAL_REST_POSE)};
  Object.entries(motion.tracks || {}).forEach(([joint, points]) => {
    target[joint] = sampleTrack(points, beat, motion.easing);
  });
  let base = {side: 0, yaw: 0};
  if (motion.root) {
    const easing = motion.root.easing || motion.easing || 'smooth';
    base = {
      side: sampleTrack(motion.root.side, beat, easing),
      yaw: sampleTrack(motion.root.yaw, beat, easing),
    };
  }
  const weight = transitionWeight(progress);
  return {
    pose: mixPose(officialPose(target), weight),
    base: {
      side: base.side * weight,
      yaw: base.yaw * weight,
    },
  };
}

export function sampleOfficialMotionFrame(id, progress) {
  const motion = MOTION_BY_ID[id];
  if (!motion) return null;
  const clamped = Math.max(0, Math.min(1, progress));
  if (motion.kind === 'timeline') {
    return sampleTimelineMotion(TIMELINE_BY_ID[id], clamped);
  }
  return samplePoseMotion(Q1_MOTIONS[id], clamped);
}

export function getOfficialMotion(id) {
  return MOTION_BY_ID[id] || null;
}
