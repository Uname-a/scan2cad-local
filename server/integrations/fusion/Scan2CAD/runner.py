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

def plain(v):
    # A number as Fusion reads it in an expression: no exponent.
    s = '%.10f' % v
    return s.rstrip('0').rstrip('.')

def with_units(expr, known):
    # A parameter expression with mm said on its bare lengths, or None where that cannot be told: Fusion reads a
    # bare number in the design's own unit, which may be inches. known: the parameters the design has.
    def has_name(n):
        return any(isinstance(x, ast.Name) for x in ast.walk(n))
    def go(n, length):
        if isinstance(n, ast.Constant) and type(n.value) in (int, float):
            return plain(n.value) + (' mm' if length else '')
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

def span(boxes):
    return (min(b.minPoint.x for b in boxes), min(b.minPoint.y for b in boxes), max(b.maxPoint.x for b in boxes), max(b.maxPoint.y for b in boxes))

def solid_profiles(sketch):
    # The profiles a solid is made of: those inside an even number of others' holes (a ring, not its hole; an island in
    # the hole). Loops that overlap are cut into profiles side by side, none in another's hole: all of them are taken.
    profs = [sketch.profiles.item(i) for i in range(sketch.profiles.count)]
    outer, holes = [], []
    for p in profs:
        mine = []
        for i in range(p.profileLoops.count):
            lp = p.profileLoops.item(i)
            box = span([lp.profileCurves.item(j).boundingBox for j in range(lp.profileCurves.count)])
            if lp.isOuter:
                outer.append(box)
            else:
                mine.append(box)
        holes.append(mine)
    col = adsk.core.ObjectCollection.create()
    for i, b in enumerate(outer):
        depth = sum(1 for j, mine in enumerate(holes) if i != j and any(c[0] <= b[0] + 1e-6 and c[1] <= b[1] + 1e-6 and c[2] >= b[2] - 1e-6 and c[3] >= b[3] - 1e-6 for c in mine))
        if depth % 2 == 0:
            col.add(profs[i])
    return col

def operation(op):
    ops = adsk.fusion.FeatureOperations
    return {'join': ops.JoinFeatureOperation, 'cut': ops.CutFeatureOperation, 'intersect': ops.IntersectFeatureOperation}.get(op, ops.NewBodyFeatureOperation)

def distance(x, p, measure, occ):
    # From an edge or a face to a point of the part, in cm. Fusion measures what stands in the open design: in a
    # component that is its occurrence's, which is where the component is built.
    try:
        at = P(p)
        if occ:
            at.transformBy(occ.transform2)
        return measure.measureMinimumDistance(x.createForAssemblyContext(occ) if occ else x, at).value
    except Exception:
        ok, u = x.evaluator.getParameterAtPoint(P(p))
        got, q = x.evaluator.getPointAtParameter(u) if ok else (False, None)
        return q.distanceTo(P(p)) if got else float('inf')

def nearest(items, p, measure, occ):
    best = None
    for x in items:
        d = distance(x, p, measure, occ)
        if best is None or d < best[0]:
            best = (d, x)
    return best

def live(bodies, key):
    # The bodies in Fusion of one of the part's, as they stand.
    if key not in bodies:
        raise RuntimeError('the body it works on was not built')
    return [b for b in bodies[key] if b.isValid]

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

def offsets(s, flip, known):
    # Where a one-sided extrude starts and how far it goes: as Fusion inputs, bound to the parameters that drive it.
    e = s.get('exprs') or {}
    def side(which):
        if e.get(which):
            return with_units(e[which], known)
        return '(' + plain(s[which]) + ' mm)'
    start, length = (-s['to'] if flip else s['from']), s['to'] - s['from']
    lo, hi = side('from'), side('to')
    V = adsk.core.ValueInput
    if not (e.get('from') or e.get('to')) or lo is None or hi is None:
        return (V.createByReal(start * CM) if abs(start) > 1e-9 else None), V.createByReal(length * CM)
    driven = e.get('to') if flip else e.get('from')
    first = V.createByString('-(' + hi + ')' if flip else lo) if driven else V.createByReal(start * CM)
    if not driven and abs(start) < 1e-9:
        first = None
    plainly = not e.get('from') and abs(s['from']) < 1e-9
    return first, V.createByString(hi if plainly else '(' + hi + ') - (' + lo + ')')

def lies(body, start, n):
    # The way a body lies from a point (mm) along a direction, read off its box: 1 along it, -1 against it, 0 both ways.
    lo, hi = body.boundingBox.minPoint, body.boundingBox.maxPoint
    ts = [((x / CM) - start[0]) * n[0] + ((y / CM) - start[1]) * n[1] + ((z / CM) - start[2]) * n[2] for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]
    if max(ts) <= 1e-6:
        return -1
    if min(ts) >= -1e-6:
        return 1
    return 0

