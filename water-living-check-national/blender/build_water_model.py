# -*- coding: utf-8 -*-
"""
build_water_model.py — Blender(bpy) 파라메트릭 아파트 급수구조 모델 생성 스크립트

  ⚠ 이 스크립트는 Blender가 설치되지 않은 환경에서 **작성만** 한 것이며 실행 검증하지 않았습니다.
     (Blender 4.x 기준으로 작성. API 차이가 있으면 Blender 버전에 맞게 조정 필요)

  사용 예 (Blender 4.x, PowerShell):
    blender --background --python blender/build_water_model.py -- --floors 15 --mode booster --floor 3 --out water_model.glb

  옵션:
    --floors   최고층 (기본 15) — 실제 단지 최고층은 공개 DB에 없으므로 '가상 설정' 값입니다.
    --mode     booster | elevated | direct  (기본 booster) — 급수방식 '가상 설정'
    --floor    강조할 선택 층 (기본 3)
    --pipe-d   입상관 관경(m, 기본 0.05)
    --selected-highlight  선택 층 강조 색 사용 여부(기본 사용)
    --out      출력 glTF(.glb) 경로

  좌표 규약(Three.js 임포트용): X 폭, Y 위쪽, Z 깊이. 1층 = 1 world unit(Three.js 모델과 동일 축척).
  주의: 이 모델은 실제 단지의 공개된 급수방식과 건물 특성을 반영한 가상 구조도이며,
        실제 내부 배관 배치·설비 상태와 다를 수 있습니다.
"""
import sys
import math
import argparse

try:
    import bpy
    import bmesh
except Exception as e:  # Blender 밖에서 실행 시 안내
    print("이 스크립트는 Blender의 bpy 환경에서 실행해야 합니다:", e)
    sys.exit(1)


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--floors", type=int, default=15)
    p.add_argument("--mode", choices=["booster", "elevated", "direct"], default="booster")
    p.add_argument("--floor", type=int, default=3)
    p.add_argument("--pipe-d", type=float, default=0.05)
    p.add_argument("--out", default="water_living_check_apartment.glb")
    return p.parse_args(argv)


def make_material(name, rgba, emission=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = 0.55
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = rgba[3]
        if emission > 0:
            for key in ("Emission Color", "Emission"):
                if key in bsdf.inputs:
                    bsdf.inputs[key].default_value = (rgba[0], rgba[1], rgba[2], 1.0)
                    break
    if rgba[3] < 1.0:
        m.blend_method = "BLEND"
    return m


def add_box(name, size, loc, mat, coll):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (size[0], size[1], size[2])
    ob.data.materials.append(mat)
    move_to(ob, coll)
    return ob


def add_cyl(name, radius, depth, loc, mat, coll, rot=(0, 0, 0), verts=16, radius2=None):
    if radius2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=radius2, depth=depth, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(mat)
    move_to(ob, coll)
    return ob


def move_to(ob, coll):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)


def main():
    args = parse_args()
    N = max(1, args.floors)
    W, D = 5.0, 3.2  # 폭, 깊이 (Three.js 모델과 동일)
    rx = -2.1        # 입상관 x 위치

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    coll = bpy.data.collections.new("WaterLivingCheck_Apartment")
    scene.collection.children.link(coll)

    m_slab = make_material("Slab_Virtual", (0.55, 0.45, 0.95, 1.0))      # 보라 = 가상 설정
    m_shell = make_material("Shell_Glass", (0.58, 0.77, 0.99, 0.12))
    m_pipe = make_material("Pipe", (0.22, 0.74, 0.97, 1.0))
    m_pump = make_material("Pump_Body", (0.49, 0.23, 0.93, 1.0))
    m_pump_dark = make_material("Pump_Impeller", (0.90, 0.93, 0.97, 1.0))
    m_tank = make_material("Tank_Glass", (0.58, 0.77, 0.99, 0.35))
    m_water = make_material("Tank_Water", (0.22, 0.74, 0.97, 0.75))
    m_sel = make_material("Selected_Floor", (0.98, 0.75, 0.14, 1.0), emission=1.0)
    m_ground = make_material("Ground", (0.12, 0.23, 0.37, 1.0))

    # 바닥
    add_box("Ground", (12.0, 0.07, 8.0), (0, -0.05, 0), m_ground, coll)

    # 층 슬래브 (Blender: Z가 위쪽 → 여기서는 Z=높이, Y=깊이로 생성 후 glTF 내보내기에서 Y-up 변환됨)
    slab_th = 0.07
    for i in range(1, N + 1):
        mat = m_sel if i == args.floor else m_slab
        add_box("Slab_F%02d" % i, (W, D, slab_th), (0, 0, float(i)), mat, coll)

    # 외벽(반투명)
    shell = add_box("OuterShell", (W, D, float(N)), (0, 0, N / 2.0), m_shell, coll)
    shell.display_type = "WIRE"

    # 입상관
    top_y = N + (1.5 if args.mode == "elevated" else 0.7)
    riser_h = top_y - 0.35
    add_cyl("RiserPipe", args.pipe_d / 2.0, riser_h, (rx, 0.0, 0.35 + riser_h / 2.0), m_pipe, coll)

    # 층별 분기관 + 수도꼭지
    for i in range(1, N + 1):
        add_box("Branch_F%02d" % i, (1.15, 0.055, 0.055), (rx + 0.62, 0.0, float(i) - 0.45), m_pipe, coll)
        add_box("Tap_F%02d" % i, (0.15, 0.15, 0.15), (rx + 1.22, 0.0, float(i) - 0.45), m_pipe, coll)

    # 공급관
    add_box("SupplyPipe", (3.4, 0.09, 0.09), (rx - 1.75, 0.0, 0.30), m_pipe, coll)

    # 가압펌프 (부스터/고가수조)
    if args.mode in ("booster", "elevated"):
        add_box("PumpBody", (0.72, 0.56, 0.56), (rx - 0.85, 0.0, 0.42), m_pump, coll)
        add_cyl("PumpImpeller", 0.2, 0.06, (rx - 0.85, -0.31, 0.42), m_pump_dark, coll, rot=(math.radians(90), 0, 0), verts=20)
        for b in range(4):
            ang = b * math.pi / 4.0
            blade = add_box("PumpBlade_%d" % b, (0.42, 0.04, 0.06), (rx - 0.85, -0.35, 0.42), m_pump_dark, coll)
            blade.rotation_euler[1] = ang

    # 옥상 물탱크 (고가수조)
    if args.mode == "elevated":
        add_cyl("RoofTank_Glass", 1.15, 1.15, (0.0, 0.0, N + 0.95), m_tank, coll, verts=24)
        add_cyl("RoofTank_Water", 1.05, 0.75, (0.0, 0.0, N + 0.80), m_water, coll, verts=24)
        for lx, ly in ((-0.85, -0.85), (0.85, -0.85), (-0.85, 0.85), (0.85, 0.85)):
            add_box("TankLeg", (0.1, 0.1, 0.5), (lx, ly, N + 0.25), m_pipe, coll)

    # 내보내기 (glTF 2.0 binary)
    out = args.out
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False)
    print("saved:", out, "floors=%d mode=%s" % (N, args.mode))


if __name__ == "__main__":
    main()
