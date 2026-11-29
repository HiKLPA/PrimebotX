#!/usr/bin/env python3
"""Build browser preview GLBs from the official Q1 or T1 URDF and STL files.

This deliberately avoids Blender or other external conversion tools. The URDF
is the source of truth for the kinematic tree, visual origins, colors, and
joint limits. The generated glTF keeps official joint names on the joint nodes.
"""

from __future__ import annotations

import argparse
import array
import hashlib
import json
import math
import struct
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path


GLB_MAGIC = b"glTF"
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
FLOAT = 5126
UNSIGNED_INT = 5125
TRIANGLES = 4

PROFILES = {
    "q1": {
        "urdf": Path("sim/assets/q1-urdf/urdf/q1_v3.urdf"),
        "output": Path("frontend/model/q1_official.glb"),
        "limit_overrides": {},
    },
    "t1": {
        "urdf": Path("sim/assets/t1-urdf/urdf/T1-V2.urdf"),
        "output": Path("frontend/model/t1_official.glb"),
        # The URDF uses an unbounded placeholder for the rear feet. The SDK's
        # measured hardware range is [-10, 10] rad.
        "limit_overrides": {
            "RL_FOOT_Joint": (-10.0, 10.0),
            "RR_FOOT_Joint": (-10.0, 10.0),
        },
    },
}


@dataclass(frozen=True)
class Transform:
    xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    quat: tuple[float, float, float, float] = (0.0, 0.0, 0.0, 1.0)
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0)

    def node_properties(self) -> dict[str, list[float]]:
        values: dict[str, list[float]] = {}
        if any(abs(value) > 1e-12 for value in self.xyz):
            values["translation"] = list(self.xyz)
        if any(abs(a - b) > 1e-12 for a, b in zip(self.quat, (0.0, 0.0, 0.0, 1.0))):
            values["rotation"] = list(self.quat)
        if any(abs(value - 1.0) > 1e-12 for value in self.scale):
            values["scale"] = list(self.scale)
        return values


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def child(element: ET.Element, name: str) -> ET.Element | None:
    return next((item for item in element if local_name(item.tag) == name), None)


def numbers(value: str | None, count: int, default: tuple[float, ...]) -> tuple[float, ...]:
    if value is None:
        return default
    parsed = tuple(float(item) for item in value.split())
    if len(parsed) != count:
        raise ValueError(f"expected {count} numbers, got {value!r}")
    return parsed


def multiply_quat(
    left: tuple[float, float, float, float],
    right: tuple[float, float, float, float],
) -> tuple[float, float, float, float]:
    lx, ly, lz, lw = left
    rx, ry, rz, rw = right
    return (
        lw * rx + lx * rw + ly * rz - lz * ry,
        lw * ry - lx * rz + ly * rw + lz * rx,
        lw * rz + lx * ry - ly * rx + lz * rw,
        lw * rw - lx * rx - ly * ry - lz * rz,
    )


def axis_quat(axis: tuple[float, float, float], angle: float) -> tuple[float, float, float, float]:
    half = angle * 0.5
    sine = math.sin(half)
    return (axis[0] * sine, axis[1] * sine, axis[2] * sine, math.cos(half))


def rpy_quat(rpy: tuple[float, float, float]) -> tuple[float, float, float, float]:
    roll, pitch, yaw = rpy
    qx = axis_quat((1.0, 0.0, 0.0), roll)
    qy = axis_quat((0.0, 1.0, 0.0), pitch)
    qz = axis_quat((0.0, 0.0, 1.0), yaw)
    return multiply_quat(multiply_quat(qz, qy), qx)


def origin_transform(origin: ET.Element | None) -> Transform:
    if origin is None:
        return Transform()
    xyz = numbers(origin.get("xyz"), 3, (0.0, 0.0, 0.0))
    rpy = numbers(origin.get("rpy"), 3, (0.0, 0.0, 0.0))
    return Transform(xyz=xyz, quat=rpy_quat(rpy))


def normalize(vector: tuple[float, float, float]) -> tuple[float, float, float]:
    length = math.sqrt(sum(value * value for value in vector))
    if length < 1e-12:
        return (0.0, 0.0, 1.0)
    return tuple(value / length for value in vector)


