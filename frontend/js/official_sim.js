import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {ROBOT_PROFILES} from './robot_model_profiles.js?v=1';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.querySelector('[data-sim-canvas]');
const stage = document.querySelector('.sim-stage');
const loading = document.querySelector('[data-loading]');
const errorBox = document.querySelector('[data-error]');
const modelStatus = document.querySelector('[data-model-status]');
const modelTitle = document.querySelector('[data-model-title]');
const modelSubtitle = document.querySelector('[data-model-subtitle]');
const modelStageName = document.querySelector('[data-model-stage-name]');
const modelVersion = document.querySelector('[data-model-version]');
const jointCount = document.querySelector('[data-joint-count]');
const modelPicker = document.querySelector('[data-model-picker]');
const groupsRoot = document.querySelector('[data-joint-groups]');
const fixedRoot = document.querySelector('[data-fixed-joints]');
const motionRoot = document.querySelector('[data-motion-list]');
const motionNote = document.querySelector('[data-motion-note]');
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
const stabilityHud = document.querySelector('[data-stability-hud]');
const stabilityState = document.querySelector('[data-stability-state]');
const contactCount = document.querySelector('[data-contact-count]');
const stabilityMargin = document.querySelector('[data-stability-margin]');
const stabilityReason = document.querySelector('[data-stability-reason]');

