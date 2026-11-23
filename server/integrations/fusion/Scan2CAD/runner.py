# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# The steps of a part, built in Fusion. One source for two users: the Scan2CAD
# add-in beside this file, and the script Scan2CAD Local writes for each part
# (<part>_fusion.py: server/src/cadscript.js puts what follows the line below
# into it). So it imports nothing of the add-in's.
# ---- runner
import ast
import adsk.core, adsk.fusion

CM = 0.1  # Fusion's API works in cm.

def P(p):
    return adsk.core.Point3D.create(p[0] * CM, p[1] * CM, p[2] * CM)

class Unsure(Exception):
    pass

def with_units(expr, known):
    # A parameter expression with mm said on its bare lengths, or None where that cannot be told: Fusion reads a
    # bare number in the design's own unit, which may be inches. known: the parameters the design has.
    def has_name(n):
        return any(isinstance(x, ast.Name) for x in ast.walk(n))
    def go(n, length):
        if isinstance(n, ast.Constant) and type(n.value) in (int, float):
            return repr(n.value) + (' mm' if length else '')
        if isinstance(n, ast.Name) and length and n.id in known:
            return n.id
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd)):
            return ('-' if isinstance(n.op, ast.USub) else '') + '(' + go(n.operand, length) + ')'
        if isinstance(n, ast.BinOp):
            if isinstance(n.op, (ast.Add, ast.Sub)):
                return '(' + go(n.left, length) + (' + ' if isinstance(n.op, ast.Add) else ' - ') + go(n.right, length) + ')'
            if isinstance(n.op, ast.Mult):
                left = length and (has_name(n.left) or not has_name(n.right))
                return '(' + go(n.left, left) + ' * ' + go(n.right, length and not left) + ')'
            if isinstance(n.op, ast.Div):
                return '(' + go(n.left, length) + ' / ' + go(n.right, False) + ')'
        raise Unsure()
    try:
        return go(ast.parse(str(expr).strip(), mode='eval').body, True)
    except (Unsure, SyntaxError, ValueError, RecursionError):
        return None

def length_input(mm, expr=None, known=()):
    e = with_units(expr, known) if expr else None
    if e:
        return adsk.core.ValueInput.createByString(e)
    return adsk.core.ValueInput.createByReal(mm * CM)

def plane_for(root, origin, normal):
    # A sketch plane square to an axis, offset from the origin plane: Fusion's parametric designs take no other.
    axes = [(root.yZConstructionPlane, 0), (root.xZConstructionPlane, 1), (root.xYConstructionPlane, 2)]
    for base, k in axes:
        if abs(abs(normal[k]) - 1) < 1e-6:
            off = origin[k] * CM
            if abs(off) < 1e-10:
                return base
            for o in (off, -off):  # Whichever way the plane's own normal runs, it ends up where the sketch is.
                inp = root.constructionPlanes.createInput()
                inp.setByOffset(base, adsk.core.ValueInput.createByReal(o))
                made = root.constructionPlanes.add(inp)
                at = made.geometry.origin
                if abs((at.x, at.y, at.z)[k] - off) < 1e-6:
                    return made
                made.deleteMe()
            return None
    return None

def solid_profiles(sketch):
    # The profiles a solid is made of: those inside an even number of others (a ring, not its hole).
    profs = [sketch.profiles.item(i) for i in range(sketch.profiles.count)]
    def box(p):
        b = p.boundingBox
        return (b.minPoint.x, b.minPoint.y, b.maxPoint.x, b.maxPoint.y)
    boxes = [box(p) for p in profs]
    col = adsk.core.ObjectCollection.create()
    for i, b in enumerate(boxes):
        depth = 0
        for j, c in enumerate(boxes):
            if i != j and c[0] <= b[0] + 1e-6 and c[1] <= b[1] + 1e-6 and c[2] >= b[2] - 1e-6 and c[3] >= b[3] - 1e-6 and c != b:
                depth += 1
        if depth % 2 == 0:
            col.add(profs[i])
    return col

def operation(op):
    ops = adsk.fusion.FeatureOperations
    return {'join': ops.JoinFeatureOperation, 'cut': ops.CutFeatureOperation, 'intersect': ops.IntersectFeatureOperation}.get(op, ops.NewBodyFeatureOperation)

def nearest(items, p, measure):
    best = None
    for x in items:
        d = measure.measureMinimumDistance(x, P(p)).value
        if best is None or d < best[0]:
            best = (d, x)
    return best

def add_parameters(design, params):
    # The part's parameters as user parameters: the names made, and what could not be.
    made, missed = [], []
    for name, expr, value in params:
        try:
            given = length_input(value, expr, made) if value is not None else length_input(0, expr, made)
            if value is None and with_units(expr, made) is None:
                raise RuntimeError('its value is not a length: ' + str(expr))
            if design.userParameters.add(name, given, 'mm', '') is None:
                raise RuntimeError('Fusion does not take that name')
            made.append(name)
        except Exception as err:
            missed.append('parameter ' + name + ': ' + str(err))
    return made, missed

