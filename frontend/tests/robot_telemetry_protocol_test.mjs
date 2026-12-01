import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {Q1_OFFICIAL_JOINT_NAMES} from '../js/q1_official_config.js';
import {
  normalizeTelemetrySnapshot,
  rosImuQuaternionToThree,
} from '../js/robot_telemetry_protocol.js';

function validSnapshot() {
  return {
    type: 'snapshot',
    version: 1,
    sequence: 7,
    sourceTimestampNs: 123,
    quality: 'ok',
    motionMode: 'low_level',
    joints: Object.fromEntries(
      Q1_OFFICIAL_JOINT_NAMES.map((name, index) => [
        name,
        {position: index / 100, velocity: 0, effort: 0},
      ]),
    ),
    missingJoints: [],
    imu: {x: 0, y: 0.5, z: 0, w: 0.5},
    bms: {
      soc: 96,
      charging: false,
      voltageMv: 24000,
      temperatureC: 30,
    },
    stale: false,
    oldestAgeMs: 12,
  };
}

const normalized = normalizeTelemetrySnapshot(validSnapshot());
assert.equal(normalized.valid, true);
assert.equal(Object.keys(normalized.joints).length, 22);
assert.equal(normalized.motionMode, 'low_level');
assert.equal(normalized.bms.soc, 96);
assert.deepEqual(normalized.outOfLimits, []);

const extra = validSnapshot();
extra.joints.head_joint = {position: 9};
assert.equal(normalizeTelemetrySnapshot(extra).valid, true);
assert.equal('head_joint' in normalizeTelemetrySnapshot(extra).joints, false);

const incomplete = validSnapshot();
delete incomplete.joints.left_knee_joint;
const missing = normalizeTelemetrySnapshot(incomplete);
assert.equal(missing.valid, false);
assert.equal(missing.incomplete, true);
assert.deepEqual(missing.missingJoints, ['left_knee_joint']);

const waiting = validSnapshot();
waiting.quality = 'waiting';
assert.equal(normalizeTelemetrySnapshot(waiting).waiting, true);

const stale = validSnapshot();
stale.quality = 'stale';
stale.stale = true;
assert.equal(normalizeTelemetrySnapshot(stale).stale, true);

const staleFlag = validSnapshot();
staleFlag.stale = true;
assert.equal(normalizeTelemetrySnapshot(staleFlag).stale, true);

const noImu = validSnapshot();
noImu.imu = null;
assert.equal(normalizeTelemetrySnapshot(noImu).valid, false);

const highLevel = validSnapshot();
highLevel.motionMode = 'high_level';
highLevel.imu = null;
assert.equal(normalizeTelemetrySnapshot(highLevel).valid, true);

const outOfLimit = validSnapshot();
const waist = Q1_OFFICIAL_JOINT_NAMES[0];
outOfLimit.joints[waist].position = 8;
assert.deepEqual(normalizeTelemetrySnapshot(outOfLimit).outOfLimits, [waist]);

const converted = rosImuQuaternionToThree({x: 0.2, y: 0.3, z: 0.4, w: 0.8});
for (const [name, expected] of Object.entries({
  x: 0.20739033894608505,
  y: 0.4147806778921701,
  z: -0.3110855084191276,
  w: 0.8295613557843402,
})) {
  assert.ok(Math.abs(converted[name] - expected) < 1e-12, `${name} conversion`);
}
assert.equal(rosImuQuaternionToThree({x: 0, y: 0, z: 0, w: 0}), null);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const simulation = fs.readFileSync(path.join(root, 'frontend', 'Simulation.html'), 'utf8');
const bridgeJoints = JSON.parse(
  fs.readFileSync(path.join(root, 'bridge', 'q1_joints.json'), 'utf8'),
);
assert.deepEqual(bridgeJoints, [...Q1_OFFICIAL_JOINT_NAMES]);
for (const binding of [
  'data-live-open',
  'data-live-dialog',
  'data-live-endpoint',
  'data-live-connect',
  'data-live-disconnect',
  'data-stage-source',
]) {
  assert.match(simulation, new RegExp(binding));
}
assert.match(simulation, /js\/robot_telemetry\.js\?v=1/);

console.log('robot telemetry protocol ok');
