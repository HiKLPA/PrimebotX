import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {
  Q1_OFFICIAL_FIXED_JOINTS,
  Q1_OFFICIAL_JOINTS,
  Q1_OFFICIAL_JOINT_LIMITS,
  Q1_OFFICIAL_REST_POSE,
} from '../js/q1_official_config.js';
import {
  Q1_OFFICIAL_MOTIONS,
  Q1_UNSUPPORTED_MOTION_IDS,
  sampleOfficialMotionFrame,
} from '../js/q1_official_motions.js';
import {Q1_MOTIONS} from '../js/q1_motion_data.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const glbPath = path.join(root, 'frontend', 'model', 'q1_official.glb');
const manifestPath = path.join(root, 'frontend', 'model', 'q1_official.manifest.json');
const officialRoot = path.join(root, 'sim', 'assets', 'q1-urdf');

assert.equal(Q1_OFFICIAL_JOINTS.length, 22);
assert.equal(new Set(Q1_OFFICIAL_JOINTS.map((joint) => joint.name)).size, 22);
assert.deepEqual(Object.keys(Q1_OFFICIAL_REST_POSE).sort(), Q1_OFFICIAL_JOINTS.map((joint) => joint.name).sort());
assert.equal(Q1_OFFICIAL_FIXED_JOINTS.length, 3);
assert.equal(Q1_OFFICIAL_MOTIONS.length, 15);
assert.equal(Q1_UNSUPPORTED_MOTION_IDS.length, 2);
const sourceMotionSnapshot = JSON.stringify(Q1_MOTIONS);

for (const unsupported of Q1_UNSUPPORTED_MOTION_IDS) {
  assert.equal(Q1_OFFICIAL_MOTIONS.some((motion) => motion.id === unsupported), false);
}

for (const motion of Q1_OFFICIAL_MOTIONS) {
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    const frame = sampleOfficialMotionFrame(motion.id, progress);
    assert.ok(frame, `${motion.id} should produce a frame`);
    assert.deepEqual(Object.keys(frame.pose).sort(), Q1_OFFICIAL_JOINTS.map((joint) => joint.name).sort());
    for (const [name, value] of Object.entries(frame.pose)) {
      const [lower, upper] = Q1_OFFICIAL_JOINT_LIMITS[name];
      assert.ok(Number.isFinite(value), `${motion.id}/${name} must be finite`);
      assert.ok(value >= lower - 1e-6, `${motion.id}/${name}=${value} below ${lower}`);
      assert.ok(value <= upper + 1e-6, `${motion.id}/${name}=${value} above ${upper}`);
    }
  }

  for (const progress of [0, 1]) {
    const frame = sampleOfficialMotionFrame(motion.id, progress);
    for (const [name, value] of Object.entries(frame.pose)) {
      assert.ok(
        Math.abs(value - Q1_OFFICIAL_REST_POSE[name]) < 1e-6,
        `${motion.id}/${name} must start and end at the official rest pose`,
      );
    }
    assert.ok(Math.abs(frame.base.side) < 1e-9);
    assert.ok(Math.abs(frame.base.yaw) < 1e-9);
  }
}
assert.equal(
  JSON.stringify(Q1_MOTIONS),
  sourceMotionSnapshot,
  'sampling must not mutate the original motion definitions',
);

const glb = fs.readFileSync(glbPath);
assert.equal(glb.subarray(0, 4).toString(), 'glTF');
assert.equal(glb.readUInt32LE(4), 2);
assert.equal(glb.readUInt32LE(8), glb.length);
const jsonLength = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));

const jointNodes = gltf.nodes.filter((node) => node.extras?.urdfType);
const activeNodes = jointNodes.filter((node) => node.extras.urdfType === 'revolute');
const fixedNodes = jointNodes.filter((node) => node.extras.urdfType === 'fixed');
assert.equal(activeNodes.length, 22);
assert.equal(fixedNodes.length, 3);
assert.deepEqual(
  activeNodes.map((node) => node.name).sort(),
  Q1_OFFICIAL_JOINTS.map((joint) => joint.name).sort(),
);
assert.equal(jointNodes.some((node) => node.name === 'waist_pitch_joint'), false);
assert.deepEqual(
  fixedNodes.map((node) => node.name).sort(),
  Q1_OFFICIAL_FIXED_JOINTS.map((joint) => joint.name).sort(),
);

for (const joint of Q1_OFFICIAL_JOINTS) {
  const node = activeNodes.find((item) => item.name === joint.name);
  assert.deepEqual(node.extras.axis, joint.axis);
  assert.ok(Math.abs(node.extras.limit.lower - joint.min) < 1e-9);
  assert.ok(Math.abs(node.extras.limit.upper - joint.max) < 1e-9);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const glbDigest = crypto.createHash('sha256').update(glb).digest('hex');
assert.equal(manifest.glbSha256, glbDigest);
assert.equal(manifest.activeJointCount, 22);
assert.equal(manifest.fixedJointCount, 3);
assert.equal(
  crypto.createHash('sha256').update(fs.readFileSync(path.join(officialRoot, manifest.urdf))).digest('hex'),
  manifest.urdfSha256,
);
for (const [relativePath, expected] of Object.entries({
  ...manifest.meshFiles,
  ...manifest.configurationFiles,
})) {
  const digest = crypto.createHash('sha256')
    .update(fs.readFileSync(path.join(officialRoot, relativePath)))
    .digest('hex');
  assert.equal(digest, expected, `${relativePath} changed without rebuilding the manifest`);
}

const home = fs.readFileSync(path.join(root, 'frontend', 'PrimebotX.html'), 'utf8');
assert.match(home, /class="pose-reset-trigger sim-entry-trigger" href="Simulation\.html"/);

console.log(
  `q1 official model ok: ${Q1_OFFICIAL_JOINTS.length} active joints, ` +
  `${Q1_OFFICIAL_MOTIONS.length} motions, ${glb.length} bytes`,
);