def parse_stl(path: Path) -> tuple[array.array, array.array, array.array]:
    data = path.read_bytes()
    if len(data) < 84:
        raise ValueError(f"invalid binary STL: {path}")
    triangle_count = struct.unpack_from("<I", data, 80)[0]
    expected = 84 + triangle_count * 50
    if len(data) != expected:
        raise ValueError(
            f"not a binary STL or malformed file: {path} "
            f"(expected {expected} bytes, got {len(data)})"
        )

    positions = array.array("f")
    normals = array.array("f")
    indices = array.array("I")
    vertex_indices: dict[tuple[float, ...], int] = {}
    offset = 84

    for _ in range(triangle_count):
        raw = struct.unpack_from("<12f", data, offset)
        vertices = (raw[3:6], raw[6:9], raw[9:12])
        facet_normal = raw[0:3]
        if sum(value * value for value in facet_normal) < 1e-20:
            edge_a = tuple(vertices[1][i] - vertices[0][i] for i in range(3))
            edge_b = tuple(vertices[2][i] - vertices[0][i] for i in range(3))
            facet_normal = (
                edge_a[1] * edge_b[2] - edge_a[2] * edge_b[1],
                edge_a[2] * edge_b[0] - edge_a[0] * edge_b[2],
                edge_a[0] * edge_b[1] - edge_a[1] * edge_b[0],
            )
        facet_normal = normalize(facet_normal)

        for vertex in vertices:
            key = (
                round(facet_normal[0], 7),
                round(facet_normal[1], 7),
                round(facet_normal[2], 7),
                round(vertex[0], 7),
                round(vertex[1], 7),
                round(vertex[2], 7),
            )
            index = vertex_indices.get(key)
            if index is None:
                index = len(vertex_indices)
                vertex_indices[key] = index
                positions.extend(vertex)
                normals.extend(facet_normal)
            indices.append(index)
        offset += 50

    if sys.byteorder != "little":
        positions.byteswap()
        normals.byteswap()
        indices.byteswap()
    return positions, normals, indices


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def build(
    urdf_path: Path,
    output_path: Path,
    limit_overrides: dict[str, tuple[float, float]] | None = None,
) -> dict[str, object]:
    urdf_path = urdf_path.resolve()
    urdf_root = urdf_path.parent.parent
    robot = ET.parse(urdf_path).getroot()
    limit_overrides = limit_overrides or {}

    links = {
        element.get("name"): element
        for element in robot
        if local_name(element.tag) == "link"
    }
    joints = [
        element for element in robot if local_name(element.tag) == "joint"
    ]
    joints_by_parent: dict[str, list[ET.Element]] = {name: [] for name in links}
    child_links: set[str] = set()
    for joint in joints:
        parent_element = child(joint, "parent")
        child_element = child(joint, "child")
        if parent_element is None or child_element is None:
            raise ValueError(f"joint {joint.get('name')} has no parent or child")
        parent_name = parent_element.get("link")
        child_name = child_element.get("link")
        if parent_name not in links or child_name not in links:
            raise ValueError(f"joint {joint.get('name')} references an unknown link")
        joints_by_parent[parent_name].append(joint)
        child_links.add(child_name)
    roots = [name for name in links if name not in child_links]
    if len(roots) != 1:
        raise ValueError(f"expected one URDF root link, found {roots}")

    gltf: dict[str, object] = {
        "asset": {
            "version": "2.0",
            "generator": "PrimebotX official URDF builder",
            "extras": {
                "source": urdf_path.relative_to(urdf_root.parent.parent).as_posix(),
            },
        },
        "scene": 0,
        "scenes": [{"name": "Q1 official", "nodes": []}],
        "nodes": [],
        "meshes": [],
        "materials": [],
        "bufferViews": [],
        "accessors": [],
        "buffers": [{"byteLength": 0}],
    }
    nodes: list[dict[str, object]] = gltf["nodes"]  # type: ignore[assignment]
    meshes: list[dict[str, object]] = gltf["meshes"]  # type: ignore[assignment]
    materials: list[dict[str, object]] = gltf["materials"]  # type: ignore[assignment]
    buffer_views: list[dict[str, object]] = gltf["bufferViews"]  # type: ignore[assignment]
    accessors: list[dict[str, object]] = gltf["accessors"]  # type: ignore[assignment]
    binary = bytearray()

    material_indices: dict[tuple[float, float, float, float], int] = {}
    mesh_indices: dict[Path, int] = {}

    def append_view(payload: bytes, target: int) -> int:
        while len(binary) % 4:
            binary.append(0)
        offset = len(binary)
        binary.extend(payload)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": offset,
                "byteLength": len(payload),
                "target": target,
            }
        )
        return len(buffer_views) - 1

    def material_index(color: tuple[float, float, float, float]) -> int:
        index = material_indices.get(color)
        if index is not None:
            return index
        index = len(materials)
        material_indices[color] = index
        rgba = [round(value, 6) for value in color]
        materials.append(
            {
                "name": f"URDF color {index}",
                "pbrMetallicRoughness": {
                    "baseColorFactor": rgba,
                    "metallicFactor": 0.0,
                    "roughnessFactor": 0.5,
                },
                "alphaMode": "BLEND" if rgba[3] < 0.999 else "OPAQUE",
                "doubleSided": True,
            }
        )
        return index

    def mesh_index_for(mesh_path: Path) -> int:
        existing = mesh_indices.get(mesh_path)
        if existing is not None:
            return existing
        positions, normals, indices = parse_stl(mesh_path)
        if not positions:
            raise ValueError(f"STL contains no triangles: {mesh_path}")

        position_bytes = positions.tobytes()
        normal_bytes = normals.tobytes()
        index_bytes = indices.tobytes()
        position_view = append_view(position_bytes, ARRAY_BUFFER)
        normal_view = append_view(normal_bytes, ARRAY_BUFFER)
        index_view = append_view(index_bytes, ELEMENT_ARRAY_BUFFER)

        vertex_count = len(positions) // 3
        index_count = len(indices)
        position_accessor = len(accessors)
        accessors.append(
            {
                "bufferView": position_view,
                "componentType": FLOAT,
                "count": vertex_count,
                "type": "VEC3",
                "min": [
                    min(positions[i] for i in range(0, len(positions), 3)),
                    min(positions[i] for i in range(1, len(positions), 3)),
                    min(positions[i] for i in range(2, len(positions), 3)),
                ],
                "max": [
                    max(positions[i] for i in range(0, len(positions), 3)),
                    max(positions[i] for i in range(1, len(positions), 3)),
                    max(positions[i] for i in range(2, len(positions), 3)),
                ],
            }
        )
        normal_accessor = len(accessors)
        accessors.append(
            {
                "bufferView": normal_view,
                "componentType": FLOAT,
                "count": vertex_count,
                "type": "VEC3",
            }
        )
        index_accessor = len(accessors)
        accessors.append(
            {
                "bufferView": index_view,
                "componentType": UNSIGNED_INT,
                "count": index_count,
                "type": "SCALAR",
                "min": [0],
                "max": [vertex_count - 1],
            }
        )
        index = len(meshes)
        mesh_indices[mesh_path] = index
        meshes.append(
            {
                "name": mesh_path.stem,
                "extras": {
                    "source": mesh_path.relative_to(urdf_root).as_posix(),
                    "sha256": sha256(mesh_path),
                },
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": position_accessor,
                            "NORMAL": normal_accessor,
                        },
                        "indices": index_accessor,
                        "material": 0,
                        "mode": TRIANGLES,
                    }
                ],
            }
        )
        return index

    link_node_indices = {name: len(nodes) + index for index, name in enumerate(links)}
    for link_name, link_element in links.items():
        inertial = child(link_element, "inertial")
        mass_element = child(inertial, "mass") if inertial is not None else None
        inertial_origin = child(inertial, "origin") if inertial is not None else None
        link_node: dict[str, object] = {
            "name": link_name,
            "extras": {
                "urdfLink": link_name,
                "mass": float(mass_element.get("value", "0"))
                if mass_element is not None
                else 0.0,
                "inertialOrigin": list(
                    numbers(
                        inertial_origin.get("xyz") if inertial_origin is not None else None,
                        3,
                        (0.0, 0.0, 0.0),
                    )
                ),
            },
        }
        nodes.append(link_node)
    joint_node_indices: dict[str, int] = {}
    link_children: dict[str, list[int]] = {name: [] for name in links}

    for link_name, link_element in links.items():
        visual_nodes: list[int] = []
        for visual_index, visual in enumerate(
            item for item in link_element if local_name(item.tag) == "visual"
        ):
            geometry = child(visual, "geometry")
            mesh_element = child(geometry, "mesh") if geometry is not None else None
            if mesh_element is None or mesh_element.get("filename") is None:
                continue
            mesh_path = (urdf_path.parent / mesh_element.get("filename", "")).resolve()
            if not mesh_path.is_file():
                raise FileNotFoundError(mesh_path)
            transform = origin_transform(child(visual, "origin"))
            scale = numbers(mesh_element.get("scale"), 3, (1.0, 1.0, 1.0))
            material_element = child(visual, "material")
            color_element = child(material_element, "color") if material_element is not None else None
            color = numbers(
                color_element.get("rgba") if color_element is not None else None,
                4,
                (0.86667, 0.86667, 0.8902, 1.0),
            )
            mesh_index = mesh_index_for(mesh_path)
            primitives: list[dict[str, object]] = meshes[mesh_index]["primitives"]  # type: ignore[assignment]
            primitives[0]["material"] = material_index(color)
            node = {
                "name": f"{link_name}_visual_{visual_index}",
                "mesh": mesh_index,
                "extras": {"urdfLink": link_name},
            }
            node.update(transform.node_properties())
            if scale != (1.0, 1.0, 1.0):
                node["scale"] = list(scale)
            visual_nodes.append(len(nodes))
            nodes.append(node)
        link_children[link_name].extend(visual_nodes)

    for joint in joints:
        joint_name = joint.get("name")
        if not joint_name:
            raise ValueError("URDF joint is missing a name")
        parent_link = child(joint, "parent").get("link")
        child_link = child(joint, "child").get("link")
        transform = origin_transform(child(joint, "origin"))
        joint_node: dict[str, object] = {
            "name": joint_name,
            "children": [link_node_indices[child_link]],
            "extras": {
                "urdfType": joint.get("type"),
                "parent": parent_link,
                "child": child_link,
            },
        }
        axis_element = child(joint, "axis")
        if axis_element is not None:
            joint_node["extras"]["axis"] = numbers(  # type: ignore[index]
                axis_element.get("xyz"), 3, (0.0, 0.0, 0.0)
            )
        limit_element = child(joint, "limit")
        override = limit_overrides.get(joint_name)
        if override is not None:
            limits: dict[str, float] = {
                "lower": override[0],
                "upper": override[1],
            }
            if limit_element is not None:
                for key in ("effort", "velocity"):
                    if limit_element.get(key) is not None:
                        limits[key] = float(limit_element.get(key, "0"))
            joint_node["extras"]["limit"] = limits  # type: ignore[index]
        elif limit_element is not None:
            limits: dict[str, float] = {}
            for key in ("lower", "upper", "effort", "velocity"):
                if limit_element.get(key) is not None:
                    limits[key] = float(limit_element.get(key, "0"))
            joint_node["extras"]["limit"] = limits  # type: ignore[index]
        joint_node.update(transform.node_properties())
        joint_node_indices[joint_name] = len(nodes)
        nodes.append(joint_node)
        link_children[parent_link].append(joint_node_indices[joint_name])

    for link_name, children in link_children.items():
        if children:
            nodes[link_node_indices[link_name]]["children"] = children

    gltf["scenes"][0]["nodes"] = [link_node_indices[roots[0]]]  # type: ignore[index]
    gltf["buffers"][0]["byteLength"] = len(binary)  # type: ignore[index]
    gltf["extras"] = {
        "urdf": "q1_v3.urdf",
        "activeJointCount": sum(1 for joint in joints if joint.get("type") == "revolute"),
        "fixedJointCount": sum(1 for joint in joints if joint.get("type") == "fixed"),
        "limitOverrides": {
            name: {"lower": values[0], "upper": values[1]}
            for name, values in limit_overrides.items()
        },
    }

    json_bytes = json.dumps(
        gltf,
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    binary.extend(b"\0" * ((4 - len(binary) % 4) % 4))

    total_length = 12 + 8 + len(json_bytes) + 8 + len(binary)
    payload = bytearray()
    payload.extend(struct.pack("<4sII", GLB_MAGIC, 2, total_length))
    payload.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    payload.extend(json_bytes)
    payload.extend(struct.pack("<II", len(binary), 0x004E4942))
    payload.extend(binary)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(payload)

    glb_digest = hashlib.sha256(payload).hexdigest()
    manifest = {
        "version": 1,
        "source": urdf_path.stem,
        "urdf": urdf_path.relative_to(urdf_root).as_posix(),
        "urdfSha256": sha256(urdf_path),
        "glb": output_path.name,
        "glbSha256": glb_digest,
        "glbBytes": len(payload),
        "activeJointCount": gltf["extras"]["activeJointCount"],
        "fixedJointCount": gltf["extras"]["fixedJointCount"],
        "meshFiles": {
            path.relative_to(urdf_root).as_posix(): sha256(path)
            for path in sorted((urdf_root / "meshes").glob("*.STL"))
        },
        "configurationFiles": {
            path.relative_to(urdf_root).as_posix(): sha256(path)
            for path in sorted(
                [
                    urdf_root / "CMakeLists.txt",
                    urdf_root / "package.xml",
                    *list((urdf_root / "config").glob("*")),
                    *list((urdf_root / "launch").glob("*")),
                    *list((urdf_root / "xml").glob("*.xml")),
                ]
            )
            if path.is_file()
        },
    }
    manifest_path = output_path.with_suffix(".manifest.json")
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--profile",
        choices=tuple(PROFILES),
        default="q1",
        help="official robot profile to build",
    )
    parser.add_argument(
        "--urdf",
        type=Path,
        default=None,
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
    )
    args = parser.parse_args()
    profile = PROFILES[args.profile]
    urdf = args.urdf or profile["urdf"]
    output = args.output or profile["output"]
    manifest = build(urdf, output, profile["limit_overrides"])
    print(
        f"built {output} "
        f"({manifest['glbBytes']} bytes, {manifest['activeJointCount']} active joints)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
