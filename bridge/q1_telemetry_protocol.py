"""Pure snapshot helpers shared by the Q1 ROS bridge tests."""

from __future__ import annotations

import math
import json
import time
from pathlib import Path
from typing import Any


PROTOCOL_VERSION = 1

Q1_ACTIVE_JOINT_NAMES = tuple(
    json.loads(Path(__file__).with_name("q1_joints.json").read_text(encoding="utf-8"))
)


def _finite(value: Any) -> bool:
    return isinstance(value, (int, float)) and math.isfinite(float(value))


def _normalize_bms(value: dict[str, Any] | None) -> dict[str, Any] | None:
    if not value:
        return None
    soc = value.get("soc")
    voltage_mv = value.get("voltageMv")
    temperature_c = value.get("temperatureC")
    if not _finite(soc):
        return None
    return {
        "soc": max(0, min(100, int(soc))),
        "charging": bool(value.get("charging", False)),
        "voltageMv": int(voltage_mv) if _finite(voltage_mv) else 0,
        "temperatureC": round(float(temperature_c), 1)
        if _finite(temperature_c)
        else 0.0,
    }


def _normalize_imu(value: dict[str, Any] | None) -> dict[str, float] | None:
    if not value:
        return None
    components = [value.get(name) for name in ("x", "y", "z", "w")]
    if not all(_finite(component) for component in components):
        return None
    length = math.sqrt(sum(float(component) ** 2 for component in components))
    if length < 1e-9:
        return None
    return {
        name: float(value[name]) / length
        for name in ("x", "y", "z", "w")
    }


def build_snapshot(
    *,
    sequence: int,
    joints: dict[str, dict[str, Any]],
    joint_received_at: float | None,
    bms: dict[str, Any] | None,
    bms_received_at: float | None,
    imu: dict[str, Any] | None,
    imu_received_at: float | None,
    low_level: bool,
    now: float,
    stale_seconds: float = 1.0,
    source_timestamp_ns: int = 0,
) -> dict[str, Any]:
    """Build one versioned, read-only snapshot for the browser."""

    known_joints = {
        name: {
            "position": float(value["position"]),
            "velocity": float(value.get("velocity", 0.0)),
            "effort": float(value.get("effort", 0.0)),
        }
        for name, value in joints.items()
        if name in Q1_ACTIVE_JOINT_NAMES
        and _finite(value.get("position"))
        and _finite(value.get("velocity", 0.0))
        and _finite(value.get("effort", 0.0))
    }
    missing_joints = [
        name for name in Q1_ACTIVE_JOINT_NAMES if name not in known_joints
    ]
    normalized_bms = _normalize_bms(bms)
    normalized_imu = _normalize_imu(imu)

    if joint_received_at is None or normalized_bms is None:
        quality = "waiting"
    elif missing_joints:
        quality = "incomplete"
    else:
        required_receipts = [joint_received_at, bms_received_at]
        if low_level:
            required_receipts.append(imu_received_at)
        valid_receipts = [value for value in required_receipts if value is not None]
        if len(valid_receipts) != len(required_receipts):
            quality = "waiting"
        elif any(now - value > stale_seconds for value in valid_receipts):
            quality = "stale"
        else:
            quality = "ok"

    ages = [
        now - value
        for value in (joint_received_at, bms_received_at, imu_received_at)
        if value is not None
    ]
    return {
        "type": "snapshot",
        "version": PROTOCOL_VERSION,
        "sequence": int(sequence),
        "sentAtMs": int(time.time() * 1000),
        "sourceTimestampNs": int(source_timestamp_ns),
        "quality": quality,
        "motionMode": "low_level" if low_level else "high_level",
        "joints": known_joints,
        "missingJoints": missing_joints,
        "imu": normalized_imu,
        "bms": normalized_bms,
        "stale": quality == "stale",
        "oldestAgeMs": int(max(ages) * 1000) if ages else None,
    }