const controls = new Map();
const modelStates = new Map(Object.keys(ROBOT_PROFILES).map((id) => [
  id,
  {metrics: null},
]));
const loadedModels = new Map();
let activeModelId = 'q1';
let profile = ROBOT_PROFILES.q1;
let pose = {...profile.restPose};
let jointDefinitions = new Map(profile.joints.map((joint) => [joint.name, joint]));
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
const footLocalBounds = new Map();
const bodySupportBounds = new Map();
let hoveredJointName = null;
let jointDrag = null;
let selectionMarker = null;
let selectionAxis = null;
let collisionBlocked = false;
let supportLine = null;
let comMarker = null;
let comStem = null;
let lastStability = null;
let liveMode = false;
let liveSnapshot = null;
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
  controls.clear();
  groupsRoot.replaceChildren();
  fixedRoot.replaceChildren();
  profile.jointGroups.forEach((group) => {
    const joints = profile.joints.filter((joint) => joint.group === group.id);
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
          <output>${formatRadians(profile.restPose[joint.name])}</output>
        </span>
        <input type="range" min="${joint.min}" max="${joint.max}" step="0.001"
               value="${profile.restPose[joint.name]}" aria-label="${joint.label}">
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

  profile.fixedJoints.forEach((joint) => {
    const row = document.createElement('div');
    row.className = 'fixed-joint';
    row.innerHTML = `<span>${joint.label} · ${joint.name}</span><span>${joint.reason}</span>`;
    fixedRoot.appendChild(row);
  });
}

function buildMotionList() {
  motionRoot.replaceChildren();
  if (!profile.motions.length) {
    const empty = document.createElement('p');
    empty.className = 'motion-empty';
    empty.textContent = 'T1 动作验收暂未开发';
    motionRoot.appendChild(empty);
    return;
  }
  profile.motions.forEach((motion) => {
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
        <span>${motion.kind === 'static' ? '静态' : `${motion.duration.toFixed(1)}s`}</span>
        ${motion.officialId ? `<span>#${motion.officialId}</span>` : ''}
        ${motion.hasBaseMotion ? '<span class="motion-card__base">BASE</span>' : ''}
        ${motion.previewOnly ? '<span class="motion-card__base">示意</span>' : ''}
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
  supportLine = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]),
    new THREE.LineBasicMaterial({
      color: 0x9dd8ca,
      transparent: true,
      opacity: 0.65,
      depthTest: false,
    }),
  );
  supportLine.visible = false;
  supportLine.renderOrder = 18;
  comMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 16, 10),
    new THREE.MeshBasicMaterial({
      color: 0x9dd8ca,
      transparent: true,
      opacity: 0.88,
      depthTest: false,
    }),
  );
  comMarker.visible = false;
  comMarker.renderOrder = 21;
  comStem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]),
    new THREE.LineBasicMaterial({
      color: 0x9dd8ca,
      transparent: true,
      opacity: 0.52,
      depthTest: false,
    }),
  );
  comStem.visible = false;
  comStem.renderOrder = 20;
  scene.add(selectionMarker, selectionAxis, supportLine, comMarker, comStem);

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
      if (liveMode) {
        pointerState = null;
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
  if (!ready || liveMode || dragPointers.size) return;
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
  const group = profile.jointGroups.find((item) => item.id === definition.group);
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
  const previousStability = profile.stabilityEnabled ? computeStability() : null;
  if (Math.abs(candidate - previous) < 1e-8) {
    collisionBlocked = false;
    return {value: previous, reason: ''};
  }
  setJointValue(name, candidate);
  if (profile.autoGround) groundCurrentPose();
  const immediateReason = profile.stabilityEnabled
    ? manualSafetyReason(previousStability)
    : collisionReason();
  if (!immediateReason) {
    collisionBlocked = false;
    if (profile.stabilityEnabled) updateStabilityHud(lastStability);
    return {value: candidate, reason: ''};
  }

  let safe = previous;
  let blocked = candidate;
  for (let pass = 0; pass < 8; pass += 1) {
    const middle = (safe + blocked) / 2;
    setJointValue(name, middle);
    if (profile.autoGround) groundCurrentPose();
    if (profile.stabilityEnabled
      ? manualSafetyReason(previousStability)
      : collisionReason()) {
      blocked = middle;
    }
    else safe = middle;
  }
  setJointValue(name, safe);
  if (profile.autoGround) groundCurrentPose();
  collisionBlocked = true;
  if (profile.stabilityEnabled) updateStabilityHud(computeStability());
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

function q1CollisionReason() {
  model.updateMatrixWorld(true);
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

function t1LimbCapsules(prefix) {
  const hip = getJointPosition(`${prefix}_HIP_ROLL_Joint`);
  const knee = getJointPosition(`${prefix}_KNEE_Joint`);
  const footJoint = getJointPosition(`${prefix}_FOOT_Joint`);
  const footCenter = getLinkCenter(`${prefix}_FOOT_Link`);
  if (!hip || !knee || !footCenter) return [];
  const upperStart = hip.clone().lerp(knee, 0.7);
  const upperEnd = hip.clone().lerp(knee, 0.96);
  const lowerEnd = footCenter.clone();
  return [
    makeCapsule(upperStart, upperEnd, 0.048, `${prefix}_upper_limb`),
    makeCapsule(
      footJoint || knee,
      lowerEnd,
      prefix.startsWith('F') ? 0.042 : 0.052,
      `${prefix}_lower_limb`,
    ),
  ];
}

function t1CollisionReason() {
  model.updateMatrixWorld(true);
  const bodyCenter = getLinkCenter('BASELINK');
  if (!bodyCenter) return '';
  const body = makeCapsule(
    bodyCenter.clone().add(new THREE.Vector3(-0.12, 0, 0)),
    bodyCenter.clone().add(new THREE.Vector3(0.12, 0, 0)),
    0.085,
    'T1 机身',
  );
  const limbs = ['FL', 'FR', 'RL', 'RR'].map(t1LimbCapsules);
  for (let limbIndex = 0; limbIndex < limbs.length; limbIndex += 1) {
    for (const capsule of limbs[limbIndex]) {
      if (!capsule.name.endsWith('_upper_limb') && capsuleGap(capsule, body) < 0.008) {
        return `${capsule.name} 与机身发生碰撞`;
      }
      for (let otherIndex = limbIndex + 1; otherIndex < limbs.length; otherIndex += 1) {
        for (const other of limbs[otherIndex]) {
          if (capsuleGap(capsule, other) < 0.008) {
            return `${capsule.name} 与 ${other.name} 发生碰撞`;
          }
        }
      }
    }
  }
  const bounds = new THREE.Box3().setFromObject(robotAxis);
  if (bounds.min.y < -0.012) return '模型将进入地面以下';
  return '';
}

function collisionReason() {
  return profile.id === 't1' ? t1CollisionReason() : q1CollisionReason();
}

function computeStability() {
  model.updateMatrixWorld(true);
  const contactTolerance = 0.016;
  const requiredStableMargin = 0.01;
  const contactPoints = [];
  const contacts = [];
  const bodyContacts = [];
  const feet = [];
  const corner = new THREE.Vector3();
  profile.footLinks.forEach((linkName) => {
    const link = model.getObjectByName(linkName);
    const bounds = footLocalBounds.get(linkName);
    if (!link || !bounds) return;
    const points = [];
    for (let index = 0; index < 8; index += 1) {
      corner.set(
        index & 1 ? bounds.max.x : bounds.min.x,
        index & 2 ? bounds.max.y : bounds.min.y,
        index & 4 ? bounds.max.z : bounds.min.z,
      ).applyMatrix4(link.matrixWorld);
      points.push(corner.clone());
    }
    const lowest = Math.min(...points.map((point) => point.y));
    feet.push({linkName, minY: lowest, contact: lowest <= contactTolerance});
    if (lowest <= contactTolerance) {
      contacts.push({linkName, lowest});
      points
        .filter((point) => point.y <= lowest + 0.008)
        .forEach((point) => contactPoints.push({x: point.x, z: point.z}));
    }
  });
  profile.bodySupportLinks.forEach((linkName) => {
    const link = model.getObjectByName(linkName);
    const bounds = bodySupportBounds.get(linkName);
    if (!link || !bounds) return;
    const points = [];
    for (let index = 0; index < 8; index += 1) {
      corner.set(
        index & 1 ? bounds.max.x : bounds.min.x,
        index & 2 ? bounds.max.y : bounds.min.y,
        index & 4 ? bounds.max.z : bounds.min.z,
      ).applyMatrix4(link.matrixWorld);
      points.push(corner.clone());
    }
    const lowest = Math.min(...points.map((point) => point.y));
    if (lowest <= contactTolerance) {
      bodyContacts.push({linkName, lowest});
      points
        .filter((point) => point.y <= lowest + 0.008)
        .forEach((point) => contactPoints.push({x: point.x, z: point.z}));
    }
  });

  let totalMass = 0;
  const centerOfMass = new THREE.Vector3();
  model.traverse((node) => {
    const mass = Number(node.userData?.mass || 0);
    if (!node.userData?.urdfLink || mass <= 0) return;
    const origin = node.userData.inertialOrigin || [0, 0, 0];
    worldPoint.set(origin[0], origin[1], origin[2]).applyMatrix4(node.matrixWorld);
    centerOfMass.addScaledVector(worldPoint, mass);
    totalMass += mass;
  });
  if (totalMass > 0) centerOfMass.multiplyScalar(1 / totalMass);

  const hull = convexHull(contactPoints);
  const point = {x: centerOfMass.x, z: centerOfMass.z};
  let margin = 0;
  let stable = false;
  if (contactPoints.length && hull.length >= 3) {
    margin = polygonMargin(hull, point);
    stable = margin >= requiredStableMargin;
  }
  let state = 'unstable';
  let reason = '未检测到有效足端支撑';
  if (contactPoints.length && hull.length >= 3) {
    if (stable) {
      state = contacts.length ? 'stable' : 'supported';
      reason = contacts.length
        ? `${profile.stabilityLabel}，质心位于安全支撑区域内`
        : '机身支撑，足端未接触';
    } else if (margin >= 0) {
      state = 'marginal';
      reason = '质心接近支撑边界，稳定裕量不足';
    } else {
      reason = '质心投影超出足端支撑多边形';
    }
  } else if (contactPoints.length) {
    reason = '足端接触点不足以构成支撑区域';
  }
  const result = {
    state,
    reason,
    margin,
    contactCount: contacts.length,
    bodyContactCount: bodyContacts.length,
    supportPointCount: contactPoints.length,
    contactLinks: contacts.map((item) => item.linkName),
    feet,
    centerOfMass: centerOfMass.clone(),
    supportPolygon: hull,
  };
  drawStability(result);
  return result;
}

function convexHull(points) {
  const unique = [...new Map(
    points.map((point) => [`${point.x.toFixed(5)}:${point.z.toFixed(5)}`, point]),
  ).values()].sort((a, b) => a.x - b.x || a.z - b.z);
  if (unique.length <= 2) return unique;
  const cross = (origin, a, b) => (
    (a.x - origin.x) * (b.z - origin.z)
    - (a.z - origin.z) * (b.x - origin.x)
  );
  const lower = [];
  unique.forEach((point) => {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), point) <= 0) lower.pop();
    lower.push(point);
  });
  const upper = [];
  [...unique].reverse().forEach((point) => {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), point) <= 0) upper.pop();
    upper.push(point);
  });
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function pointSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq < 1e-12) return Math.hypot(point.x - start.x, point.z - start.z);
  const t = clamp(
    ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSq,
    0,
    1,
  );
  return Math.hypot(
    point.x - (start.x + dx * t),
    point.z - (start.z + dz * t),
  );
}

