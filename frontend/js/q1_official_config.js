// Q1 v3 official joint contract used by the browser-side acceptance page.
// Values come from q1_v3.urdf and the Q1 joint table in SDK 1.1.8.

export const Q1_OFFICIAL_REST_POSE = Object.freeze({
  waist_roll_joint: -0.01982023485863345,
  waist_yaw_joint: -0.00021580613966982196,
  left_shoulder_pitch_joint: 0.017233758101518008,
  left_shoulder_roll_joint: 0.22511493021261703,
  left_shoulder_yaw_joint: -0.003530979547924497,
  left_elbow_joint: 1.0186741542682025,
  right_shoulder_pitch_joint: 0.017164215358473386,
  right_shoulder_roll_joint: -0.22262401216020816,
  right_shoulder_yaw_joint: 0.004204617106736518,
  right_elbow_joint: 1.0185279282650144,
  left_hip_pitch_joint: 0,
  left_hip_roll_joint: 0,
  left_hip_yaw_joint: 0,
  left_knee_joint: 0,
  left_ankle_pitch_joint: 0,
  left_ankle_roll_joint: 0,
  right_hip_pitch_joint: 0,
  right_hip_roll_joint: 0,
  right_hip_yaw_joint: 0,
  right_knee_joint: 0,
  right_ankle_pitch_joint: 0,
  right_ankle_roll_joint: 0,
});

export const Q1_OFFICIAL_JOINT_GROUPS = Object.freeze([
  {id: 'waist', label: '腰部', shortLabel: 'Waist'},
  {id: 'left_arm', label: '左臂', shortLabel: 'L Arm'},
  {id: 'right_arm', label: '右臂', shortLabel: 'R Arm'},
  {id: 'left_leg', label: '左腿', shortLabel: 'L Leg'},
  {id: 'right_leg', label: '右腿', shortLabel: 'R Leg'},
]);

export const Q1_OFFICIAL_JOINTS = Object.freeze([
  {name: 'waist_roll_joint', label: '腰部侧倾', group: 'waist', axis: [1, 0, 0], min: -0.2618, max: 0.2618},
  {name: 'waist_yaw_joint', label: '腰部转体', group: 'waist', axis: [0, 0, 1], min: -1.5708, max: 1.5708},

  {name: 'left_shoulder_pitch_joint', label: '肩部前后摆', group: 'left_arm', axis: [0, 1, 0], min: -3.1416, max: 1.5708},
  {name: 'left_shoulder_roll_joint', label: '肩部外展内收', group: 'left_arm', axis: [1, 0, 0], min: -0.087266, max: 2.7925},
  {name: 'left_shoulder_yaw_joint', label: '肩部内外旋', group: 'left_arm', axis: [0, 0, 1], min: -1.5708, max: 1.5708},
  {name: 'left_elbow_joint', label: '左肘屈伸', group: 'left_arm', axis: [0, 1, 0], min: -0.87266, max: 1.6581},

  {name: 'right_shoulder_pitch_joint', label: '肩部前后摆', group: 'right_arm', axis: [0, 1, 0], min: -3.1416, max: 1.5708},
  {name: 'right_shoulder_roll_joint', label: '肩部外展内收', group: 'right_arm', axis: [1, 0, 0], min: -2.7925, max: 0.087266},
  {name: 'right_shoulder_yaw_joint', label: '肩部内外旋', group: 'right_arm', axis: [0, 0, 1], min: -1.5708, max: 1.5708},
  {name: 'right_elbow_joint', label: '右肘屈伸', group: 'right_arm', axis: [0, 1, 0], min: -0.87266, max: 1.6581},

  {name: 'left_hip_pitch_joint', label: '髋部前后摆', group: 'left_leg', axis: [0, 1, 0], min: -3.0543, max: 1.5708},
  {name: 'left_hip_roll_joint', label: '髋部侧摆', group: 'left_leg', axis: [1, 0, 0], min: -0.69813, max: 1.5708},
  {name: 'left_hip_yaw_joint', label: '髋部旋转', group: 'left_leg', axis: [0, 0, 1], min: -1.5708, max: 1.5708},
  {name: 'left_knee_joint', label: '左膝屈伸', group: 'left_leg', axis: [0, 1, 0], min: 0, max: 2.4435},
  {name: 'left_ankle_pitch_joint', label: '踝部俯仰', group: 'left_leg', axis: [0, 1, 0], min: -0.7854, max: 0.43633},
  {name: 'left_ankle_roll_joint', label: '踝部侧倾', group: 'left_leg', axis: [1, 0, 0], min: -0.34907, max: 0.34907},

  {name: 'right_hip_pitch_joint', label: '髋部前后摆', group: 'right_leg', axis: [0, 1, 0], min: -3.0543, max: 1.5708},
  {name: 'right_hip_roll_joint', label: '髋部侧摆', group: 'right_leg', axis: [1, 0, 0], min: -1.5708, max: 0.69813},
  {name: 'right_hip_yaw_joint', label: '髋部旋转', group: 'right_leg', axis: [0, 0, 1], min: -1.5708, max: 1.5708},
  {name: 'right_knee_joint', label: '右膝屈伸', group: 'right_leg', axis: [0, 1, 0], min: 0, max: 2.4435},
  {name: 'right_ankle_pitch_joint', label: '踝部俯仰', group: 'right_leg', axis: [0, 1, 0], min: -0.7854, max: 0.43633},
  {name: 'right_ankle_roll_joint', label: '踝部侧倾', group: 'right_leg', axis: [1, 0, 0], min: -0.34907, max: 0.34907},
]);

export const Q1_OFFICIAL_JOINT_NAMES = Object.freeze(
  Q1_OFFICIAL_JOINTS.map((joint) => joint.name),
);

export const Q1_OFFICIAL_JOINT_LIMITS = Object.freeze(Object.fromEntries(
  Q1_OFFICIAL_JOINTS.map((joint) => [joint.name, [joint.min, joint.max]]),
));

export const Q1_OFFICIAL_FIXED_JOINTS = Object.freeze([
  {name: 'left_wrist_yaw_joint', label: '左腕', reason: '固定在肘部末端'},
  {name: 'right_wrist_yaw_joint', label: '右腕', reason: '固定在肘部末端'},
  {name: 'head_joint', label: '头部', reason: '固定连接，无独立颈部关节'},
]);

export function clampOfficialJoint(name, value) {
  const limits = Q1_OFFICIAL_JOINT_LIMITS[name];
  if (!limits) return value;
  return Math.min(limits[1], Math.max(limits[0], value));
}
