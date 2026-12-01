#!/usr/bin/env python3
"""Read-only Q1 ROS 2 to WebSocket telemetry bridge."""

from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import secrets
import threading
import time
from contextlib import suppress
from urllib.parse import parse_qs, urlparse

import rclpy
from aimdk_msgs.msg import Bms, JointStateArray
from rclpy.executors import MultiThreadedExecutor
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy
from sensor_msgs.msg import Imu
from websockets import serve

from q1_telemetry_protocol import Q1_ACTIVE_JOINT_NAMES, build_snapshot


def stamp_ns(stamp: object) -> int:
    return int(getattr(stamp, "sec", 0)) * 1_000_000_000 + int(
        getattr(stamp, "nanosec", 0)
    )


class Q1TelemetryNode(Node):
    """Subscriptions only. This node must never publish or call robot services."""

    def __init__(self, *, low_level: bool, stale_seconds: float) -> None:
        super().__init__("aloria_q1_telemetry_bridge")
        self.low_level = low_level
        self.stale_seconds = stale_seconds
        self._lock = threading.Lock()
        self._joints: dict[str, dict[str, float]] = {}
        self._joint_received_at: float | None = None
        self._joint_source_ns = 0
        self._bms: dict[str, object] | None = None
        self._bms_received_at: float | None = None
        self._imu: dict[str, float] | None = None
        self._imu_received_at: float | None = None
        self._sequence = 0

        qos = QoSProfile(
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
            reliability=ReliabilityPolicy.BEST_EFFORT,
            durability=DurabilityPolicy.VOLATILE,
        )
        self.create_subscription(
            JointStateArray,
            "/aima/hal/joint/state",
            self._on_joint_state,
            qos,
        )
        self.create_subscription(
            Bms,
            "/aima/hal/bms/state",
            self._on_bms,
            qos,
        )
        if low_level:
            self.create_subscription(
                Imu,
                "/aima/hal/imu/state",
                self._on_imu,
                qos,
            )

    def _on_joint_state(self, message: JointStateArray) -> None:
        joints = {
            joint.name: {
                "position": float(joint.position),
                "velocity": float(joint.velocity),
                "effort": float(joint.effort),
            }
            for joint in message.joints
            if joint.name in Q1_ACTIVE_JOINT_NAMES
        }
        with self._lock:
            self._joints = joints
            self._joint_received_at = time.monotonic()
            self._joint_source_ns = stamp_ns(message.header.meas_stamp)

    def _on_bms(self, message: Bms) -> None:
        bms = {
            "soc": int(message.remaining_capacity_percentage),
            "charging": bool(message.status & 1),
            "voltageMv": int(message.voltage),
            "temperatureC": float(message.temperature),
        }
        with self._lock:
            self._bms = bms
            self._bms_received_at = time.monotonic()

    def _on_imu(self, message: Imu) -> None:
        imu = {
            "x": float(message.orientation.x),
            "y": float(message.orientation.y),
            "z": float(message.orientation.z),
            "w": float(message.orientation.w),
        }
        with self._lock:
            self._imu = imu
            self._imu_received_at = time.monotonic()

    def snapshot(self) -> dict[str, object]:
        with self._lock:
            self._sequence += 1
            return build_snapshot(
                sequence=self._sequence,
                joints=dict(self._joints),
                joint_received_at=self._joint_received_at,
                bms=dict(self._bms) if self._bms else None,
                bms_received_at=self._bms_received_at,
                imu=dict(self._imu) if self._imu else None,
                imu_received_at=self._imu_received_at,
                low_level=self.low_level,
                now=time.monotonic(),
                stale_seconds=self.stale_seconds,
                source_timestamp_ns=self._joint_source_ns,
            )


class ClientHub:
    def __init__(self) -> None:
        self._clients: set[object] = set()
        self._lock = asyncio.Lock()

    async def add(self, websocket: object) -> None:
        async with self._lock:
            self._clients.add(websocket)

    async def remove(self, websocket: object) -> None:
        async with self._lock:
            self._clients.discard(websocket)

    async def broadcast(self, payload: str) -> None:
        async with self._lock:
            clients = list(self._clients)
        for websocket in clients:
            try:
                await websocket.send(payload)
            except Exception:
                await self.remove(websocket)


