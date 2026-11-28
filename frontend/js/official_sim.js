import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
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

const MODEL_URL = 'model/q1_official.glb';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.querySelector('[data-sim-canvas]');
const stage = document.querySelector('.sim-stage');
const loading = document.querySelector('[data-loading]');
const errorBox = document.querySelector('[data-error]');
const modelStatus = document.querySelector('[data-model-status]');
const groupsRoot = document.querySelector('[data-joint-groups]');
const fixedRoot = document.querySelector('[data-fixed-joints]');
const motionRoot = document.querySelector('[data-motion-list]');
const motionState = document.querySelector('[data-motion-state]');
const motionTime = document.querySelector('[data-motion-time]');
const motionProgress = document.querySelector('[data-motion-progress]');
const stopButton = document.querySelector('[data-stop-motion]');
const baseHud = document.querySelector('[data-base-hud]');
const baseSide = document.querySelector('[data-base-side]');
const baseYaw = document.querySelector('[data-base-yaw]');
const dragHud = document.querySelector('[data-joint-drag-hud]');
const dragGroup = document.querySelector('[data-drag-group]');
const dragName = document.querySelector('[data-drag-name]');
const dragAngle = document.querySelector('[data-drag-angle]');
const dragSafety = document.querySelector('[data-drag-safety]');

const controls = new Map();
const pose = {...Q1_OFFICIAL_REST_POSE};
const jointDefinitions = new Map(Q1_OFFICIAL_JOINTS.map((joint) => [joint.name, joint]));
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const worldPoint = new THREE.Vector3();
const worldPointB = new THREE.Vector3();
const worldQuaternion = new THREE.Quaternion();
const axisWorld = new THREE.Vector3();
const tempVector = new THREE.Vector3();
let renderer;
let scene;
let camera;
let robotAxis;
let basePivot;
let model;
let jointNodes = new Map();
let jointBindings = new Map();
let ready = false;
let activeMotion = null;
let actionTime = 0;
let playing = false;
let lastFrame = performance.now();
let lastSliderSync = 0;
let orbit = {yaw: 0, pitch: 0.08, distance: 3.1};
let targetOrbit = {...orbit};
let cameraFocusHeight = 0.88;
let fittedDistance = 3.1;
let pointerState = null;
let pinchDistance = 0;
let draggableMeshes = [];
let hoveredJointName = null;
let jointDrag = null;
let selectionMarker = null;
let selectionAxis = null;
let collisionBlocked = false;
const dragPointers = new Map();

