// T1 quadruped joint contract. Geometry and axes come from T1-V2.urdf;
// limits follow the T1 SDK 1.1.10.0 hardware table.

export const T1_OFFICIAL_REST_POSE = Object.freeze({
  FL_HIP_ROLL_Joint: 0,
  FL_HIP_PITCH_Joint: 0,
  FL_KNEE_Joint: 0,
  FR_HIP_ROLL_Joint: 0,
  FR_HIP_PITCH_Joint: 0,
  FR_KNEE_Joint: 0,
  RL_HIP_ROLL_Joint: 0,
  RL_HIP_PITCH_Joint: 0.9,
  RL_KNEE_Joint: -0.8,
  RL_FOOT_Joint: -0.1,
  RR_HIP_ROLL_Joint: 0,
  RR_HIP_PITCH_Joint: 0.9,
  RR_KNEE_Joint: -0.8,
  RR_FOOT_Joint: -0.1,
});

export const T1_OFFICIAL_JOINT_GROUPS = Object.freeze([
  {id: 'front_left', label: '左前肢', shortLabel: 'FL'},
  {id: 'front_right', label: '右前肢', shortLabel: 'FR'},
  {id: 'rear_left', label: '左后肢', shortLabel: 'RL'},
  {id: 'rear_right', label: '右后肢', shortLabel: 'RR'},
]);

export const T1_OFFICIAL_JOINTS = Object.freeze([
  {name: 'FL_HIP_ROLL_Joint', label: '左前髋侧摆', group: 'front_left', axis: [1, 0, 0], min: -0.43633, max: 0.43633},
  {name: 'FL_HIP_PITCH_Joint', label: '左前髋俯仰', group: 'front_left', axis: [0, 1, 0], min: -1.1868, max: 4.3284},
  {name: 'FL_KNEE_Joint', label: '左前膝', group: 'front_left', axis: [0, 1, 0], min: -2.5831, max: 2.5831},

  {name: 'FR_HIP_ROLL_Joint', label: '右前髋侧摆', group: 'front_right', axis: [1, 0, 0], min: -0.43633, max: 0.43633},
  {name: 'FR_HIP_PITCH_Joint', label: '右前髋俯仰', group: 'front_right', axis: [0, 1, 0], min: -1.1868, max: 4.3284},
  {name: 'FR_KNEE_Joint', label: '右前膝', group: 'front_right', axis: [0, 1, 0], min: -2.5831, max: 2.5831},

  {name: 'RL_HIP_ROLL_Joint', label: '左后髋侧摆', group: 'rear_left', axis: [1, 0, 0], min: -1.5359, max: 1.5359},
  {name: 'RL_HIP_PITCH_Joint', label: '左后髋俯仰', group: 'rear_left', axis: [0, 1, 0], min: 0.034907, max: 3.1067},
  {name: 'RL_KNEE_Joint', label: '左后膝', group: 'rear_left', axis: [0, 1, 0], min: -2.4958, max: -0.20944},
  {name: 'RL_FOOT_Joint', label: '左后足', group: 'rear_left', axis: [0, 1, 0], min: -10, max: 10},

  {name: 'RR_HIP_ROLL_Joint', label: '右后髋侧摆', group: 'rear_right', axis: [1, 0, 0], min: -1.57202, max: 1.5359},
  {name: 'RR_HIP_PITCH_Joint', label: '右后髋俯仰', group: 'rear_right', axis: [0, 1, 0], min: 0.034907, max: 3.1067},
  {name: 'RR_KNEE_Joint', label: '右后膝', group: 'rear_right', axis: [0, 1, 0], min: -2.4958, max: -0.20944},
  {name: 'RR_FOOT_Joint', label: '右后足', group: 'rear_right', axis: [0, 1, 0], min: -10, max: 10},
]);

export const T1_OFFICIAL_JOINT_NAMES = Object.freeze(
  T1_OFFICIAL_JOINTS.map((joint) => joint.name),
);

export const T1_OFFICIAL_JOINT_LIMITS = Object.freeze(Object.fromEntries(
  T1_OFFICIAL_JOINTS.map((joint) => [joint.name, [joint.min, joint.max]]),
));

export const T1_OFFICIAL_FIXED_JOINTS = Object.freeze([
  {name: 'FL_FOOT_Joint', label: '左前足', reason: '四足关节固定在膝端'},
  {name: 'FR_FOOT_Joint', label: '右前足', reason: '四足关节固定在膝端'},
]);

export function clampT1Joint(name, value) {
  const limits = T1_OFFICIAL_JOINT_LIMITS[name];
  if (!limits) return value;
  return Math.min(limits[1], Math.max(limits[0], value));
}
