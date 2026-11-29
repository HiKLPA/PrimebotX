import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {
  T1_OFFICIAL_FIXED_JOINTS,
  T1_OFFICIAL_JOINTS,
  T1_OFFICIAL_JOINT_LIMITS,
  T1_OFFICIAL_REST_POSE,
} from '../js/t1_official_config.js';
import {
  T1_OFFICIAL_MOTIONS,
  sampleT1MotionFrame,
} from '../js/t1_official_motions.js';
import {ROBOT_PROFILES} from '../js/robot_model_profiles.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const glbPath = path.join(root, 'frontend', 'model', 't1_official.glb');
const manifestPath = path.join(root, 'frontend', 'model', 't1_official.manifest.json');
const officialRoot = path.join(root, 'sim', 'assets', 't1-urdf');

assert.equal(T1_OFFICIAL_JOINTS.length, 14);
assert.deepEqual(Object.keys(ROBOT_PROFILES), ['q1', 't1']);
assert.equal(ROBOT_PROFILES.t1.joints.length, 14);
assert.equal(T1_OFFICIAL_FIXED_JOINTS.length, 2);
assert.deepEqual(
  Object.keys(T1_OFFICIAL_REST_POSE).sort(),
  T1_OFFICIAL_JOINTS.map((joint) => joint.name).sort(),
);
assert.deepEqual(T1_OFFICIAL_JOINT_LIMITS.RL_FOOT_Joint, [-10, 10]);
assert.deepEqual(T1_OFFICIAL_JOINT_LIMITS.RR_FOOT_Joint, [-10, 10]);

assert.deepEqual(
  T1_OFFICIAL_MOTIONS.map((motion) => motion.id),
  [],
);
const motionSnapshot = JSON.stringify(T1_OFFICIAL_MOTIONS);

for (const motion of T1_OFFICIAL_MOTIONS) {
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    const frame = sampleT1MotionFrame(motion.id, progress);
    assert.ok(frame, `${motion.id} should produce a frame`);
    assert.deepEqual(
      Object.keys(frame.pose).sort(),
      T1_OFFICIAL_JOINTS.map((joint) => joint.name).sort(),
    );
    for (const [name, value] of Object.entries(frame.pose)) {
      const [lower, upper] = T1_OFFICIAL_JOINT_LIMITS[name];
      assert.ok(Number.isFinite(value));
      assert.ok(value >= lower - 1e-6, `${motion.id}/${name}=${value} below ${lower}`);
      assert.ok(value <= upper + 1e-6, `${motion.id}/${name}=${value} above ${upper}`);
    }
  }
}
assert.equal(
  JSON.stringify(T1_OFFICIAL_MOTIONS),
  motionSnapshot,
  'preview sampling must not mutate T1 motion definitions',
);

assert.equal(sampleT1MotionFrame('biped_stand', 1), null);

const glb = fs.readFileSync(glbPath);
assert.equal(glb.subarray(0, 4).toString(), 'glTF');
assert.equal(glb.readUInt32LE(8), glb.length);
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
const jointNodes = gltf.nodes.filter((node) => node.extras?.urdfType);
const massLinks = gltf.nodes.filter((node) => Number(node.extras?.mass) > 0);
const activeNodes = jointNodes.filter((node) => node.extras.urdfType === 'revolute');
const fixedNodes = jointNodes.filter((node) => node.extras.urdfType === 'fixed');
assert.equal(activeNodes.length, 14);
assert.equal(fixedNodes.length, 2);
assert.ok(massLinks.length > 0, 'T1 stability metadata must include link masses');
assert.deepEqual(
  activeNodes.map((node) => node.name).sort(),
  T1_OFFICIAL_JOINTS.map((joint) => joint.name).sort(),
);
for (const name of ['RL_FOOT_Joint', 'RR_FOOT_Joint']) {
  const node = activeNodes.find((item) => item.name === name);
  assert.equal(node.extras.limit.lower, -10);
  assert.equal(node.extras.limit.upper, 10);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const glbDigest = crypto.createHash('sha256').update(glb).digest('hex');
assert.equal(manifest.glbSha256, glbDigest);
assert.equal(manifest.activeJointCount, 14);
assert.equal(manifest.fixedJointCount, 2);
for (const [relativePath, expected] of Object.entries({
  ...manifest.meshFiles,
  ...manifest.configurationFiles,
})) {
  const digest = crypto.createHash('sha256')
    .update(fs.readFileSync(path.join(officialRoot, relativePath)))
    .digest('hex');
  assert.equal(digest, expected, `${relativePath} changed without rebuilding`);
}

console.log(
  `t1 official model ok: ${T1_OFFICIAL_JOINTS.length} active joints, ` +
  `${T1_OFFICIAL_MOTIONS.length} preview motions, ${glb.length} bytes`,
);