function polygonMargin(polygon, point) {
  let inside = true;
  let distance = Infinity;
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index];
    const end = polygon[(index + 1) % polygon.length];
    const side = (end.x - start.x) * (point.z - start.z)
      - (end.z - start.z) * (point.x - start.x);
    if (side < 0) inside = false;
    distance = Math.min(distance, pointSegmentDistance(point, start, end));
  }
  return inside ? distance : -distance;
}

function drawStability(result) {
  if (!supportLine || !comMarker || !comStem) return;
  const hue = result.state === 'stable' ? 0x9dd8ca
    : result.state === 'marginal' ? 0xefb46e : 0xef7c74;
  supportLine.material.color.setHex(hue);
  comMarker.material.color.setHex(hue);
  comStem.material.color.setHex(hue);
  if (result.supportPolygon.length >= 3) {
    const points = result.supportPolygon.map((point) => (
      new THREE.Vector3(point.x, 0.006, point.z)
    ));
    supportLine.geometry.dispose();
    supportLine.geometry = new THREE.BufferGeometry().setFromPoints(points);
    supportLine.visible = true;
  } else {
    supportLine.visible = false;
  }
  comMarker.position.copy(result.centerOfMass);
  comMarker.visible = true;
  const positions = comStem.geometry.attributes.position;
  positions.setXYZ(0, result.centerOfMass.x, result.centerOfMass.y, result.centerOfMass.z);
  positions.setXYZ(1, result.centerOfMass.x, 0.004, result.centerOfMass.z);
  positions.needsUpdate = true;
  comStem.visible = true;
}