def up_to(inp, sk, n, u, bodies, known):
    # Up to a body, Fusion's own To object, which finds the body again as the part changes: from the typed end (at, mm
    # along the frame's normal n), the way the body lies. One from a body is the same turned round, from its typed end
    # back to the body.
    reach = live(bodies, u['body'])
    if len(reach) != 1:
        raise RuntimeError('the body it reaches to is %d bodies in Fusion' % len(reach))
    pn = sk.xDirection.crossProduct(sk.yDirection)
    sign = -1 if pn.x * n[0] + pn.y * n[1] + pn.z * n[2] < 0 else 1
    way = u.get('toward') or lies(reach[0], u['start'], u['dir']) or u['ways']
    V = adsk.core.ValueInput
    e = with_units(u['expr'], known) if u.get('expr') else None
    if e:
        inp.startExtent = adsk.fusion.OffsetStartDefinition.create(V.createByString(e if sign > 0 else '-(' + e + ')'))
    elif abs(u['at']) > 1e-9:
        inp.startExtent = adsk.fusion.OffsetStartDefinition.create(V.createByReal(sign * u['at'] * CM))
    d = adsk.fusion.ExtentDirections
    inp.setOneSideExtent(adsk.fusion.ToEntityExtentDefinition.create(reach[0], False), d.PositiveExtentDirection if way * sign > 0 else d.NegativeExtentDirection)

def leaning(face, n):
    # How far a flat face looks along a direction, or None for one that is not flat.
    if face.geometry.surfaceType != adsk.core.SurfaceTypes.PlaneSurfaceType:
        return None
    ok, m = face.evaluator.getNormalAtPoint(face.pointOnFace)
    return m.x * n[0] + m.y * n[1] + m.z * n[2] if ok else None

def sheet_body(root, s):
    # A surface given as a cubic B-spline's poles, as a surface body in the timeline.
    q = s['surface']
    nu, nv, ku, kv = q['nu'], q['nv'], q['knotsU'], q['knotsV']
    pts = [[P(p) for p in row] for row in q['poles']]
    open_ = adsk.core.NurbsSurfaceProperties.OpenNurbsSurface
    surface = None
    for flat in ([pts[i][j] for j in range(nv) for i in range(nu)], [pts[i][j] for i in range(nu) for j in range(nv)]):
        made = adsk.core.NurbsSurface.create(3, 3, nu, nv, flat, ku, kv, [], open_, open_)
        if not made:
            continue
        # The order Fusion takes them in is read off what it made: its corner along u is the last row's first pole.
        ok, at = made.evaluator.getPointAtParameter(adsk.core.Point2D.create(1.0, 0.0))
        if ok and at.distanceTo(pts[nu - 1][0]) < 1e-4:
            surface = made
            break
    if surface is None:
        raise RuntimeError('Fusion did not make its surface')
    d = adsk.fusion.BRepBodyDefinition.create()
    corner = lambda i, j: d.createVertexDefinition(pts[i][j])
    a, b, c, e = corner(0, 0), corner(nu - 1, 0), corner(nu - 1, nv - 1), corner(0, nv - 1)
    curve = lambda poles, knots: adsk.core.NurbsCurve3D.createNonRational(poles, 3, knots, False)
    along = lambda j: curve([pts[i][j] for i in range(nu)], ku)
    across = lambda i: curve(pts[i], kv)
    sides = [(d.createEdgeDefinitionByCurve(a, b, along(0)), False), (d.createEdgeDefinitionByCurve(b, c, across(nu - 1)), False),
             (d.createEdgeDefinitionByCurve(e, c, along(nv - 1)), True), (d.createEdgeDefinitionByCurve(a, e, across(0)), True)]
    loop = d.lumpDefinitions.add().shellDefinitions.add().faceDefinitions.add(surface, False).loopDefinitions.add()
    for edge, opposed in sides:
        loop.bRepCoEdgeDefinitions.add(edge, opposed)
    body = d.createBody()
    if body is None:
        raise RuntimeError('Fusion did not make its surface: ' + '; '.join(d.outcomeInfo)[:300])
    base = root.features.baseFeatures.add()
    base.startEdit()
    root.bRepBodies.add(body, base)
    base.finishEdit()
    base.name = s['name'] + ' surface'
    return base.bodies.item(0)