async def broadcast_loop(
    node: Q1TelemetryNode,
    hub: ClientHub,
    rate_hz: float,
) -> None:
    period = 1.0 / rate_hz
    while True:
        payload = json.dumps(
            node.snapshot(),
            ensure_ascii=False,
            separators=(",", ":"),
        )
        await hub.broadcast(payload)
        await asyncio.sleep(period)


def request_origin(websocket: object) -> str:
    headers = getattr(websocket, "request_headers", {})
    return str(headers.get("Origin", ""))


def create_handler(
    *,
    hub: ClientHub,
    token: str,
    allowed_origins: set[str],
    allow_missing_origin: bool,
):
    async def handler(websocket: object, path: str) -> None:
        origin = request_origin(websocket)
        if origin:
            allowed = origin in allowed_origins
        else:
            allowed = allow_missing_origin
        supplied_token = parse_qs(urlparse(path).query).get("token", [""])[0]
        if not allowed or not hmac.compare_digest(supplied_token, token):
            await websocket.close(code=1008, reason="authentication failed")
            return

        await hub.add(websocket)
        try:
            async for _message in websocket:
                # The endpoint is deliberately read-only. Ignore every client frame.
                pass
        finally:
            await hub.remove(websocket)

    return handler


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Publish read-only Q1 joint, BMS and IMU telemetry over WebSocket."
    )
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--rate", type=float, default=30.0)
    parser.add_argument("--stale-seconds", type=float, default=1.0)
    parser.add_argument("--token", default="")
    parser.add_argument(
        "--origin",
        action="append",
        default=[],
        help="Allowed browser Origin; repeat for multiple origins.",
    )
    parser.add_argument("--allow-missing-origin", action="store_true")
    parser.add_argument(
        "--low-level",
        action="store_true",
        help="Subscribe to IMU. Only use while Q1 is physically protected.",
    )
    args = parser.parse_args()
    if not 1 <= args.rate <= 60:
        parser.error("--rate must be between 1 and 60")
    if args.stale_seconds <= 0:
        parser.error("--stale-seconds must be positive")
    if not args.token:
        args.token = secrets.token_urlsafe(24)
    if not args.origin:
        args.origin = [
            "http://127.0.0.1:8080",
            "http://localhost:8080",
        ]
    return args


async def run_bridge(args: argparse.Namespace, node: Q1TelemetryNode) -> None:
    hub = ClientHub()
    handler = create_handler(
        hub=hub,
        token=args.token,
        allowed_origins=set(args.origin),
        allow_missing_origin=args.allow_missing_origin,
    )
    broadcaster = asyncio.create_task(broadcast_loop(node, hub, args.rate))
    async with serve(handler, args.bind, args.port, ping_interval=20):
        endpoint = (
            f"ws://{args.bind}:{args.port}/telemetry?token={args.token}"
            if args.bind not in {"0.0.0.0", "::"}
            else f"ws://<bridge-host>:{args.port}/telemetry?token={args.token}"
        )
        print(f"Q1 telemetry bridge listening: {endpoint}", flush=True)
        print(
            "Allowed origins: "
            + (", ".join(args.origin) if args.origin else "(none)"),
            flush=True,
        )
        try:
            await asyncio.Future()
        finally:
            broadcaster.cancel()
            with suppress(asyncio.CancelledError):
                await broadcaster


def main() -> int:
    args = parse_args()
    rclpy.init()
    node = Q1TelemetryNode(
        low_level=args.low_level,
        stale_seconds=args.stale_seconds,
    )
    executor = MultiThreadedExecutor(num_threads=2)
    executor.add_node(node)
    spin_thread = threading.Thread(target=executor.spin, daemon=True)
    spin_thread.start()
    try:
        asyncio.run(run_bridge(args, node))
    except KeyboardInterrupt:
        pass
    finally:
        executor.shutdown()
        node.destroy_node()
        rclpy.shutdown()
        spin_thread.join(timeout=2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