function updateStabilityHud(result) {
  lastStability = result;
  const needsDynamicBalance = profile.id === 't1'
    && activeMotion?.id === 'biped_stand'
    && result.state === 'unstable';
  stabilityHud.classList.toggle(
    'is-stable',
    result.state === 'stable' || result.state === 'supported',
  );
  stabilityHud.classList.toggle(
    'is-marginal',
    result.state === 'marginal' || needsDynamicBalance,
  );
  stabilityHud.classList.toggle(
    'is-unstable',
    result.state === 'unstable' && !needsDynamicBalance,
  );
  stabilityState.textContent = result.state === 'stable' ? '稳定'
    : result.state === 'supported' ? '机身支撑'
      : needsDynamicBalance ? '动态平衡'
      : result.state === 'marginal' ? '临界' : '失稳';
  contactCount.value = `${result.contactCount}`;
  stabilityMargin.value = Number.isFinite(result.margin)
    ? `${result.margin.toFixed(3)} m`
    : '--';
  stabilityReason.textContent = needsDynamicBalance
    ? '双足站姿需要运控系统主动平衡'
    : result.reason;
}

function manualSafetyReason(previousStability) {
  const collision = collisionReason();
  if (collision) return collision;
  const current = computeStability();
  if (current.state !== 'unstable') return '';
  // Once a predefined pose is already dynamically unstable, keep the joints
  // adjustable so the operator can recover it. Collision and ground checks
  // remain active; new instability is only blocked from stable poses.
  if (previousStability.state === 'unstable') return '';
  return '准静态稳定性检查未通过';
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

function updateModelChrome() {
  modelTitle.textContent = profile.title;
  modelSubtitle.textContent = profile.subtitle;
  modelStageName.textContent = `${profile.label} · OFFICIAL STL GEOMETRY`;
  modelVersion.textContent = profile.id === 'q1' ? 'Q1 v3' : 'T1 V2';
  jointCount.textContent = `${profile.joints.length} active joints`;
  modelPicker.value = profile.id;
  motionNote.innerHTML = profile.id === 'q1'
    ? '已移除 <code>bow_thanks</code> 与 <code>happy_steps</code>。带 BASE 的动作会单独显示机身轨迹。'
    : 'T1 动作验收暂未开发，当前仅用于模型、关节与碰撞检查。';
  document.title = `${profile.title} · PrimebotX`;
  document.documentElement.dataset.robotModel = profile.id;
}

function bindCurrentModel() {
  jointNodes = new Map();
  jointBindings = new Map();
  draggableMeshes = [];
  footLocalBounds.clear();
  bodySupportBounds.clear();
  model.traverse((object) => {
    if (object.isMesh) draggableMeshes.push(object);
  });
  model.updateMatrixWorld(true);

  profile.joints.forEach((joint) => {
    const node = model.getObjectByName(joint.name);
    if (!node) throw new Error(`官方模型缺少关节节点：${joint.name}`);
    const cachedBase = loadedModels.get(activeModelId)?.jointBaseQuaternions?.get(joint.name);
    const binding = {
      node,
      baseQuaternion: (cachedBase || node.quaternion).clone(),
      axis: new THREE.Vector3(...joint.axis).normalize(),
    };
    jointNodes.set(joint.name, node);
    jointBindings.set(joint.name, binding);
  });
  profile.fixedJoints.forEach((joint) => {
    if (!model.getObjectByName(joint.name)) {
      throw new Error(`官方模型缺少固定关节节点：${joint.name}`);
    }
  });
  captureFootBounds();
}

function captureFootBounds() {
  const inverse = new THREE.Matrix4();
  profile.footLinks.forEach((linkName) => {
    const link = model.getObjectByName(linkName);
    if (!link) return;
    inverse.copy(link.matrixWorld).invert();
    const box = new THREE.Box3();
    link.children.forEach((child) => {
      if (child.isMesh) {
        const childBox = new THREE.Box3().setFromObject(child).applyMatrix4(inverse);
        box.union(childBox);
      }
    });
    if (!box.isEmpty()) footLocalBounds.set(linkName, box.clone());
  });
  profile.bodySupportLinks.forEach((linkName) => {
    const link = model.getObjectByName(linkName);
    if (!link) return;
    inverse.copy(link.matrixWorld).invert();
    const box = new THREE.Box3();
    link.children.forEach((child) => {
      if (child.isMesh) {
        const childBox = new THREE.Box3().setFromObject(child).applyMatrix4(inverse);
        box.union(childBox);
      }
    });
    if (!box.isEmpty()) bodySupportBounds.set(linkName, box.clone());
  });
}

async function loadRobotAsset(id) {
  if (loadedModels.has(id)) return loadedModels.get(id).scene;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(ROBOT_PROFILES[id].glb);
  const jointBaseQuaternions = new Map();
  ROBOT_PROFILES[id].joints.forEach((joint) => {
    const node = gltf.scene.getObjectByName(joint.name);
    if (node) jointBaseQuaternions.set(joint.name, node.quaternion.clone());
  });
  loadedModels.set(id, {scene: gltf.scene, jointBaseQuaternions});
  return gltf.scene;
}

async function activateModel(id, {initial = false} = {}) {
  const nextProfile = ROBOT_PROFILES[id];
  if (!nextProfile) return false;
  if (liveMode && id !== 'q1') return false;
  if (id === activeModelId && ready) return true;
  const previousId = activeModelId;
  const previousReady = ready;
  modelPicker.disabled = true;
  loading.hidden = false;
  errorBox.hidden = true;
  setStatus(`正在加载 ${nextProfile.label}`, 'loading');
  try {
    const nextModel = await loadRobotAsset(id);
    if (previousReady) {
      if (playing || activeMotion) freezeActiveMotion();
      robotAxis.remove(model);
    }
    activeModelId = id;
    profile = nextProfile;
    jointDefinitions = new Map(profile.joints.map((joint) => [joint.name, joint]));
    pose = {...profile.restPose};
    model = nextModel;
    robotAxis.add(model);
    bindCurrentModel();
    applyPose(pose);
    let metrics = modelStates.get(id).metrics;
    if (!metrics) {
      metrics = measureModel();
      modelStates.get(id).metrics = metrics;
    }
    applyModelMetrics(metrics);
    setBase({side: 0, yaw: 0}, false);
    buildControls();
    buildMotionList();
    updateModelChrome();
    stopButton.disabled = true;
    motionState.textContent = '已恢复默认站姿';
    motionTime.textContent = '0.00 / 0.00 s';
    motionProgress.style.width = '0%';
    syncControls(true);
    stabilityHud.hidden = !profile.stabilityEnabled;
    if (profile.stabilityEnabled) {
      updateStabilityHud(computeStability());
    } else {
      lastStability = null;
      supportLine.visible = false;
      comMarker.visible = false;
      comStem.visible = false;
    }
    fittedDistance = metrics.fittedDistance;
    targetOrbit = {yaw: 0, pitch: 0.08, distance: fittedDistance};
    orbit = {...targetOrbit};
    ready = true;
    modelPicker.disabled = false;
    loading.hidden = true;
    setStatus('官方模型已加载', 'ready');
    window.dispatchEvent(new CustomEvent('q1-sim-model-changed', {detail: {model: id}}));
    return true;
  } catch (error) {
    console.error(error);
    loading.hidden = true;
    errorBox.hidden = false;
    errorBox.textContent = `${nextProfile.label} 官方模型加载失败：${error.message}`;
    setStatus('加载失败', 'error');
    modelPicker.value = previousId;
    modelPicker.disabled = false;
    document.documentElement.dataset.q1SimError = error.message;
    return false;
  }
}

function measureModel() {
  const measuredPose = {...pose};
  robotAxis.position.set(0, 0, 0);
  applyPose(profile.restPose);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(robotAxis);
  const center = bounds.getCenter(new THREE.Vector3());
  const position = new THREE.Vector3(
    -center.x,
    -bounds.min.y,
    -center.z,
  );
  robotAxis.position.copy(position);
  robotAxis.updateMatrixWorld(true);
  const sizedBounds = new THREE.Box3().setFromObject(robotAxis);
  const size = sizedBounds.getSize(new THREE.Vector3());
  const focusHeight = (sizedBounds.min.y + sizedBounds.max.y) / 2;
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fitHeight = size.y / (2 * Math.tan(halfFov));
  const fitWidth = size.x / (2 * Math.tan(halfFov) * Math.max(camera.aspect, 0.2));
  applyPose(measuredPose);
  return {
    position,
    focusHeight,
    fittedDistance: Math.max(2.2, Math.max(fitHeight, fitWidth) * 1.2),
  };
}

function applyModelMetrics(metrics) {
  robotAxis.position.copy(metrics.position);
  cameraFocusHeight = metrics.focusHeight;
  fittedDistance = metrics.fittedDistance;
  robotAxis.updateMatrixWorld(true);
}

function applyPose(nextPose) {
  jointBindings.forEach((binding, name) => {
    const value = nextPose[name] ?? profile.restPose[name];
    binding.node.quaternion.copy(binding.baseQuaternion).multiply(
      new THREE.Quaternion().setFromAxisAngle(binding.axis, value),
    );
  });
  jointNodes.forEach((_node, name) => {
    pose[name] = nextPose[name] ?? profile.restPose[name];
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
    basePivot.position.y = 0;
    basePivot.rotation.set(
      base.pitch || 0,
      THREE.MathUtils.degToRad(base.yaw || 0),
      base.roll || 0,
      'XYZ',
    );
    if (profile.autoGround) groundCurrentPose();
  }
  baseSide.value = `${base.side.toFixed(3)} m`;
  baseYaw.value = `${base.yaw.toFixed(1)}°`;
  baseHud.classList.toggle('is-active', active);
}

function groundCurrentPose() {
  if (!model || !basePivot) return 0;
  basePivot.position.y = 0;
  basePivot.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(robotAxis);
  if (!Number.isFinite(bounds.min.y)) return 0;
  basePivot.position.y -= bounds.min.y;
  basePivot.updateMatrixWorld(true);
  return -bounds.min.y;
}

function setActiveCard(id) {
  motionRoot.querySelectorAll('.motion-card').forEach((card) => {
    const active = card.dataset.motionId === id;
    card.classList.toggle('is-active', active);
    card.setAttribute('aria-pressed', String(active));
  });
}

function playMotion(id) {
  if (liveMode) return;
  const motion = profile.getMotion(id);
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
  playing = motion.kind !== 'static';
  stopButton.disabled = false;
  motionState.textContent = motion.label;
  motionTime.textContent = motion.kind === 'static'
    ? '静态姿态'
    : `0.00 / ${motion.duration.toFixed(2)} s`;
  setActiveCard(id);
  const first = profile.sampleFrame(id, 1);
  applyPose(first.pose);
  setBase(first.base, motion.hasBaseMotion);
  if (profile.stabilityEnabled) updateStabilityHud(computeStability());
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
  applyPose(profile.restPose);
  setBase({side: 0, yaw: 0}, false);
  if (profile.stabilityEnabled) updateStabilityHud(computeStability());
  syncControls(true);
}

function resetPose() {
  if (liveMode) return;
  stopMotion();
  applyPose(profile.restPose);
  if (profile.stabilityEnabled) updateStabilityHud(computeStability());
  syncControls(true);
}

function enterLiveMode() {
  if (!ready || activeModelId !== 'q1') return false;
  if (liveMode) return true;
  freezeActiveMotion();
  pointerState = null;
  jointDrag = null;
  dragPointers.clear();
  hoveredJointName = null;
  stage.classList.remove('is-joint-drag', 'is-joint-hover', 'is-camera-drag');
  highlightJointControl(null);
  if (selectionMarker) selectionMarker.visible = false;
  if (selectionAxis) selectionAxis.visible = false;
  dragHud.hidden = true;
  motionState.textContent = '等待真机遥测';
  motionTime.textContent = '-- / -- s';
  motionProgress.style.width = '0%';
  liveMode = true;
  document.documentElement.dataset.q1Live = 'true';
  modelPicker.disabled = true;
  return true;
}

function applyLiveTelemetry(snapshot) {
  if (!liveMode || activeModelId !== 'q1' || !ready) return false;
  const nextPose = {};
  for (const joint of profile.joints) {
    const value = snapshot?.joints?.[joint.name];
    if (!Number.isFinite(value)) return false;
    nextPose[joint.name] = value;
  }
  applyPose(nextPose);
  if (basePivot) {
    basePivot.position.set(0, 0, 0);
    if (snapshot.imu) {
      basePivot.quaternion
        .set(snapshot.imu.x, snapshot.imu.y, snapshot.imu.z, snapshot.imu.w)
        .normalize();
    } else {
      basePivot.quaternion.identity();
    }
    basePivot.updateMatrixWorld(true);
  }
  liveSnapshot = {
    ...snapshot,
    joints: {...snapshot.joints},
    imu: snapshot.imu ? {...snapshot.imu} : null,
    bms: {...snapshot.bms},
  };
  motionState.textContent = '真机实时姿态';
  syncControls(true);
  return true;
}

function leaveLiveMode() {
  if (!liveMode) {
    modelPicker.disabled = false;
    delete document.documentElement.dataset.q1Live;
    return;
  }
  liveMode = false;
  liveSnapshot = null;
  delete document.documentElement.dataset.q1Live;
  modelPicker.disabled = false;
  stopMotion();
}

function updateAction(time) {
  if (!playing || !activeMotion) return;
  actionTime = Math.min(activeMotion.duration, actionTime + time);
  const progress = activeMotion.duration ? actionTime / activeMotion.duration : 1;
  const frame = profile.sampleFrame(activeMotion.id, progress);
  applyPose(frame.pose);
  setBase(frame.base, activeMotion.hasBaseMotion);
  if (profile.stabilityEnabled) updateStabilityHud(computeStability());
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
  if (event.key === 'Escape' && !liveMode) stopMotion();
});

initScene();
activateModel('q1', {initial: true});

modelPicker.addEventListener('change', () => {
  const next = modelPicker.value;
  activateModel(next);
});

Object.defineProperty(window, '__q1OfficialSim', {
  configurable: false,
  value: Object.freeze({
    get ready() { return ready; },
    get model() { return activeModelId; },
    get pose() { return {...pose}; },
    get motions() { return profile.motions.map((motion) => motion.id); },
    get orbitTarget() { return {...targetOrbit}; },
    get collisionBlocked() { return collisionBlocked; },
    get stability() { return lastStability ? {...lastStability} : null; },
    get liveMode() { return liveMode; },
    get liveSnapshot() { return liveSnapshot; },
    pickAt(clientX, clientY) {
      const picked = pickJointAt(clientX, clientY);
      return picked ? {
        jointName: picked.jointName || null,
        fixed: picked.fixed || false,
        reason: picked.reason || '',
      } : null;
    },
    tryJoint(name, value) {
      if (liveMode || !ready || !jointDefinitions.has(name)) return null;
      stopMotion();
      return commitJointValue(name, Number(value));
    },
    probePose(overrides) {
      if (!ready) return '';
      const saved = {...pose};
      const savedBaseY = basePivot.position.y;
      Object.entries(overrides || {}).forEach(([name, value]) => {
        const definition = jointDefinitions.get(name);
        if (definition) {
          setJointValue(name, clamp(Number(value), definition.min, definition.max));
        }
      });
      groundCurrentPose();
      const reason = collisionReason();
      Object.entries(saved).forEach(([name, value]) => setJointValue(name, value));
      basePivot.position.y = savedBaseY;
      basePivot.updateMatrixWorld(true);
      return reason;
    },
    probeStability(overrides) {
      if (!ready) return null;
      const saved = {...pose};
      const savedBaseY = basePivot.position.y;
      Object.entries(overrides || {}).forEach(([name, value]) => {
        const definition = jointDefinitions.get(name);
        if (definition) {
          setJointValue(name, clamp(Number(value), definition.min, definition.max));
        }
      });
      groundCurrentPose();
      const result = computeStability();
      Object.entries(saved).forEach(([name, value]) => setJointValue(name, value));
      basePivot.position.y = savedBaseY;
      basePivot.updateMatrixWorld(true);
      computeStability();
      return result;
    },
    previewPose(overrides, base = {}) {
      if (liveMode || !ready) return null;
      stopMotion();
      applyPose({...profile.restPose, ...(overrides || {})});
      setBase({
        side: base.side || 0,
        yaw: base.yaw || 0,
        pitch: base.pitch || 0,
        roll: base.roll || 0,
      }, false);
      const result = computeStability();
      updateStabilityHud(result);
      syncControls(true);
      return result;
    },
    collisionReason() {
      return collisionReason();
    },
    switchModel(id) {
      return activateModel(id);
    },
    playMotion,
    stopMotion,
    resetPose,
    enterLiveMode,
    applyLiveTelemetry,
    leaveLiveMode,
  }),
});
