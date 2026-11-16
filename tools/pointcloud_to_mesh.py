# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
"""Mesh a point cloud (PLY without faces, ASC, XYZ, PTS, PCD) for Banana Scan.

Revo Scan can export the MetroY's fused point cloud; Banana Scan opens meshes
only. This builds a watertight-ish mesh by screened Poisson reconstruction,
trims the low-density skirt Poisson adds where the scan saw nothing, and
writes a binary PLY. Needs Open3D (MIT): `pip install open3d`.

    python pointcloud_to_mesh.py input.ply output.ply [--depth 9]
"""

import argparse
import sys


def load_points(path):
    import numpy as np
    import open3d as o3d

    lower = path.lower()
    if lower.endswith((".asc", ".xyz", ".pts", ".txt")):
        rows = []
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                parts = line.replace(",", " ").split()
                if len(parts) < 3:
                    continue
                try:
                    rows.append([float(parts[0]), float(parts[1]), float(parts[2])])
                except ValueError:
                    continue  # header lines
        pcd = o3d.geometry.PointCloud()
        pcd.points = o3d.utility.Vector3dVector(np.asarray(rows, dtype=float))
        return pcd
    return o3d.io.read_point_cloud(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--depth", type=int, default=9)
    ap.add_argument("--trim", type=float, default=0.02, help="drop the lowest-density share of vertices")
    a = ap.parse_args()

    import numpy as np
    import open3d as o3d

    pcd = load_points(a.input)
    n = len(pcd.points)
    if n < 100:
        print(f"Only {n} points: not a scan", file=sys.stderr)
        return 2
    print(f"Read {n} points", flush=True)
    bbox = pcd.get_axis_aligned_bounding_box().get_extent()
    spacing = float(np.mean(pcd.compute_nearest_neighbor_distance()))
    print(f"Mean spacing {spacing:.4f} mm, extent {bbox}", flush=True)
    if not pcd.has_normals():
        pcd.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=spacing * 6, max_nn=40))
        pcd.orient_normals_consistent_tangent_plane(30)
    mesh, density = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(pcd, depth=a.depth)
    density = np.asarray(density)
    cut = np.quantile(density, a.trim)
    mesh.remove_vertices_by_mask(density < cut)
    # Poisson closes the surface past the scan's edges: drop what lies far from any point.
    mesh = mesh.crop(pcd.get_axis_aligned_bounding_box().scale(1.02, pcd.get_axis_aligned_bounding_box().get_center()))
    mesh.remove_degenerate_triangles()
    mesh.remove_duplicated_vertices()
    mesh.remove_non_manifold_edges()
    mesh.compute_vertex_normals()
    print(f"Mesh: {len(mesh.vertices)} vertices, {len(mesh.triangles)} triangles", flush=True)
    o3d.io.write_triangle_mesh(a.output, mesh, write_ascii=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