function formatRadians(value) {
  return `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;
}

function setStatus(text, state = 'loading') {
  modelStatus.textContent = text;
  modelStatus.classList.toggle('is-ready', state === 'ready');
  modelStatus.classList.toggle('is-error', state === 'error');
  document.documentElement.dataset.q1Sim = state;
}

function buildControls() {
  Q1_OFFICIAL_JOINT_GROUPS.forEach((group) => {
    const joints = Q1_OFFICIAL_JOINTS.filter((joint) => joint.group === group.id);
    const section = document.createElement('section');
    section.className = 'joint-group';
    section.innerHTML = `
      <div class="joint-group__head">
        <h2>${group.label}</h2>
        <span>${joints.length} DOF</span>
      </div>
    `;
    joints.forEach((joint) => {
      const label = document.createElement('label');
      label.className = 'joint-control';
      label.dataset.jointName = joint.name;
      label.innerHTML = `
        <span class="joint-control__head">
          <span class="joint-control__name" title="${joint.name}">${joint.label}</span>
          <output>${formatRadians(Q1_OFFICIAL_REST_POSE[joint.name])}</output>
        </span>
        <input type="range" min="${joint.min}" max="${joint.max}" step="0.001"
               value="${Q1_OFFICIAL_REST_POSE[joint.name]}" aria-label="${joint.label}">
        <span class="joint-control__limits">
          <span>${joint.min.toFixed(3)}</span>
          <span>${joint.max.toFixed(3)}</span>
        </span>
      `;
      const input = label.querySelector('input');
      const output = label.querySelector('output');
      input.addEventListener('input', () => {
        freezeActiveMotion();
        const value = Number(input.value);
        const result = commitJointValue(joint.name, value);
        input.value = pose[joint.name];
        output.textContent = formatRadians(pose[joint.name]);
        setBase({side: 0, yaw: 0}, false);
        motionState.textContent = `手动姿态 · ${joint.label}`;
        motionTime.textContent = `0.00 / 0.00 s`;
        motionProgress.style.width = '0%';
        if (result.reason) {
          showJointHud(joint.name, result.reason, true);
        } else {
          dragHud.hidden = true;
        }
      });
      controls.set(joint.name, {input, output});
      section.appendChild(label);
    });
    groupsRoot.appendChild(section);
  });

  Q1_OFFICIAL_FIXED_JOINTS.forEach((joint) => {
    const row = document.createElement('div');
    row.className = 'fixed-joint';
    row.innerHTML = `<span>${joint.label} · ${joint.name}</span><span>${joint.reason}</span>`;
    fixedRoot.appendChild(row);
  });
}

function buildMotionList() {
  Q1_OFFICIAL_MOTIONS.forEach((motion) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'motion-card';
    button.dataset.motionId = motion.id;
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `
      <span>
        <strong>${motion.label}</strong>
        <small>${motion.description || motion.label}</small>
      </span>
      <span class="motion-card__meta">
        <span>${motion.duration.toFixed(1)}s</span>
        ${motion.hasBaseMotion ? '<span class="motion-card__base">BASE</span>' : ''}
      </span>
    `;
    button.addEventListener('click', () => playMotion(motion.id));
    motionRoot.appendChild(button);
  });
}

function initScene() {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x101416, 1);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.01, 30);
  scene.add(new THREE.HemisphereLight(0xe7f0f1, 0x11181b, 2.4));
  const key = new THREE.DirectionalLight(0xffffff, 3.0);
  key.position.set(2.5, 4, 3);
  const rim = new THREE.DirectionalLight(0xaad9d1, 1.15);
  rim.position.set(-2, 2.7, -2.5);
  scene.add(key, rim);

  const grid = new THREE.GridHelper(8, 32, 0x526067, 0x252c30);
  grid.position.y = -0.002;
  grid.material.opacity = 0.38;
  grid.material.transparent = true;
  scene.add(grid);

  basePivot = new THREE.Group();
  basePivot.name = 'basePivot';
  scene.add(basePivot);
  robotAxis = new THREE.Group();
  robotAxis.name = 'urdfAxis';
  robotAxis.rotation.x = -Math.PI / 2;
  basePivot.add(robotAxis);

  selectionMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 18, 12),
    new THREE.MeshBasicMaterial({
      color: 0x9dd8ca,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
    }),
  );
  selectionMarker.renderOrder = 20;
  selectionMarker.visible = false;
  selectionAxis = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0.16, 0),
    ]),
    new THREE.LineBasicMaterial({
      color: 0x9dd8ca,
      transparent: true,
      opacity: 0.82,
      depthTest: false,
    }),
  );
  selectionAxis.renderOrder = 19;
  selectionAxis.visible = false;
  scene.add(selectionMarker, selectionAxis);

  resize();
  new ResizeObserver(resize).observe(canvas.parentElement);
  bindCameraControls();
  renderer.setAnimationLoop(tick);
}

function resize() {
  if (!renderer || !camera) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function bindCameraControls() {
  const element = renderer.domElement;
  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    dragPointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (dragPointers.size === 1) {
      if (event.button === 2) {
        pointerState = {
          mode: 'camera',
          lastX: event.clientX,
          lastY: event.clientY,
        };
        stage.classList.add('is-camera-drag');
        return;
      }
      const picked = ready ? pickJointAt(event.clientX, event.clientY) : null;
      if (picked?.jointName) {
        pointerState = {
          mode: 'joint-pending',
          x: event.clientX,
          y: event.clientY,
          startX: event.clientX,
          startY: event.clientY,
          jointName: picked.jointName,
          hitPoint: picked.point,
        };
        setHoveredJoint(picked.jointName, picked.point);
      } else if (picked?.fixed) {
        pointerState = null;
        showFixedJointNotice(picked);
      } else pointerState = null;
    } else if (dragPointers.size === 2) {
      const [a, b] = [...dragPointers.values()];
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
      pointerState = null;
      jointDrag = null;
      stage.classList.remove('is-camera-drag');
      stage.classList.remove('is-joint-drag', 'is-joint-hover');
    }
  });
  element.addEventListener('pointermove', (event) => {
    if (!dragPointers.has(event.pointerId)) {
      if (!jointDrag) updateHover(event.clientX, event.clientY);
      return;
    }
    dragPointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (dragPointers.size === 2) {
      const [a, b] = [...dragPointers.values()];
      const nextDistance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance) {
        targetOrbit.distance = clamp(
          targetOrbit.distance * (pinchDistance / nextDistance),
          1.1,
          6,
        );
      }
      pinchDistance = nextDistance;
      return;
    }
    if (!pointerState) return;
    if (pointerState.mode === 'joint-pending') {
      if (Math.hypot(
        event.clientX - pointerState.startX,
        event.clientY - pointerState.startY,
      ) < 4) return;
      beginJointDrag(event);
    }
    if (pointerState.mode === 'joint') {
      updateJointDrag(event);
      return;
    }
    if (pointerState.mode === 'camera') {
      const dx = event.clientX - pointerState.lastX;
      const dy = event.clientY - pointerState.lastY;
      targetOrbit.yaw += dx * 0.006;
      targetOrbit.pitch = clamp(
        targetOrbit.pitch + dy * 0.004,
        -0.48,
        0.75,
      );
      pointerState.lastX = event.clientX;
      pointerState.lastY = event.clientY;
    }
  });
  const endPointer = (event) => {
    dragPointers.delete(event.pointerId);
    if (jointDrag) finishJointDrag();
    pointerState = null;
    pinchDistance = 0;
    stage.classList.remove('is-camera-drag');
  };
  element.addEventListener('pointerup', endPointer);
  element.addEventListener('pointercancel', endPointer);
  element.addEventListener('pointerleave', () => {
    if (!jointDrag && !dragPointers.size) clearHoveredJoint();
  });
  element.addEventListener('wheel', (event) => {
    event.preventDefault();
    targetOrbit.distance = clamp(targetOrbit.distance * Math.exp(event.deltaY * 0.001), 1.1, 6);
  }, {passive: false});
  element.addEventListener('contextmenu', (event) => event.preventDefault());
}

let lastHoverAt = 0;
let fixedNoticeTimer = 0;

function pickJointAt(clientX, clientY) {
  if (!ready || !draggableMeshes.length) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  ndc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(draggableMeshes, false)[0];
  if (!hit) return null;

  let node = hit.object;
  while (node && node !== model) {
    if (node.name === 'head_link') {
      return {
        fixed: true,
        label: '头部',
        reason: '头部为固定连接，无独立颈部关节',
      };
    }
    if (jointDefinitions.has(node.name)) {
      return {jointName: node.name, point: hit.point.clone()};
    }
    node = node.parent;
  }
  return null;
}

function setHoveredJoint(name, hitPoint = null) {
  if (!name || !jointNodes.has(name)) return;
  hoveredJointName = name;
  stage.classList.add('is-joint-hover');
  highlightJointControl(name);
  refreshSelectionMarker(name);
  showJointHud(name, '拖动旋转', false);
  if (hitPoint) {
    dragAngle.value = formatRadians(pose[name]) + ' rad';
  }
}

function clearHoveredJoint() {
  if (jointDrag) return;
  hoveredJointName = null;
  stage.classList.remove('is-joint-hover');
  highlightJointControl(null);
  if (selectionMarker) selectionMarker.visible = false;
  if (selectionAxis) selectionAxis.visible = false;
  dragHud.hidden = true;
}

function updateHover(clientX, clientY) {
  if (!ready || dragPointers.size) return;
  const now = performance.now();
  if (now - lastHoverAt < 70) return;
  lastHoverAt = now;
  const picked = pickJointAt(clientX, clientY);
  if (picked?.jointName) {
    setHoveredJoint(picked.jointName, picked.point);
  } else if (picked?.fixed) {
    showFixedJointNotice(picked);
  } else {
    clearHoveredJoint();
  }
}

function showFixedJointNotice(picked) {
  clearTimeout(fixedNoticeTimer);
  highlightJointControl(null);
  if (jointDrag) return;
  dragHud.hidden = false;
  dragHud.classList.add('is-blocked');
  dragGroup.textContent = '固定连接';
  dragName.textContent = picked.label;
  dragAngle.value = '不可旋转';
  dragSafety.textContent = picked.reason;
  if (selectionMarker) selectionMarker.visible = false;
  if (selectionAxis) selectionAxis.visible = false;
  fixedNoticeTimer = window.setTimeout(() => {
    if (!jointDrag && !hoveredJointName) dragHud.hidden = true;
  }, 1400);
}

function highlightJointControl(name) {
  controls.forEach(({input}, jointName) => {
    const label = input.closest('.joint-control');
    label?.classList.toggle('is-selected', jointName === name);
  });
}

function showJointHud(name, safety, blocked) {
  const definition = jointDefinitions.get(name);
  if (!definition) return;
  const group = Q1_OFFICIAL_JOINT_GROUPS.find((item) => item.id === definition.group);
  clearTimeout(fixedNoticeTimer);
  dragHud.hidden = false;
  dragHud.classList.toggle('is-blocked', blocked);
  dragGroup.textContent = `${group?.label || '关节'} · 安全拖动`;
  dragName.textContent = definition.label;
  dragAngle.value = `${formatRadians(pose[name])} rad`;
  dragSafety.textContent = safety;
}

function beginJointDrag(event) {
  if (pointerState?.mode !== 'joint-pending') return;
  const name = pointerState.jointName;
  const binding = jointBindings.get(name);
  const definition = jointDefinitions.get(name);
  if (!binding || !definition) return;
  freezeActiveMotion();

  binding.node.getWorldPosition(worldPoint);
  binding.node.getWorldQuaternion(worldQuaternion);
  axisWorld.copy(binding.axis).applyQuaternion(worldQuaternion).normalize();
  const tangent = screenDragDirection(axisWorld, worldPoint, pointerState.hitPoint);
  jointDrag = {
    jointName: name,
    startX: event.clientX,
    startY: event.clientY,
    startValue: pose[name],
    screenTangent: tangent,
    blockedReason: '',
  };
  pointerState.mode = 'joint';
  stage.classList.remove('is-joint-hover');
  stage.classList.add('is-joint-drag');
  setHoveredJoint(name, pointerState.hitPoint);
  const control = controls.get(name);
  control?.input.closest('.joint-control')?.scrollIntoView({
    block: 'nearest',
    behavior: reducedMotion ? 'auto' : 'smooth',
  });
  motionState.textContent = `拖动关节 · ${definition.label}`;
  motionTime.textContent = '0.00 / 0.00 s';
  motionProgress.style.width = '0%';
}

function updateJointDrag(event) {
  if (!jointDrag) return;
  const definition = jointDefinitions.get(jointDrag.jointName);
  if (!definition) return;
  const dx = event.clientX - jointDrag.startX;
  const dy = event.clientY - jointDrag.startY;
  const raw = jointDrag.startValue
    + (dx * jointDrag.screenTangent.x + dy * jointDrag.screenTangent.y) * 0.008;
  const candidate = clamp(raw, definition.min, definition.max);
  const hitLimit = Math.abs(candidate - raw) < 1e-7
    && (Math.abs(candidate - definition.max) < 1e-7
      || Math.abs(candidate - definition.min) < 1e-7);
  const result = commitJointValue(jointDrag.jointName, candidate);
  jointDrag.blockedReason = result.reason;
  if (result.reason) {
    showJointHud(
      jointDrag.jointName,
      result.reason,
      true,
    );
  } else {
    showJointHud(
      jointDrag.jointName,
      hitLimit ? '已到官方关节限位' : '安全范围内',
      hitLimit,
    );
  }
  refreshSelectionMarker(jointDrag.jointName);
  syncControls();
}

function finishJointDrag() {
  if (!jointDrag) return;
  const name = jointDrag.jointName;
  const blockedReason = jointDrag.blockedReason;
  jointDrag = null;
  stage.classList.remove('is-joint-drag');
  stage.classList.add('is-joint-hover');
  hoveredJointName = name;
  highlightJointControl(name);
  refreshSelectionMarker(name);
  showJointHud(
    name,
    blockedReason || '拖动旋转',
    Boolean(blockedReason),
  );
  syncControls(true);
}

function freezeActiveMotion() {
  playing = false;
  activeMotion = null;
  stopButton.disabled = true;
  setActiveCard(null);
  setBase({side: 0, yaw: 0}, false);
}

function commitJointValue(name, candidate) {
  const previous = pose[name];
  if (Math.abs(candidate - previous) < 1e-8) {
    collisionBlocked = false;
    return {value: previous, reason: ''};
  }
  setJointValue(name, candidate);
  const immediateReason = collisionReason();
  if (!immediateReason) {
    collisionBlocked = false;
    return {value: candidate, reason: ''};
  }

  let safe = previous;
  let blocked = candidate;
  for (let pass = 0; pass < 8; pass += 1) {
    const middle = (safe + blocked) / 2;
    setJointValue(name, middle);
    if (collisionReason()) blocked = middle;
    else safe = middle;
  }
  setJointValue(name, safe);
  collisionBlocked = true;
  return {value: safe, reason: immediateReason};
}

function setJointValue(name, value) {
  const binding = jointBindings.get(name);
  if (!binding) return;
  pose[name] = value;
  binding.node.quaternion.copy(binding.baseQuaternion).multiply(
    new THREE.Quaternion().setFromAxisAngle(binding.axis, value),
  );
  model.updateMatrixWorld(true);
}

function refreshSelectionMarker(name) {
  const node = jointNodes.get(name);
  const definition = jointDefinitions.get(name);
  if (!node || !definition || !selectionMarker || !selectionAxis) return;
  node.getWorldPosition(selectionMarker.position);
  selectionMarker.visible = true;
  selectionAxis.position.copy(selectionMarker.position);
  node.getWorldQuaternion(selectionAxis.quaternion);
  const positions = selectionAxis.geometry.attributes.position;
  positions.setXYZ(0, 0, 0, 0);
  positions.setXYZ(
    1,
    definition.axis[0] * 0.16,
    definition.axis[1] * 0.16,
    definition.axis[2] * 0.16,
  );
  positions.needsUpdate = true;
  selectionAxis.visible = true;
}

function screenDragDirection(worldAxisValue, pivot, hitPoint) {
  const axisStart = projectWorld(pivot);
  const axisEnd = projectWorld(tempVector.copy(pivot).addScaledVector(worldAxisValue, 0.08));
  const axisX = axisEnd.x - axisStart.x;
  const axisY = axisEnd.y - axisStart.y;
  const axisLength = Math.hypot(axisX, axisY);

  const tangent = new THREE.Vector3().crossVectors(
    worldAxisValue,
    hitPoint.clone().sub(pivot),
  );
  let tangentX = 0;
  let tangentY = 0;
  if (tangent.lengthSq() > 1e-10) {
    tangent.normalize();
    const tangentEnd = projectWorld(hitPoint.clone().addScaledVector(tangent, 0.08));
    const hitScreen = projectWorld(hitPoint);
    tangentX = tangentEnd.x - hitScreen.x;
    tangentY = tangentEnd.y - hitScreen.y;
  }
  const tangentLength = Math.hypot(tangentX, tangentY);
  if (tangentLength > 1.5) {
    return {x: tangentX / tangentLength, y: tangentY / tangentLength};
  }
  if (axisLength > 0.5) {
    let x = -axisY / axisLength;
    let y = axisX / axisLength;
    if (x * tangentX + y * tangentY < 0) {
      x = -x;
      y = -y;
    }
    return {x, y};
  }
  return {x: 1, y: 0};
}

function projectWorld(point) {
  const projected = point.clone().project(camera);
  const rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
    y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
  };
}

function getJointPosition(name) {
  return jointNodes.get(name)?.getWorldPosition(new THREE.Vector3()) || null;
}

function getLinkCenter(linkName) {
  const link = model?.getObjectByName(linkName);
  if (!link) return null;
  const box = new THREE.Box3();
  let found = false;
  link.children.forEach((child) => {
    if (child.isMesh) {
      box.expandByObject(child);
      found = true;
    }
  });
  return found ? box.getCenter(new THREE.Vector3()) : null;
}

function makeCapsule(start, end, radius, name) {
  return {start, end, radius, name};
}

function armCapsules(side) {
  const shoulder = getJointPosition(`${side}_shoulder_pitch_joint`);
  const elbow = getJointPosition(`${side}_elbow_joint`);
  const wrist = getJointPosition(`${side}_wrist_yaw_joint`);
  if (!shoulder || !elbow || !wrist) return [];
  const upperStart = shoulder.clone().lerp(elbow, 0.4);
  const upperEnd = shoulder.clone().lerp(elbow, 0.96);
  const forearmStart = elbow.clone().lerp(wrist, 0.05);
  const handEnd = wrist.clone().add(
    wrist.clone().sub(elbow).normalize().multiplyScalar(0.065),
  );
  return [
    makeCapsule(upperStart, upperEnd, 0.06, `${side}_upper_arm`),
    makeCapsule(forearmStart, handEnd, 0.05, `${side}_forearm`),
  ];
}

function legCapsules(side) {
  const hip = getJointPosition(`${side}_hip_pitch_joint`);
  const knee = getJointPosition(`${side}_knee_joint`);
  const ankle = getJointPosition(`${side}_ankle_pitch_joint`);
  const footCenter = getLinkCenter(`${side}_ankle_roll_link`);
  if (!hip || !knee || !ankle || !footCenter) return [];
  return [
    makeCapsule(
      hip.clone().lerp(knee, 0.35),
      hip.clone().lerp(knee, 0.95),
      0.06,
      `${side}_thigh`,
    ),
    makeCapsule(
      knee.clone().lerp(ankle, 0.06),
      knee.clone().lerp(ankle, 0.94),
      0.052,
      `${side}_shin`,
    ),
    makeCapsule(ankle, footCenter, 0.045, `${side}_foot`),
  ];
}

function collisionReason() {
  const shoulders = ['left', 'right']
    .map((side) => getJointPosition(`${side}_shoulder_pitch_joint`))
    .filter(Boolean);
  const waist = getJointPosition('waist_roll_joint');
  const headCenter = getLinkCenter('head_link');
  if (!waist || shoulders.length !== 2 || !headCenter) return '';
  const shoulderCenter = shoulders[0].clone().add(shoulders[1]).multiplyScalar(0.5);
  const torso = makeCapsule(
    waist.clone().lerp(shoulderCenter, 0.08),
    waist.clone().lerp(shoulderCenter, 0.88),
    0.1,
    'torso',
  );
  const head = makeCapsule(headCenter, headCenter, 0.082, 'head');
  const leftArm = armCapsules('left');
  const rightArm = armCapsules('right');
  const leftLeg = legCapsules('left');
  const rightLeg = legCapsules('right');
  const arms = [...leftArm, ...rightArm];
  const legs = [...leftLeg, ...rightLeg];

  for (const arm of arms) {
    const torsoGap = capsuleGap(arm, torso);
    if (torsoGap < 0.006) return `${arm.name} 与躯干发生碰撞`;
    const headGap = capsuleGap(arm, head);
    if (headGap < 0.006) return `${arm.name} 与头部发生碰撞`;
    for (const leg of legs) {
      if (capsuleGap(arm, leg) < 0.006) return `${arm.name} 与 ${leg.name} 发生碰撞`;
    }
  }
  for (const arm of leftArm) {
    for (const other of rightArm) {
      if (capsuleGap(arm, other) < 0.006) return `${arm.name} 与 ${other.name} 发生碰撞`;
    }
  }
  for (const leg of leftLeg) {
    for (const other of rightLeg) {
      if (capsuleGap(leg, other) < 0.006) return `${leg.name} 与 ${other.name} 发生碰撞`;
    }
  }

  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(robotAxis);
  if (bounds.min.y < -0.012) return '模型将进入地面以下';
  return '';
}

function capsuleGap(first, second) {
  return segmentDistance(
    first.start,
    first.end,
    second.start,
    second.end,
  ) - first.radius - second.radius;
}

function segmentDistance(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1);
  const d2 = q2.clone().sub(p2);
  const r = p1.clone().sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-10 && e <= 1e-10) return p1.distanceTo(p2);
  if (a <= 1e-10) {
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= 1e-10) {
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const denominator = a * e - b * b;
      s = denominator !== 0 ? clamp((b * f - c * e) / denominator, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const firstPoint = p1.clone().addScaledVector(d1, s);
  const secondPoint = p2.clone().addScaledVector(d2, t);
  return firstPoint.distanceTo(secondPoint);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function resetView() {
  targetOrbit = {yaw: 0, pitch: 0.08, distance: fittedDistance};
}

function updateCamera() {
  const response = reducedMotion ? 1 : 0.12;
  orbit.yaw += (targetOrbit.yaw - orbit.yaw) * response;
  orbit.pitch += (targetOrbit.pitch - orbit.pitch) * response;
  orbit.distance += (targetOrbit.distance - orbit.distance) * response;
  const horizontal = Math.cos(orbit.pitch) * orbit.distance;
  camera.position.set(
    Math.cos(orbit.yaw) * horizontal,
    cameraFocusHeight + Math.sin(orbit.pitch) * orbit.distance,
    Math.sin(orbit.yaw) * horizontal,
  );
  camera.lookAt(0, cameraFocusHeight, 0);
}

async function loadModel() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL);
  model = gltf.scene;
  robotAxis.add(model);
  draggableMeshes = [];
  model.traverse((object) => {
    if (object.isMesh) draggableMeshes.push(object);
  });
  model.updateMatrixWorld(true);

  Q1_OFFICIAL_JOINTS.forEach((joint) => {
    const node = model.getObjectByName(joint.name);
    if (!node) throw new Error(`官方模型缺少关节节点：${joint.name}`);
    const binding = {
      node,
      baseQuaternion: node.quaternion.clone(),
      axis: new THREE.Vector3(...joint.axis).normalize(),
    };
    jointNodes.set(joint.name, node);
    jointBindings.set(joint.name, binding);
  });
  Q1_OFFICIAL_FIXED_JOINTS.forEach((joint) => {
    if (!model.getObjectByName(joint.name)) {
      throw new Error(`官方模型缺少固定关节节点：${joint.name}`);
    }
  });

  applyPose(Q1_OFFICIAL_REST_POSE);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(robotAxis);
  const center = bounds.getCenter(new THREE.Vector3());
  robotAxis.position.x -= center.x;
  robotAxis.position.z -= center.z;
  robotAxis.position.y -= bounds.min.y;
  robotAxis.updateMatrixWorld(true);
  const sizedBounds = new THREE.Box3().setFromObject(robotAxis);
  const size = sizedBounds.getSize(new THREE.Vector3());
  cameraFocusHeight = (sizedBounds.min.y + sizedBounds.max.y) / 2;
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fitHeight = size.y / (2 * Math.tan(halfFov));
  const fitWidth = size.x / (2 * Math.tan(halfFov) * Math.max(camera.aspect, 0.2));
  fittedDistance = Math.max(2.2, Math.max(fitHeight, fitWidth) * 1.2);
  targetOrbit.distance = fittedDistance;
  orbit = {...targetOrbit};

  ready = true;
  loading.hidden = true;
  setStatus('官方模型已加载', 'ready');
  window.dispatchEvent(new CustomEvent('q1-sim-ready'));
}

function applyPose(nextPose) {
  jointBindings.forEach((binding, name) => {
    const value = nextPose[name] ?? Q1_OFFICIAL_REST_POSE[name];
    binding.node.quaternion.copy(binding.baseQuaternion).multiply(
      new THREE.Quaternion().setFromAxisAngle(binding.axis, value),
    );
  });
  jointNodes.forEach((_node, name) => {
    pose[name] = nextPose[name] ?? Q1_OFFICIAL_REST_POSE[name];
  });
}

function syncControls(force = false) {
  const now = performance.now();
  if (!force && now - lastSliderSync < 45) return;
  lastSliderSync = now;
  controls.forEach(({input, output}, name) => {
    const value = pose[name];
    input.value = value;
    output.textContent = formatRadians(value);
  });
}

function setBase(base, active) {
  if (basePivot) {
    basePivot.position.x = base.side;
    basePivot.rotation.y = THREE.MathUtils.degToRad(base.yaw);
  }
  baseSide.value = `${base.side.toFixed(3)} m`;
  baseYaw.value = `${base.yaw.toFixed(1)}°`;
  baseHud.classList.toggle('is-active', active);
}

function setActiveCard(id) {
  motionRoot.querySelectorAll('.motion-card').forEach((card) => {
    const active = card.dataset.motionId === id;
    card.classList.toggle('is-active', active);
    card.setAttribute('aria-pressed', String(active));
  });
}

function playMotion(id) {
  const motion = getOfficialMotion(id);
  if (!ready || !motion) return;
  if (activeMotion?.id === id && playing) {
    stopMotion();
    return;
  }
  hoveredJointName = null;
  stage.classList.remove('is-joint-drag', 'is-joint-hover');
  highlightJointControl(null);
  if (selectionMarker) selectionMarker.visible = false;
  if (selectionAxis) selectionAxis.visible = false;
  dragHud.hidden = true;
  activeMotion = motion;
  actionTime = 0;
  playing = true;
  stopButton.disabled = false;
  motionState.textContent = motion.label;
  motionTime.textContent = `0.00 / ${motion.duration.toFixed(2)} s`;
  setActiveCard(id);
  const first = sampleOfficialMotionFrame(id, 0);
  applyPose(first.pose);
  setBase(first.base, motion.hasBaseMotion);
  syncControls(true);
}

function stopMotion() {
  if (!ready) return;
  jointDrag = null;
  pointerState = null;
  hoveredJointName = null;
  stage.classList.remove('is-joint-drag', 'is-joint-hover');
  highlightJointControl(null);
  if (selectionMarker) selectionMarker.visible = false;
  if (selectionAxis) selectionAxis.visible = false;
  dragHud.hidden = true;
  playing = false;
  activeMotion = null;
  actionTime = 0;
  stopButton.disabled = true;
  motionState.textContent = '官方默认站姿';
  motionTime.textContent = `0.00 / 0.00 s`;
  motionProgress.style.width = '0%';
  setActiveCard(null);
  applyPose(Q1_OFFICIAL_REST_POSE);
  setBase({side: 0, yaw: 0}, false);
  syncControls(true);
}

function resetPose() {
  stopMotion();
  applyPose(Q1_OFFICIAL_REST_POSE);
  syncControls(true);
}

function updateAction(time) {
  if (!playing || !activeMotion) return;
  actionTime = Math.min(activeMotion.duration, actionTime + time);
  const progress = activeMotion.duration ? actionTime / activeMotion.duration : 1;
  const frame = sampleOfficialMotionFrame(activeMotion.id, progress);
  applyPose(frame.pose);
  setBase(frame.base, activeMotion.hasBaseMotion);
  syncControls();
  motionProgress.style.width = `${progress * 100}%`;
  motionTime.textContent = `${actionTime.toFixed(2)} / ${activeMotion.duration.toFixed(2)} s`;
  if (progress >= 1) stopMotion();
}

function tick(now) {
  const elapsed = Math.min(0.05, (now - lastFrame) / 1000 || 0);
  lastFrame = now;
  updateAction(elapsed);
  updateCamera();
  renderer.render(scene, camera);
}

document.querySelector('[data-reset-pose]').addEventListener('click', resetPose);
document.querySelector('[data-reset-view]').addEventListener('click', resetView);
stopButton.addEventListener('click', stopMotion);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') stopMotion();
});

buildControls();
buildMotionList();
initScene();
loadModel().catch((error) => {
  console.error(error);
  loading.hidden = true;
  errorBox.hidden = false;
  errorBox.textContent = `官方模型加载失败：${error.message}`;
  setStatus('加载失败', 'error');
  document.documentElement.dataset.q1SimError = error.message;
});

Object.defineProperty(window, '__q1OfficialSim', {
  configurable: false,
  value: Object.freeze({
    get ready() { return ready; },
    get pose() { return {...pose}; },
    get motions() { return Q1_OFFICIAL_MOTIONS.map((motion) => motion.id); },
    get orbitTarget() { return {...targetOrbit}; },
    get collisionBlocked() { return collisionBlocked; },
    pickAt(clientX, clientY) {
      const picked = pickJointAt(clientX, clientY);
      return picked ? {
        jointName: picked.jointName || null,
        fixed: picked.fixed || false,
        reason: picked.reason || '',
      } : null;
    },
    tryJoint(name, value) {
      if (!ready || !jointDefinitions.has(name)) return null;
      stopMotion();
      return commitJointValue(name, Number(value));
    },
    probePose(overrides) {
      if (!ready) return '';
      const saved = {...pose};
      Object.entries(overrides || {}).forEach(([name, value]) => {
        const definition = jointDefinitions.get(name);
        if (definition) {
          setJointValue(name, clamp(Number(value), definition.min, definition.max));
        }
      });
      const reason = collisionReason();
      Object.entries(saved).forEach(([name, value]) => setJointValue(name, value));
      return reason;
    },
    collisionReason() {
      return collisionReason();
    },
    playMotion,
    stopMotion,
    resetPose,
  }),
});