def build_steps(app, root, steps, known, occ=None):
    # The steps, built one after another in a component (the occurrence it stands in, where it is not the design's
    # own): what could not be built is named, the rest kept. A body here may be several in Fusion: the cylinders of a
    # hole pattern, say, each cutter a body of its own.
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
                op = operation(s['op'])
                if k == 'extrude':
                    profs = solid_profiles(sk)
                    inp = root.features.extrudeFeatures.createInput(profs, op)
                    if s.get('upTo'):
                        up_to(inp, sk, n, s['upTo'], bodies, known)
                    elif s['symmetric']:
                        inp.setSymmetricExtent(length_input(s['total'], s['exprs'].get('total'), known), True)
                    else:
                        # The sketch's own normal may run against the frame's: the offsets turned round to match.
                        pn = sk.xDirection.crossProduct(sk.yDirection)
                        flip = pn.x * n[0] + pn.y * n[1] + pn.z * n[2] < 0
                        start, length = offsets(s, flip, known)
                        if start:
                            inp.startExtent = adsk.fusion.OffsetStartDefinition.create(start)
                        inp.setOneSideExtent(adsk.fusion.DistanceExtentDefinition.create(length), adsk.fusion.ExtentDirections.PositiveExtentDirection)
                    if s.get('target') and s['op'] != 'new':
                        inp.participantBodies = live(bodies, s['target'])
                    f = root.features.extrudeFeatures.add(inp)
                else:
                    d = s['dir']
                    at = s['at']
                    line = sk.sketchCurves.sketchLines.addByTwoPoints(sk.modelToSketchSpace(P([at[i] - 50 * d[i] for i in range(3)])), sk.modelToSketchSpace(P([at[i] + 50 * d[i] for i in range(3)])))
                    line.isConstruction = True
                    profs = solid_profiles(sk)  # Read after the line: a sketch changed since has others.
                    inp = root.features.revolveFeatures.createInput(profs, line, op)
                    inp.setAngleExtent(False, adsk.core.ValueInput.createByString(str(s['angle']) + ' deg'))
                    if s.get('target') and s['op'] != 'new':
                        inp.participantBodies = live(bodies, s['target'])
                    f = root.features.revolveFeatures.add(inp)
                made = [f.bodies.item(i) for i in range(f.bodies.count)]
                if s['op'] == 'new' or not s.get('target'):
                    for i, body in enumerate(made):
                        body.name = s['name'] + (' ' + str(i + 1) if i else '')
                    bodies[s['key']] = made
                else:
                    kept = live(bodies, s['target'])
                    bodies[s['target']] = kept + [b for b in made if b not in kept]
                f.name = s['name']
            elif k == 'boolean':
                mine = live(bodies, s['body'])
                with_them = [b for t in s['tools'] for b in live(bodies, t)]
                if not mine or not with_them:
                    raise RuntimeError('its bodies are not there')
                if s['op'] == 'intersect' and any(len(live(bodies, t)) > 1 for t in s['tools']):
                    raise RuntimeError('what is common with a body in several pieces')
                targets = mine
                if s['op'] == 'join':
                    targets, with_them = mine[:1], mine[1:] + with_them
                for i, target in enumerate(targets):
                    tools = adsk.core.ObjectCollection.create()
                    for x in with_them:
                        tools.add(x)
                    inp = root.features.combineFeatures.createInput(target, tools)
                    inp.operation = operation(s['op'])
                    inp.isKeepToolBodies = bool(s.get('keep')) or i < len(targets) - 1
                    f = root.features.combineFeatures.add(inp)
                    f.name = s['name'] + (' ' + str(i + 1) if i else '')
                    made = [f.bodies.item(j) for j in range(f.bodies.count)]
                    mine = [b for b in mine if b.isValid] + [b for b in made if b not in mine and b not in with_them]
                if not s.get('keep'):
                    for t in s['tools']:
                        bodies.pop(t)
                bodies[s['body']] = [b for b in mine if b.isValid]
                if bodies[s['body']]:
                    bodies[s['body']][0].name = s['name']
            elif k == 'mirror':
                plane = plane_for(root, s['at'], s['normal'])
                if plane is None:
                    raise RuntimeError('its plane is not square to an axis')
                mine = live(bodies, s['body'])
                col = adsk.core.ObjectCollection.create()
                for b in mine:
                    col.add(b)
                inp = root.features.mirrorFeatures.createInput(col, plane)
                if not s.get('key'):
                    inp.isCombine = True
                f = root.features.mirrorFeatures.add(inp)
                f.name = s['name']
                made = [f.bodies.item(i) for i in range(f.bodies.count)]
                if s.get('key'):
                    bodies[s['key']] = made
                else:
                    kept = [b for b in mine if b.isValid]
                    bodies[s['body']] = kept or [b for b in made if b.isValid]
            elif k == 'trim':
                sheet = sheet_body(root, s)
                axis = s['surface']['axis']
                kept = []
                for b in live(bodies, s['body']):
                    name = b.name
                    inp = root.features.splitBodyFeatures.createInput(b, sheet, False)
                    f = root.features.splitBodyFeatures.add(inp)
                    f.name = s['name']
                    pieces = [f.bodies.item(i) for i in range(f.bodies.count)]
                    # The piece furthest out the way it is cut is taken away.
                    far = lambda x: s['away'] * (x.boundingBox.maxPoint if s['away'] > 0 else x.boundingBox.minPoint).asArray()[axis]
                    pieces.sort(key=far)
                    if len(pieces) < 2:
                        raise RuntimeError('its surface does not cut the body through')
                    for x in pieces[1:]:
                        root.features.removeFeatures.add(x)
                    pieces[0].name = name
                    kept.append(pieces[0])
                bodies[s['body']] = kept
                root.features.removeFeatures.add(sheet)
            elif k == 'copy':
                made = []
                for b in live(bodies, s['body']):
                    f = root.features.copyPasteBodies.add(b)
                    f.name = s['name']
                    made += [f.bodies.item(i) for i in range(f.bodies.count)]
                for b in made:
                    b.name = s['name']
                bodies[s['key']] = made
            elif k == 'draft':
                plane = plane_for(root, s['at'], s['normal'])
                if plane is None:
                    raise RuntimeError('its plane is not square to an axis')
                for g in s['groups']:
                    for way in (1, -1):
                        there = [b.faces.item(i) for b in live(bodies, s['body']) for i in range(b.faces.count)]
                        faces = []
                        for p in g['points']:
                            best = nearest(there, p, measure, occ)
                            if not best or best[0] > 0.01:
                                raise RuntimeError('no face of the part where it was')
                            if best[1] not in faces:
                                faces.append(best[1])
                        inp = root.features.draftFeatures.createInput(faces, plane, True)
                        inp.setSingleAngle(False, adsk.core.ValueInput.createByString(plain(way * g['deg']) + ' deg'))
                        f = root.features.draftFeatures.add(inp)
                        # Which way Fusion leaned them is read off what it made, and turned round where it is the other:
                        # a face that leans in going along the plane's normal looks along it.
                        leans = [x for x in (leaning(f.faces.item(i), s['normal']) for i in range(f.faces.count)) if x is not None and 1e-6 < abs(x) < 0.5]
                        if not leans or (sum(leans) > 0) == (g['deg'] > 0):
                            break
                        if way > 0:
                            f.deleteMe()
                    f.name = s['name']
            elif k == 'shell':
                there = [b.faces.item(i) for b in live(bodies, s['body']) for i in range(b.faces.count)]
                faces = adsk.core.ObjectCollection.create()
                for p in s['points']:
                    best = nearest(there, p, measure, occ)
                    if not best or best[0] > 0.01:
                        raise RuntimeError('no face of the part where it was')
                    if not faces.contains(best[1]):
                        faces.add(best[1])
                inp = root.features.shellFeatures.createInput(faces, False)
                inp.insideThickness = length_input(s['thickness'], s.get('expr'), known)
                f = root.features.shellFeatures.add(inp)
                f.name = s['name']
            elif k == 'fillet' and s.get('runs'):
                inp = root.features.filletFeatures.createInput()
                for run in s['runs']:
                    there = [b.edges.item(i) for b in live(bodies, s['body']) for i in range(b.edges.count)]
                    best = nearest(there, run['at'], measure, occ)
                    if not best or best[0] > 0.1:
                        raise RuntimeError('no edge of the part where it was')
                    edge = best[1]
                    exprs = run.get('exprs') or [None, None]
                    r = [length_input(run['r'][j], exprs[j], known) for j in (0, 1)]
                    # The radii go from the edge's own start: turned round where that is the part's other end.
                    if edge.startVertex.geometry.distanceTo(P(run['from'])) > edge.endVertex.geometry.distanceTo(P(run['from'])):
                        r.reverse()
                    edges = adsk.core.ObjectCollection.create()
                    edges.add(edge)
                    inp.edgeSetInputs.addVariableRadiusEdgeSet(edges, r[0], r[1], [], [])
                f = root.features.filletFeatures.add(inp)
                f.name = s['name']
            elif k in ('fillet', 'chamfer'):
                there = [b.edges.item(i) for b in live(bodies, s['body']) for i in range(b.edges.count)]
                edges = adsk.core.ObjectCollection.create()
                for p in s['points']:
                    best = nearest(there, p, measure, occ)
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
                there = [b.faces.item(i) for b in live(bodies, s['body']) for i in range(b.faces.count)]
                holes = root.features.holeFeatures
                inp = holes.createSimpleInput(adsk.core.ValueInput.createByReal(2 * s['r'] * CM))
                inp.tipAngle = adsk.core.ValueInput.createByString('180 deg')  # A flat bottom, as the part's own.
                if s['from'] == 'face':
                    best = nearest(there, s['at'], measure, occ)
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