def build_steps(app, root, steps, known):
    # The steps, built one after another in a component: what could not be built is named, the rest kept.
    measure = app.measureManager
    missed = []
    sketches = {}
    bodies = {}
    for s in steps:
        try:
            k = s['kind']
            if k == 'sketch':
                plane = plane_for(root, s['origin'], s['normal'])
                if plane is None:
                    raise RuntimeError('its plane is not square to an axis')
                sk = root.sketches.add(plane)
                sk.name = s['name']
                sk.isComputeDeferred = True
                to = lambda p: sk.modelToSketchSpace(P(p))
                for q in s['pieces']:
                    if q['kind'] == 'line':
                        sk.sketchCurves.sketchLines.addByTwoPoints(to(q['a']), to(q['b']))
                    elif q['kind'] == 'circle':
                        sk.sketchCurves.sketchCircles.addByCenterRadius(to(q['c']), q['r'] * CM)
                    else:
                        sk.sketchCurves.sketchArcs.addByThreePoints(to(q['a']), to(q['m']), to(q['b']))
                sk.isComputeDeferred = False
                sketches[s['name']] = (sk, s['normal'])
            elif k in ('extrude', 'revolve'):
                sk, n = sketches[s['sketch']]
                profs = solid_profiles(sk)
                op = operation(s['op'])
                if k == 'extrude':
                    inp = root.features.extrudeFeatures.createInput(profs, op)
                    if s['symmetric']:
                        inp.setSymmetricExtent(length_input(s['total'], s['exprs'].get('total'), known), True)
                    else:
                        # The sketch's own normal may run against the frame's: the offsets turned round to match.
                        pn = sk.xDirection.crossProduct(sk.yDirection)
                        flip = pn.x * n[0] + pn.y * n[1] + pn.z * n[2] < 0
                        a, b = (-s['to'], -s['from']) if flip else (s['from'], s['to'])
                        if abs(a) > 1e-9:
                            inp.startExtent = adsk.fusion.OffsetStartDefinition.create(adsk.core.ValueInput.createByReal(a * CM))
                        inp.setOneSideExtent(adsk.fusion.DistanceExtentDefinition.create(adsk.core.ValueInput.createByReal((b - a) * CM)), adsk.fusion.ExtentDirections.PositiveExtentDirection)
                    if s.get('target') and s['op'] != 'new':
                        inp.participantBodies = [bodies[s['target']]]
                    f = root.features.extrudeFeatures.add(inp)
                else:
                    d = s['dir']
                    at = s['at']
                    line = sk.sketchCurves.sketchLines.addByTwoPoints(sk.modelToSketchSpace(P([at[i] - 50 * d[i] for i in range(3)])), sk.modelToSketchSpace(P([at[i] + 50 * d[i] for i in range(3)])))
                    line.isConstruction = True
                    inp = root.features.revolveFeatures.createInput(profs, line, op)
                    inp.setAngleExtent(False, adsk.core.ValueInput.createByString(str(s['angle']) + ' deg'))
                    f = root.features.revolveFeatures.add(inp)
                if s['op'] == 'new' or not s.get('target'):
                    body = f.bodies.item(0)
                    body.name = s['name']
                    bodies[s['key']] = body
                f.name = s['name']
            elif k == 'boolean':
                tools = adsk.core.ObjectCollection.create()
                for t in s['tools']:
                    tools.add(bodies.pop(t))
                target = bodies.pop(s['body'])
                inp = root.features.combineFeatures.createInput(target, tools)
                inp.operation = operation(s['op'])
                f = root.features.combineFeatures.add(inp)
                f.name = s['name']
                target.name = s['name']
                bodies[s['body']] = target
            elif k in ('fillet', 'chamfer'):
                body = bodies[s['body']]
                edges = adsk.core.ObjectCollection.create()
                for p in s['points']:
                    best = nearest([body.edges.item(i) for i in range(body.edges.count)], p, measure)
                    if best and best[0] <= 0.1 and not edges.contains(best[1]):
                        edges.add(best[1])
                if edges.count == 0:
                    raise RuntimeError('no edge of the part where it was')
                size = length_input(s['size'], s.get('expr'), known)
                if k == 'fillet':
                    inp = root.features.filletFeatures.createInput()
                    inp.edgeSetInputs.addConstantRadiusEdgeSet(edges, size, True)
                    f = root.features.filletFeatures.add(inp)
                else:
                    inp = root.features.chamferFeatures.createInput2()
                    inp.chamferEdgeSets.addEqualDistanceChamferEdgeSet(edges, size, True)
                    f = root.features.chamferFeatures.add(inp)
                f.name = s['name']
            elif k == 'hole':
                body = bodies[s['body']]
                holes = root.features.holeFeatures
                inp = holes.createSimpleInput(adsk.core.ValueInput.createByReal(2 * s['r'] * CM))
                if s['from'] == 'face':
                    best = nearest([body.faces.item(i) for i in range(body.faces.count)], s['at'], measure)
                    inp.setPositionByPoint(best[1], P(s['at']))
                    if s['depth']:
                        inp.setDistanceExtent(adsk.core.ValueInput.createByReal(s['depth'] * CM))
                    else:
                        inp.setAllExtent(adsk.fusion.ExtentDirections.PositiveExtentDirection)
                    f = holes.add(inp)
                    f.name = s['name']
                else:
                    raise RuntimeError('a hole along a measured axis: cut it with a cylinder from the STEP')
            else:
                raise RuntimeError('a step this add-in does not know (' + str(k) + '): get the add-in again from Scan2CAD Local')
        except Exception as err:
            missed.append(s.get('name', '?') + ': ' + str(err))
    return missed
