import {
  Q1_OFFICIAL_FIXED_JOINTS,
  Q1_OFFICIAL_JOINT_GROUPS,
  Q1_OFFICIAL_JOINTS,
  Q1_OFFICIAL_REST_POSE,
} from './q1_official_config.js?v=1';
import {
  Q1_OFFICIAL_MOTIONS,
  getOfficialMotion,
  sampleOfficialMotionFrame,
} from './q1_official_motions.js?v=1';
import {
  T1_OFFICIAL_FIXED_JOINTS,
  T1_OFFICIAL_JOINT_GROUPS,
  T1_OFFICIAL_JOINTS,
  T1_OFFICIAL_REST_POSE,
} from './t1_official_config.js?v=1';
import {
  T1_OFFICIAL_MOTIONS,
  getT1Motion,
  sampleT1MotionFrame,
} from './t1_official_motions.js?v=1';

export const ROBOT_PROFILES = Object.freeze({
  q1: Object.freeze({
    id: 'q1',
    label: 'Q1',
    title: 'Q1 Official Model',
    subtitle: 'URDF 验收台',
    glb: 'model/q1_official.glb',
    jointGroups: Q1_OFFICIAL_JOINT_GROUPS,
    joints: Q1_OFFICIAL_JOINTS,
    restPose: Q1_OFFICIAL_REST_POSE,
    fixedJoints: Q1_OFFICIAL_FIXED_JOINTS,
    motions: Q1_OFFICIAL_MOTIONS,
    getMotion: getOfficialMotion,
    sampleFrame: sampleOfficialMotionFrame,
    footLinks: ['left_ankle_roll_link', 'right_ankle_roll_link'],
    bodySupportLinks: ['pelvis', 'torso_link'],
    stabilityEnabled: false,
    autoGround: false,
    stabilityLabel: '双足支撑',
  }),
  t1: Object.freeze({
    id: 't1',
    label: 'T1',
    title: 'T1 Official Model',
    subtitle: '四足 / 双足验收台',
    glb: 'model/t1_official.glb',
    jointGroups: T1_OFFICIAL_JOINT_GROUPS,
    joints: T1_OFFICIAL_JOINTS,
    restPose: T1_OFFICIAL_REST_POSE,
    fixedJoints: T1_OFFICIAL_FIXED_JOINTS,
    motions: T1_OFFICIAL_MOTIONS,
    getMotion: getT1Motion,
    sampleFrame: sampleT1MotionFrame,
    footLinks: ['FL_FOOT_Link', 'FR_FOOT_Link', 'RL_FOOT_Link', 'RR_FOOT_Link'],
    bodySupportLinks: ['BASELINK'],
    stabilityEnabled: false,
    autoGround: false,
    stabilityLabel: '四足支撑',
  }),
});
