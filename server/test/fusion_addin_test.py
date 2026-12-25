# SPDX-License-Identifier: AGPL-3.0-only
# The Fusion add-in's Python, as far as it runs without Fusion: finding the
# app and its token, the plan's checks, the parameters' names and units, and
# the runner's calls against a stand-in for Fusion's API (it records; it makes
# no geometry). Run by test/fusion.test.js:
#   python fusion_addin_test.py <plan.json> <script.py> [unittest arguments]
import ast
import json
import os
import stat
import sys
import tempfile
import types
import unittest
from unittest import mock

sys.dont_write_bytecode = True
PLAN, SCRIPT = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'integrations', 'fusion'))


# ---- A stand-in for adsk: what the runner asks of it, with the numbers it compares.

class Pt:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

    def transformBy(self, m):
        pass

    def distanceTo(self, o):
        return ((self.x - o.x) ** 2 + (self.y - o.y) ** 2 + (self.z - o.z) ** 2) ** 0.5

    def crossProduct(self, o):
        return Pt(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)


class Coll(list):
    @property
    def count(self):
        return len(self)

    def item(self, i):
        return self[i]

    def add(self, x):
        self.append(x)

    def contains(self, x):
        return x in self


class Value:
    def __init__(self, kind, v):
        self.kind, self.v = kind, v


def fake_adsk():
    core, fusion = mock.MagicMock(name='adsk.core'), mock.MagicMock(name='adsk.fusion')
    core.Point3D.create = Pt
    core.ObjectCollection.create = Coll
    core.ValueInput.createByReal = lambda v: Value('real', v)
    core.ValueInput.createByString = lambda v: Value('string', v)
    core.CommandEventHandler = core.CommandCreatedEventHandler = core.InputChangedEventHandler = object
    adsk = types.ModuleType('adsk')
    adsk.core, adsk.fusion = core, fusion
    sys.modules.update({'adsk': adsk, 'adsk.core': core, 'adsk.fusion': fusion})
    return core, fusion


class Plane:
    """A construction plane: its normal's axis, the way that normal runs, and where it is."""

    def __init__(self, k, sign, at=0.0):
        self.k, self.sign, self.at, self.deleted = k, sign, at, False

    @property
    def geometry(self):
        o = [0, 0, 0]
        o[self.k] = self.at
        return types.SimpleNamespace(origin=Pt(*o))

    def deleteMe(self):
        self.deleted = True


def profile(box, *holes):
    """A profile with its outer loop's box and its holes' boxes."""
    def loop(b, outer):
        curve = types.SimpleNamespace(boundingBox=types.SimpleNamespace(minPoint=Pt(b[0], b[1], 0), maxPoint=Pt(b[2], b[3], 0)))
        return types.SimpleNamespace(isOuter=outer, profileCurves=Coll([curve]))
    return types.SimpleNamespace(profileLoops=Coll([loop(box, True)] + [loop(h, False) for h in holes]), box=box)


class Component:
    """A component whose sketches, features and planes keep what was asked of them."""

    def __init__(self, xz_sign=1):
        self.yZConstructionPlane, self.xZConstructionPlane, self.xYConstructionPlane = Plane(0, 1), Plane(1, xz_sign), Plane(2, 1)
        self.planes, self.made, self.name = [], [], ''
        self.constructionPlanes = types.SimpleNamespace(createInput=self._plane_input, add=self._plane_add)
        self.sketches = types.SimpleNamespace(add=self._sketch)
        self.features = mock.MagicMock()
        self.features.extrudeFeatures.createInput = lambda profs, op: mock.MagicMock(profs=profs, op=op)
        self.features.extrudeFeatures.add = self._extrude
        self.extrudes = []
        self.regions = 1
        self.combines = []
        self.features.combineFeatures.createInput = lambda target, tools: types.SimpleNamespace(target=target, tools=list(tools))
        self.features.combineFeatures.add = self._combine
        self.attributes = mock.MagicMock()

    def _plane_input(self):
        inp = types.SimpleNamespace()
        inp.setByOffset = lambda base, v: inp.__dict__.update(base=base, off=v.v)
        return inp

    def _plane_add(self, inp):
        p = Plane(inp.base.k, inp.base.sign, inp.base.sign * inp.off)
        self.planes.append(p)
        return p

    def _sketch(self, plane):
        sk = mock.MagicMock()
        sk.plane = plane
        sk.modelToSketchSpace = lambda p: p
        x, y, z = Pt(1, 0, 0), Pt(0, 1, 0), Pt(0, 0, 1)
        # x × y runs along the plane's normal.
        sk.xDirection, sk.yDirection = [(y, z), (x, Pt(0, 0, -1)), (x, y)][plane.k]
        if plane.sign < 0:
            sk.xDirection, sk.yDirection = sk.yDirection, sk.xDirection
        sk.profiles = Coll([profile((0, 0, 1, 1)) for _ in range(self.regions)])
        self.made.append(('sketch', sk))
        return sk

    def _extrude(self, inp):
        self.extrudes.append(inp)
        out = []
        for _ in inp.profs:
            body = mock.MagicMock(isValid=True)
            body.edges = Coll([mock.MagicMock()])
            body.faces = Coll([mock.MagicMock()])
            out.append(body)
        return types.SimpleNamespace(bodies=Coll(out), name='')

    def _combine(self, inp):
        self.combines.append(inp)
        if not inp.isKeepToolBodies:
            for b in inp.tools:
                b.isValid = False
        return types.SimpleNamespace(bodies=Coll([inp.target]), name='')


class App:
    def __init__(self):
        self.userInterface = mock.MagicMock()
        self.documents = mock.MagicMock()
        self.activeProduct = None
        self.measureManager = types.SimpleNamespace(measureMinimumDistance=lambda a, b: types.SimpleNamespace(value=0.0))


class Params:
    def __init__(self, refuse=()):
        self.given, self.refuse = [], refuse

    def add(self, name, value, unit, comment):
        if name in self.refuse:
            raise RuntimeError('invalid name')
        self.given.append((name, value.kind, value.v))
        return object()


core, fusion = fake_adsk()
from Scan2CAD import client, runner  # noqa: E402


def plan():
    with open(PLAN, encoding='utf-8') as f:
        return json.load(f)


# ---- Finding the app

class Control(unittest.TestCase):
    def test_where_the_app_says_how_to_reach_it(self):
        j = os.path.join
        self.assertEqual(client.control_path({'SCANLOCAL_USER_DATA': 'X'}, 'win32', 'H'), j('X', 'control.json'))
        self.assertEqual(client.control_path({'APPDATA': 'A'}, 'win32', 'H'), j('A', 'Scan2CAD Local', 'control.json'))
        self.assertEqual(client.control_path({}, 'win32', 'H'), j('H', 'AppData', 'Roaming', 'Scan2CAD Local', 'control.json'))
        self.assertEqual(client.control_path({}, 'darwin', 'H'), j('H', 'Library', 'Application Support', 'Scan2CAD Local', 'control.json'))
        self.assertEqual(client.control_path({}, 'linux', 'H'), j('H', '.config', 'Scan2CAD Local', 'control.json'))

    def read(self, text, mode=0o600):
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, 'control.json')
            with open(f, 'w', encoding='utf-8') as h:
                h.write(text)
            os.chmod(f, mode)
            return client.read_control(f)

    def test_the_token_is_read(self):
        self.assertEqual(self.read('{"url":"http://127.0.0.1:8470/","token":"tok-1","pid":1}'), {'host': '127.0.0.1', 'port': 8470, 'token': 'tok-1'})

    def test_no_file_means_not_running(self):
        with self.assertRaisesRegex(client.ScanError, 'not running'):
            client.read_control(os.path.join(tempfile.gettempdir(), 'no-such-dir-s2c', 'control.json'))

    def test_never_off_this_computer_nor_with_a_token_that_breaks_a_header(self):
        for text in (
            '{"url":"http://example.com:8470/","token":"t"}',
            '{"url":"https://127.0.0.1:8470/","token":"t"}',
            '{"url":"http://127.0.0.1@example.com:80/","token":"t"}',
            '{"url":"http://127.0.0.1/","token":"t"}',
            '{"url":"http://127.0.0.1:99999/","token":"t"}',
            '{"url":"http://127.0.0.1:8470/","token":"a\\r\\nb"}',
            '{"url":"http://127.0.0.1:8470/","token":null}',
            '{"url":5}', '[]', 'not json',
        ):
            with self.assertRaises(client.ScanError, msg=text):
                self.read(text)

    @unittest.skipUnless(os.name == 'posix', 'modes are POSIX')
    def test_a_file_others_can_read_is_not_used(self):
        with self.assertRaisesRegex(client.ScanError, 'read by others'):
            self.read('{"url":"http://127.0.0.1:8470/","token":"t"}', stat.S_IRUSR | stat.S_IROTH)

    def test_nothing_listening_says_so(self):
        import socket
        s = socket.socket()
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
        s.close()
        with self.assertRaisesRegex(client.ScanError, 'not running'):
            client.get({'host': '127.0.0.1', 'port': port, 'token': 't'}, '/api/fusion/parts')


# ---- The plan

class Plans(unittest.TestCase):
    def test_the_apps_own_plan_is_taken(self):
        p = client.check_plan(plan())
        self.assertEqual([s['kind'] for s in p['steps']], ['sketch', 'extrude', 'sketch', 'extrude', 'sketch', 'extrude', 'boolean', 'chamfer', 'chamfer'])

    def test_one_that_is_not_is_refused(self):
        for change in ({'format': 4}, {'format': None}, {'steps': None}, {'steps': [{'kind': 'exec', 'name': 'x'}]}, {'steps': [{'kind': ['hole'], 'name': 'x'}]},{'steps': [{'kind': 'hole', 'name': 'x', 'r': float('nan')}]}, {'parameters': [['a']]}, {'missed': [1]}):
            with self.assertRaises(client.ScanError, msg=str(change)):
                client.check_plan(dict(plan(), **change))

    def test_every_step_the_runner_builds_is_taken(self):
        # Read off the runner's own comparisons of k, so that a step added there is not refused here.
        with open(runner.__file__, encoding='utf-8') as f:
            tree = ast.parse(f.read())
        run = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'build_steps')
        built = set()
        for n in ast.walk(run):
            if isinstance(n, ast.Compare) and isinstance(n.left, ast.Name) and n.left.id == 'k':
                v = ast.literal_eval(n.comparators[0])
                built.update([v] if isinstance(v, str) else v)
        self.assertEqual(built, set(client.STEP_KINDS))
        steps = [{'kind': k, 'name': k} for k in sorted(built)]
        self.assertEqual(client.check_plan(dict(plan(), steps=steps))['steps'], steps)

    def test_a_step_it_does_not_know_says_to_get_the_add_in_again(self):
        with self.assertRaisesRegex(client.ScanError, r'does not know \(loft\): get the add-in again'):
            client.check_plan(dict(plan(), steps=[{'kind': 'loft', 'name': 'x'}]))

    def test_names_the_design_has_are_not_taken_again(self):
        p = dict(plan(), parameters=[['w', '10', 10], ['h', 'w * 2', 20], ['w_2', '3', 3]], steps=[{'kind': 'extrude', 'name': 'e', 'exprs': {'total': 'w + h'}}, {'kind': 'fillet', 'name': 'f', 'expr': 'w / 2'}, {'kind': 'hole', 'name': 'o'}])
        q, own = client.with_free_names(p, {'w', 'd1'})
        self.assertEqual(q['parameters'], [['w_3', '10', 10], ['h', 'w_3 * 2', 20], ['w_2', '3', 3]])
        self.assertEqual(q['steps'][0]['exprs']['total'], 'w_3 + h')
        self.assertEqual(q['steps'][1]['expr'], 'w_3 / 2')
        self.assertEqual(own, {'w_3': 'w', 'h': 'h', 'w_2': 'w_2'})
        self.assertEqual(p['steps'][0]['exprs']['total'], 'w + h', 'the plan given is left as it was')

    def test_stamps_and_what_has_changed(self):
        s = client.read_stamp(client.stamp('j1', {'rev': 'a', 'name': 'Plate'}, {'w_2': 'w'}))
        self.assertEqual(s, {'id': 'j1', 'rev': 'a', 'name': 'Plate', 'parameters': {'w_2': 'w'}})
        for bad in (None, '', '[]', '{"id":1,"rev":"a"}', '{'):
            self.assertIsNone(client.read_stamp(bad))
        listed = [{'id': 'j1', 'name': 'Plate', 'rev': 'b', 'finished': '2026-11-23T10:11:12Z', 'steps': 9, 'missed': 1, 'withinT': 98.5, 'T': 0.1}]
        self.assertEqual(client.outdated([s], listed), ([s], []))
        self.assertEqual(client.outdated([s], []), ([], [s]))
        self.assertEqual(client.outdated([s], [dict(listed[0], rev='a')]), ([], []))
        self.assertEqual(client.labels(listed * 2, [s]), ['Plate  ·  2026-11-23 10:11  ·  in this design, changed since', 'Plate  ·  2026-11-23 10:11  ·  in this design, changed since (2)'])
        self.assertEqual(client.details(listed[0]), '9 steps of its feature tree.\n98.5 % of the scan within ±0.1 mm.\n1 feature is not in the steps: the STEP has the part whole.')


# ---- The runner

class Units(unittest.TestCase):
    def test_mm_is_said_on_bare_lengths_alone(self):
        known = ['w', 'h']
        for expr, want in (
            ('12', '12 mm'), ('w', 'w'), ('w - 4.18', '(w - 4.18 mm)'), ('w * 0.5', '(w * 0.5)'), ('0.5 * w', '(0.5 * w)'), ('w / 2 + h', '((w / 2) + h)'),
            ('-w', '-(w)'), ('2 * (w + 3)', '(2 * (w + 3 mm))'), ('2 * 3', '(2 mm * 3)'), ('-5.5', '-(5.5 mm)'),
        ):
            self.assertEqual(runner.with_units(expr, known), want, expr)

    def test_what_cannot_be_told_is_left_to_its_number(self):
        for expr in ('w * h', '5 / w', 'sqrt(w)', 'gone + 1', 'w ^ 2', '', 'w +', '__import__("os")', 'w if 1 else h', 'True'):
            self.assertIsNone(runner.with_units(expr, ['w', 'h']), expr)
        v = runner.length_input(25, 'w * h', ['w', 'h'])
        self.assertEqual((v.kind, v.v), ('real', 2.5))

    def test_parameters_and_those_fusion_refuses(self):
        design = types.SimpleNamespace(userParameters=Params(refuse=('in',)))
        made, missed = runner.add_parameters(design, [['w', '10', 10], ['in', '2', 2], ['h', 'w + 1', 11], ['k', 'in * 2', 4], ['q', 'sin(w)', None]])
        self.assertEqual(made, ['w', 'h', 'k'])
        self.assertEqual(design.userParameters.given, [('w', 'string', '10 mm'), ('h', 'string', '(w + 1 mm)'), ('k', 'real', 0.4)])
        self.assertEqual([m.split(':')[0] for m in missed], ['parameter in', 'parameter q'])

    def test_an_angle_is_an_angle_and_no_length(self):
        design = types.SimpleNamespace(userParameters=Params())
        made, missed = runner.add_parameters(design, [['draft', '2 deg', 2], ['h', '10', 10]])
        self.assertEqual((made, missed), (['h'], []))
        self.assertEqual(design.userParameters.given, [('draft', 'string', '2 deg'), ('h', 'string', '10 mm')])
        there = {'draft': types.SimpleNamespace(unit='deg'), 'h': types.SimpleNamespace(unit='mm')}
        root = types.SimpleNamespace(parentDesign=types.SimpleNamespace(userParameters=types.SimpleNamespace(itemByName=there.get)))
        self.assertEqual([runner.turned_by(root, e) for e in ('draft', '-draft', 'h', 'gone', None)], ['draft', '-draft', None, None, None])


class Runner(unittest.TestCase):
    def build(self, comp, steps=None):
        p = plan()
        return runner.build_steps(App(), comp, p['steps'] if steps is None else steps, [q[0] for q in p['parameters']])

    def test_the_block_is_built_step_by_step(self):
        c = Component()
        self.assertEqual(self.build(c), [])
        self.assertEqual(len([m for m in c.made if m[0] == 'sketch']), 3)
        self.assertEqual(len(c.extrudes), 3)
        self.assertEqual(len(c.combines), 1)
        self.assertEqual(c.features.chamferFeatures.add.call_count, 2)

    def test_a_body_is_brought_in_from_its_step_in_the_place_of_the_ones_before_it(self):
        import base64
        import zlib
        step = {'kind': 'body', 'name': 'Thread', 'label': 'Thread (its body)', 'there': [1], 'bodies': [{'key': 'b1', 'step': base64.b64encode(zlib.compress(b'ISO-10303-21;')).decode()}]}
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
        post = lambda key: {'kind': 'extrude', 'name': key, 'key': key, 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}}
        self.assertEqual(client.check_plan(dict(plan(), format=3, steps=[step], brought=['Thread: a thread']))['brought'], ['Thread: a thread'])
        c, app, read = Component(), App(), []
        inside = types.SimpleNamespace(bRepBodies=Coll([types.SimpleNamespace(isSolid=True), types.SimpleNamespace(isSolid=False)]), allOccurrences=Coll())
        occ = mock.MagicMock(component=inside)
        app.importManager = types.SimpleNamespace(createSTEPImportOptions=lambda f: f, importToTarget2=lambda f, to: (read.append((open(f, 'rb').read(), to)), Coll([occ]))[1])
        fusion.TemporaryBRepManager.get = lambda: types.SimpleNamespace(copy=lambda b: ('copy of', b))
        new = mock.MagicMock(isValid=True)
        base = c.features.baseFeatures.add.return_value
        base.bodies = Coll([new])
        c.bRepBodies = mock.MagicMock()
        removed = []
        c.features.removeFeatures.add = removed.append
        cut = {'kind': 'boolean', 'name': 'cut', 'op': 'cut', 'body': 'b1', 'tools': ['b3']}
        missed = runner.build_steps(app, c, [sk, post('b1'), post('b2'), step, post('b3'), cut], [])
        self.assertEqual(missed, [])
        self.assertEqual(read, [(b'ISO-10303-21;', c)])
        occ.deleteMe.assert_called_once()
        c.bRepBodies.add.assert_called_once_with(('copy of', inside.bRepBodies[0]), base)
        self.assertEqual(len(removed), 2, 'the body before it, and one the part no longer had')
        self.assertIs(c.combines[0].target, new)
        # No solid in it: named, and the bodies before it stay.
        occ.component = types.SimpleNamespace(bRepBodies=Coll(), allOccurrences=Coll())
        self.assertEqual(runner.build_steps(app, c, [sk, post('b1'), step], []), ['Thread: Fusion found no solid in its STEP'])
        self.assertEqual(len(removed), 2)

    def test_a_plane_whose_normal_runs_the_other_way_still_ends_up_where_the_sketch_is(self):
        for sign in (1, -1):
            c = Component(xz_sign=sign)
            made = runner.plane_for(c, [0, 25, 0], [0, 1, 0])
            self.assertAlmostEqual(made.at, 2.5)
            self.assertEqual([p.deleted for p in c.planes], [False] if sign > 0 else [True, False])
        self.assertIsNone(runner.plane_for(Component(), [0, 0, 0], [0, 0.7, 0.7]))

    def test_a_gear_s_outline_is_drawn_at_every_tooth(self):
        spline = {'kind': 'spline', 'poles': [[10, 0], [11, 0], [12, 0], [13, 0], [14, 0], [15, 0], [16, 0]]}
        sk = {'kind': 'sketch', 'name': 's', 'origin': [1, 2, 0], 'normal': [0, 0, 1], 'u': [1, 0, 0], 'v': [0, 1, 0], 'pieces': [], 'teeth': {'n': 4, 'tooth': [spline, {'kind': 'arc', 'a': [16, 0], 'm': [16, 1], 'b': [16, 2]}, {'kind': 'line', 'a': [16, 2], 'b': [0, 10]}]}}
        c = Component()
        asked = []
        with mock.patch.object(core.NurbsCurve3D, 'createNonRational', lambda poles, degree, knots, periodic: asked.append((poles, degree, knots, periodic))):
            self.assertEqual(self.build(c, [sk]), [])
        self.assertEqual(len(asked), 4)
        self.assertEqual(asked[0][1:], (3, [0.0] * 4 + [1.0] * 3 + [2.0] * 4, False))
        # The second tooth a quarter turn on, about the gear's middle, in cm.
        self.assertAlmostEqual(asked[1][0][0].x, 0.1)
        self.assertAlmostEqual(asked[1][0][0].y, 1.2)
        curves = c.made[0][1].sketchCurves
        self.assertEqual([curves.sketchFixedSplines.addByNurbsCurve.call_count, curves.sketchArcs.addByThreePoints.call_count, curves.sketchLines.addByTwoPoints.call_count], [4, 4, 4])

    def test_an_extrude_along_the_frame_s_normal_whichever_way_the_sketch_faces(self):
        step = {'kind': 'extrude', 'name': 'e', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 1, 'to': 5, 'exprs': {}}
        for sign, start, length in ((1, 0.1, 0.4), (-1, -0.5, 0.4)):
            c = Component(xz_sign=sign)
            sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 1, 0], 'pieces': []}
            fusion.OffsetStartDefinition.create = fusion.DistanceExtentDefinition.create = lambda v: v
            self.assertEqual(self.build(c, [sk, step]), [])
            x = c.extrudes[0]
            self.assertAlmostEqual(x.startExtent.v, start)
            self.assertAlmostEqual(x.setOneSideExtent.call_args[0][0].v, length)

    def test_the_extent_is_bound_to_the_parameters_that_drive_it(self):
        def got(flip, **kw):
            start, length = runner.offsets(dict({'from': 0, 'to': 5, 'exprs': {}}, **kw), flip, ['h', 'd'])
            return (start and start.v, length.v)
        self.assertEqual(got(False, exprs={'to': 'h'}), (None, 'h'))
        self.assertEqual(got(True, exprs={'to': 'h'}), ('-(h)', 'h'))
        self.assertEqual(got(False, **{'from': -4, 'to': 0, 'exprs': {'from': '-d'}}), ('-(d)', '(0 mm) - (-(d))'.replace('(0 mm)', '((0 mm))')))
        self.assertEqual(got(False, **{'from': 1, 'to': 5}), (0.1, 0.4))
        self.assertEqual(got(False, exprs={'to': 'sin(h)'}), (None, 0.5), 'what Fusion could not take: the number')
        self.assertEqual(runner.plain(1e-7), '0.0000001')

    def test_an_extrude_up_to_a_body_or_from_one_is_fusion_s_own_to_object(self):
        # SCANRULER-0.15.md SR5: from the typed end to the body, the way it lies — read off its box where not given.
        fusion.OffsetStartDefinition.create = lambda v: v
        fusion.ToEntityExtentDefinition.create = lambda body, chained: ('to', body, chained)
        d = fusion.ExtentDirections
        for sign, k in ((1, 2), (-1, 1)):
            n = [1 if i == k else 0 for i in range(3)]
            at = lambda mm: [mm if i == k else 0 for i in range(3)]  # noqa: E731
            sk = {'kind': 'sketch', 'name': 's', 'origin': at(10), 'normal': n, 'pieces': []}
            base = {'kind': 'extrude', 'name': 'base', 'key': 'b2', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': -10, 'to': -8, 'exprs': {}}
            up = {'kind': 'toBody', 'body': 'b2', 'at': 1, 'start': at(11), 'dir': n, 'toward': 0, 'ways': 1}
            post = {'kind': 'extrude', 'name': 'post', 'key': 'b4', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'exprs': {}, 'upTo': up}
            boss = dict(post, name='boss', op='join', target='b2', upTo=dict(up, kind='fromBody', at=4, start=at(14), toward=-1, ways=-1, expr='lift'))
            c = Component(xz_sign=sign)
            made, outs = c._extrude, []

            def extrude(inp):
                outs.append(made(inp))
                for b in outs[-1].bodies:  # 0 to 2 mm along the normal, in cm
                    b.boundingBox = types.SimpleNamespace(minPoint=Pt(0, 0, 0), maxPoint=Pt(*[0.2 if i == k else 1 for i in range(3)]))
                return outs[-1]
            c.features.extrudeFeatures.add = extrude
            self.assertEqual(runner.build_steps(App(), c, [sk, base, post, boss], ['lift']), [])
            body = outs[0].bodies[0]
            # The sketch's own normal runs against the frame's (sign -1): the start and the way turned round with it.
            _, p, b = c.extrudes
            self.assertAlmostEqual(p.startExtent.v, sign * 0.1)
            self.assertEqual(p.setOneSideExtent.call_args[0], (('to', body, False), d.NegativeExtentDirection if sign > 0 else d.PositiveExtentDirection))
            self.assertEqual(b.startExtent.v, 'lift' if sign > 0 else '-(lift)')
            self.assertEqual(b.setOneSideExtent.call_args[0], (('to', body, False), d.NegativeExtentDirection if sign > 0 else d.PositiveExtentDirection))
            self.assertEqual(b.participantBodies, [body])
        # A body Fusion holds in two pieces is no one entity to reach to.
        c = Component()
        c.regions = 2
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 10], 'normal': [0, 0, 1], 'pieces': []}
        base = {'kind': 'extrude', 'name': 'base', 'key': 'b2', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': -10, 'to': -8, 'exprs': {}}
        post = {'kind': 'extrude', 'name': 'post', 'key': 'b4', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'exprs': {}, 'upTo': {'kind': 'toBody', 'body': 'b2', 'at': 0, 'start': [0, 0, 10], 'dir': [0, 0, 1], 'toward': -1, 'ways': 1}}
        self.assertEqual(runner.build_steps(App(), c, [sk, base, post], []), ['post: the body it reaches to is 2 bodies in Fusion'])

    def test_the_profiles_of_a_solid(self):
        def kept(*profs):
            return [p.box for p in runner.solid_profiles(types.SimpleNamespace(profiles=Coll(profs)))]
        ring, disc, island = profile((0, 0, 10, 10), (2, 2, 8, 8)), profile((2, 2, 8, 8), (4, 4, 6, 6)), profile((4, 4, 6, 6))
        self.assertEqual(kept(ring, disc, island), [ring.box, island.box])
        # A plate and a round end drawn over each other: three pieces side by side, one within another's box, none in a hole.
        a, b, c = profile((-24, -12, 11, 12)), profile((0, -12, 11, 12)), profile((11, -12, 23, 12))
        self.assertEqual(kept(a, b, c), [a.box, b.box, c.box])

    def test_a_tool_of_several_bodies_cuts_with_them_all(self):
        c = Component()
        c.regions = 4
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
        ex = {'kind': 'extrude', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}, 'sketch': 's'}
        steps = [sk, dict(ex, name='plate', key='b1')]
        orig = c._sketch

        def sketch(plane):
            s = orig(plane)
            c.regions = 4
            return s
        c.regions = 1
        c.sketches = types.SimpleNamespace(add=sketch)
        steps += [dict(sk, name='t'), dict(ex, name='tools', key='b2', sketch='t'), {'kind': 'boolean', 'name': 'cut', 'op': 'cut', 'body': 'b1', 'tools': ['b2']}]
        self.assertEqual(self.build(c, steps), [])
        (x,) = c.combines
        self.assertEqual((len(x.tools), x.isKeepToolBodies, x.target.name), (4, False, 'cut'))

    def test_a_sketch_has_its_relations_and_its_sizes_and_the_rest_is_held(self):
        class Point:
            def __init__(self, x, y):
                self.geometry, self.isFullyConstrained = Pt(x, y, 0), False

        class Curve(types.SimpleNamespace):
            isConstruction = isFullyConstrained = False

        class Rules:
            """Keeps what was asked, refuses a tangent."""
            def __init__(self):
                self.asked = []

            def __getattr__(self, name):
                def add(*on):
                    if name == 'addTangent':
                        raise RuntimeError('no')
                    self.asked.append((name,) + on)
                    return types.SimpleNamespace(parameter=types.SimpleNamespace(expression=None), on=on)
                return add

        class Sketch(types.SimpleNamespace):
            isFullyConstrained = False

        line = lambda p, q: Curve(startSketchPoint=Point(*p), endSketchPoint=Point(*q))
        curves = types.SimpleNamespace(sketchLines=types.SimpleNamespace(addByTwoPoints=lambda p, q: line((0, 0), (1, 0))))
        rules, sizes = Rules(), Rules()
        # Fusion's own sheet is turned by a quarter from the part's: what is level there stands here.
        sk = Sketch(geometricConstraints=rules, sketchDimensions=sizes, xDirection=Pt(0, 1, 0), yDirection=Pt(1, 0, 0), originPoint=Point(0, 0), sketchCurves=curves)
        made = [line((0, 0), (4, 0)), line((4, 0), (4, 2)), Curve(centerSketchPoint=Point(1, 1), radius=0.3)]
        s = {'name': 'S', 'origin': [0, 0, 0], 'u': [1, 0, 0], 'v': [0, 1, 0], 'helpers': [], 'pieces': [{'kind': 'line', 'a': [0, 0, 0], 'b': [40, 0, 0]}, {'kind': 'line', 'a': [40, 0, 0], 'b': [40, 20, 0]}, {'kind': 'circle', 'c': [10, 10, 0], 'r': 3}],
             'ties': [{'kind': 'coincident', 'on': [[0, 'b'], [1, 'a']]}, {'kind': 'horizontal', 'on': [[0, '']]}, {'kind': 'length', 'on': [[0, '']], 'value': 40, 'expr': 'w * 2'}, {'kind': 'tangent', 'on': [[1, ''], [2, '']]}, {'kind': 'diameter', 'on': [[2, '']], 'value': 6}, {'kind': 'apart', 'on': [[2, 'c'], [-1, 'u']], 'value': 10}]}
        missed = runner.tie_sketch(sk, s, made, [], lambda p: Pt(p[0] / 10, p[1] / 10, p[2] / 10), {'w'})
        self.assertEqual(missed, ['S: a tangent refused in its sketch, its pieces held where they lie'])
        self.assertEqual(rules.asked[0], ('addCoincident', made[0].endSketchPoint, made[1].startSketchPoint))
        self.assertEqual(rules.asked[1], ('addVertical', made[0]))
        self.assertEqual([a[0] for a in sizes.asked[:3]], ['addDistanceDimension', 'addDiameterDimension', 'addOffsetDimension'])
        # The circle's centre, free still, is held from the sketch's zero both ways.
        self.assertIn(made[2].centerSketchPoint, [a[2] for a in sizes.asked if a[0] == 'addDistanceDimension' and a[1] is sk.originPoint])

    def test_a_sketch_on_a_face_stands_on_it_and_one_a_parameter_places_follows_it(self):
        comp = Component()
        comp.constructionPlanes.add = lambda inp: types.SimpleNamespace(geometry=types.SimpleNamespace(origin=Pt(0, 0, 1.0 if inp.base == 'top' else 0.5), normal=Pt(0, 0, 1)), base=inp.base, off=inp.off, deleteMe=lambda: None)
        core.SurfaceTypes.PlaneSurfaceType = 'flat'
        face = lambda z, n: types.SimpleNamespace(geometry=types.SimpleNamespace(surfaceType='flat', origin=Pt(0, 0, z), normal=Pt(0, 0, n)), z=z)
        faces = Coll([face(0, -1), face(1.0, 1)])
        body = types.SimpleNamespace(isValid=True, faces=faces)
        app = types.SimpleNamespace(measureMinimumDistance=lambda f, p: types.SimpleNamespace(value=abs(f.z - p.z)))
        seen = []
        real = runner.plane_off
        with mock.patch.object(runner, 'plane_off', side_effect=lambda root, base, *a: seen.append((base, a)) or 'plane'):
            got = runner.stood_on(comp, {'face': 'b1', 'at': [0, 0, 10], 'normal': [0, 0, 1], 'offset': 0}, [0, 0, 10], [0, 0, 1], [5, 5, 10], {'b1': [body]}, {}, app, None)
        self.assertEqual((got, seen[0][0]), ('plane', faces[1]))
        made = real(comp, comp.xYConstructionPlane, 5, [0, 0, 5], 'h')
        self.assertEqual((made.base, made.off), (comp.xYConstructionPlane, 'h'))

    def test_a_tool_that_is_kept_is_there_for_the_next(self):
        c = Component()
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
        ex = {'kind': 'extrude', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}, 'sketch': 's'}
        copy = mock.MagicMock(isValid=True)
        c.features.copyPasteBodies.add = lambda b: types.SimpleNamespace(bodies=Coll([copy]), name='')
        steps = [sk, dict(ex, name='shell', key='b1'), dict(ex, name='r1', key='b2'), dict(ex, name='r2', key='b3'), {'kind': 'copy', 'name': 'middle', 'key': 'b4', 'body': 'b1'}]
        steps += [{'kind': 'boolean', 'name': 'r1 cut', 'op': 'intersect', 'body': 'b2', 'tools': ['b4'], 'keep': True}, {'kind': 'boolean', 'name': 'r2 cut', 'op': 'intersect', 'body': 'b3', 'tools': ['b4']}]
        self.assertEqual(self.build(c, steps), [])
        self.assertEqual([(x.tools, x.isKeepToolBodies) for x in c.combines], [([copy], True), ([copy], False)])

    def test_a_half_is_mirrored_into_one_body(self):
        c = Component()
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
        ex = {'kind': 'extrude', 'name': 'e', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}}
        given = []
        c.features.mirrorFeatures.createInput = lambda col, plane: given.append((list(col), plane.k)) or types.SimpleNamespace(isCombine=False)
        c.features.mirrorFeatures.add = lambda inp: given.append(inp.isCombine) or types.SimpleNamespace(bodies=Coll([given[0][0][0]]), name='')
        mirror = {'kind': 'mirror', 'name': 'm', 'body': 'b1', 'key': None, 'at': [-0.2, 0, 0], 'normal': [1, 0, 0]}
        self.assertEqual(self.build(c, [sk, ex, mirror]), [])
        self.assertEqual((given[0][1], given[1]), (0, True))
        self.assertAlmostEqual(c.planes[-1].at, -0.02)

    def test_the_piece_past_the_surface_is_taken_away(self):
        for away, lows, highs, gone in ((1, (0, 1.6), (1.6, 2.1), 1), (-1, (0, 1.6), (1.6, 2.1), 0)):
            c = Component()
            sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
            ex = {'kind': 'extrude', 'name': 'e', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}}

            def piece(lo, hi):
                b = mock.MagicMock(isValid=True)
                b.boundingBox.minPoint.asArray = lambda: (0, 0, lo)
                b.boundingBox.maxPoint.asArray = lambda: (0, 0, hi)
                return b
            pieces = [piece(lo, hi) for lo, hi in zip(lows, highs)]
            c.features.splitBodyFeatures.add = lambda inp: types.SimpleNamespace(bodies=Coll(pieces), name='')
            with mock.patch.object(runner, 'sheet_body', lambda root, s: 'sheet'):
                trim = {'kind': 'trim', 'name': 't', 'body': 'b1', 'away': away, 'surface': {'axis': 2}}
                self.assertEqual(self.build(c, [sk, ex, trim]), [])
            self.assertEqual([x.args[0] for x in c.features.removeFeatures.add.call_args_list], [pieces[gone], 'sheet'])

    def test_a_draft_that_leans_the_wrong_way_is_turned_round(self):
        for leans, tried in ((1, ['1 deg']), (-1, ['1 deg', '-1 deg'])):
            c = Component()
            given = []
            face = mock.MagicMock()
            face.geometry.surfaceType = fusion_plane = object()
            sys.modules['adsk.core'].SurfaceTypes.PlaneSurfaceType = fusion_plane
            made = []

            def add(inp, leans=leans):
                # The stand-in leans a face the way its angle says, times leans.
                way = leans * (1 if given[-1][0] != '-' else -1)
                face.evaluator.getNormalAtPoint = lambda p: (True, Pt(0.9998, 0, 0.0175 * way))
                made.append(mock.MagicMock(faces=Coll([face])))
                return made[-1]
            c.features.draftFeatures.createInput = lambda faces, plane, chain: types.SimpleNamespace(setSingleAngle=lambda sym, v: given.append(v.v))
            c.features.draftFeatures.add = add
            c.features.shellFeatures.createInput = lambda faces, chain: types.SimpleNamespace(faces=faces)
            sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
            ex = {'kind': 'extrude', 'name': 'e', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}}
            draft = {'kind': 'draft', 'name': 'd', 'body': 'b1', 'at': [0, 0, 0], 'normal': [0, 0, 1], 'groups': [{'points': [[5, 0, 2]], 'deg': 1}]}
            shell = {'kind': 'shell', 'name': 'h', 'body': 'b1', 'points': [[0, 0, 0]], 'thickness': 1.6, 'expr': None}
            self.assertEqual(self.build(c, [sk, ex, draft, shell]), [])
            self.assertEqual(given, tried)
            self.assertEqual([m.deleteMe.called for m in made], [False] if leans > 0 else [True, False])
            self.assertAlmostEqual(c.features.shellFeatures.add.call_args[0][0].insideThickness.v, 0.16)

    def test_a_revolve_reads_its_profiles_after_its_axis_is_drawn(self):
        c = Component()
        seen = []
        orig = c._sketch

        def sketch(plane):
            s = orig(plane)
            first = s.profiles
            s.sketchCurves.sketchLines.addByTwoPoints = lambda a, b: setattr(s, 'profiles', Coll(list(first))) or mock.MagicMock()
            seen.append(s)
            return s
        c.sketches = types.SimpleNamespace(add=sketch)
        sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
        before = []
        c.features.revolveFeatures.createInput = lambda profs, axis, op: before.append(profs) or mock.MagicMock()
        c.features.revolveFeatures.add = lambda inp: types.SimpleNamespace(bodies=Coll([mock.MagicMock(isValid=True)]), name='')
        real = runner.solid_profiles
        with mock.patch.object(runner, 'solid_profiles', lambda s: (s.profiles, real(s))[0]):
            self.assertEqual(self.build(c, [sk, {'kind': 'revolve', 'name': 'r', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'at': [0, 0, 0], 'dir': [0, 1, 0], 'angle': 360}]), [])
        self.assertIs(before[0], seen[0].profiles)

    def test_edges_are_measured_in_the_occurrence_the_part_stands_in(self):
        occ, edge = mock.MagicMock(), mock.MagicMock()
        seen = []
        m = types.SimpleNamespace(measureMinimumDistance=lambda a, b: seen.append(a) or types.SimpleNamespace(value=0.5))
        self.assertEqual(runner.distance(edge, [0, 0, 0], m, occ), 0.5)
        self.assertIs(seen[0], edge.createForAssemblyContext(occ))

        # Where Fusion will not measure it: by the edge's own curve.
        def no(a, b):
            raise RuntimeError('3 : invalid argument geometryOne')
        edge.evaluator.getParameterAtPoint = lambda p: (True, 0.5)
        edge.evaluator.getPointAtParameter = lambda u: (True, Pt(0, 0, 2))
        self.assertEqual(runner.distance(edge, [0, 0, 0], types.SimpleNamespace(measureMinimumDistance=no), occ), 2)

    def test_a_round_that_runs_has_its_radii_from_the_edge_s_own_start(self):
        for turned in (False, True):
            c = Component()
            edge = mock.MagicMock()
            ends = [Pt(-3.5, 0, 1), Pt(3.5, 0, 1)]
            edge.startVertex.geometry, edge.endVertex.geometry = ends[::-1] if turned else ends
            body = mock.MagicMock(isValid=True)
            body.edges = Coll([edge])
            c.features.extrudeFeatures.add = lambda inp: types.SimpleNamespace(bodies=Coll([body]), name='')
            sk = {'kind': 'sketch', 'name': 's', 'origin': [0, 0, 0], 'normal': [0, 0, 1], 'pieces': []}
            x = {'kind': 'extrude', 'name': 'e', 'key': 'b1', 'sketch': 's', 'op': 'new', 'target': None, 'symmetric': False, 'from': 0, 'to': 5, 'exprs': {}}
            run = {'kind': 'fillet', 'name': 'Round R2–R6', 'body': 'b1', 'points': [], 'runs': [{'at': [0, 0, 10], 'from': [-35, 0, 10], 'to': [35, 0, 10], 'r': [2, 6], 'exprs': [None, None]}]}
            self.assertEqual(self.build(c, [sk, x, run]), [])
            edges, start, end, at, radii = c.features.filletFeatures.createInput().edgeSetInputs.addVariableRadiusEdgeSet.call_args[0]
            self.assertIs(edges[0], edge)
            self.assertEqual([round(start.v, 6), round(end.v, 6)], [0.6, 0.2] if turned else [0.2, 0.6])
            self.assertEqual((at, radii), ([], []))

    def test_what_cannot_be_built_is_named_and_the_rest_kept(self):
        p = plan()
        c = Component()
        missed = self.build(c, [{'kind': 'gear', 'name': 'Gear 1'}, {'kind': 'hole', 'name': 'H', 'body': 'nope', 'r': 1}] + p['steps'])
        self.assertEqual(len(missed), 2)
        self.assertEqual(missed[1], 'H: the body it works on was not built')
        self.assertIn('Gear 1: a step this add-in does not know (gear)', missed[0])
        self.assertEqual(len(c.extrudes), 3)

    def test_the_part_s_own_script_runs_the_same_steps(self):
        with open(SCRIPT, encoding='utf-8') as f:
            src = f.read()
        app, c, params = App(), Component(), Params()
        design = types.SimpleNamespace(rootComponent=c, userParameters=params, fusionUnitsManager=mock.MagicMock())
        core.Application.get = lambda: app
        fusion.Design.cast = lambda x: design
        env = {'__name__': 'script'}
        exec(compile(src, SCRIPT, 'exec'), env)
        env['run'](None)
        said = app.userInterface.messageBox.call_args[0][0]
        self.assertTrue(said.endswith(': built from its feature tree.'), said)
        self.assertEqual(len(c.extrudes), 3)
        self.assertEqual(len(params.given), len(plan()['parameters']))


# ---- The add-in itself, with the stand-in

class Occurrence:
    isValid = True

    @property
    def transform2(self):
        return self.at

    @transform2.setter
    def transform2(self, at):
        if not self.isGroundToParent and not self.isGrounded:  # As Fusion: a grounded one stays.
            self.at = at

    def __init__(self, comp, at, home):
        self.component, self.at, self.home, self.assemblyContext, self.isReferencedComponent = comp, at, home, None, False
        self.isGroundToParent, self.isGrounded = True, False

    def deleteMe(self):
        self.home.remove(self)


class Design:
    """A design holding components, their stamps and user parameters, as the add-in uses them."""

    def __init__(self):
        self.designType = fusion.DesignTypes.ParametricDesignType
        self.occs, self.params = [], {}
        self.snapshots = mock.MagicMock(hasPendingSnapshot=True)
        self.rootComponent = types.SimpleNamespace(
            occurrences=types.SimpleNamespace(addNewComponent=self._new, addExistingComponent=self._existing),
            allOccurrencesByComponent=lambda c: Coll([o for o in self.occs if o.component is c]),
        )
        self.userParameters = types.SimpleNamespace(add=self._param, itemByName=self.params.get)

    @property
    def allParameters(self):
        return Coll(self.params.values())

    def _param(self, name, value, unit, comment):
        design = self

        class P:
            def deleteMe(self):
                del design.params[self._n]

            @property
            def name(self):
                return self._n

            @name.setter
            def name(self, n):
                del design.params[self._n]
                self._n = n
                design.params[n] = self

        p = P()
        p._n = name
        self.params[name] = p
        return p

    def _new(self, at):
        c = Component()
        store = {}
        c.attributes = types.SimpleNamespace(add=lambda g, n, v: store.__setitem__((g, n), v), itemByName=lambda g, n: types.SimpleNamespace(value=store[(g, n)], deleteMe=lambda: store.pop((g, n))))
        c.store = store
        return self._existing(c, at)

    def _existing(self, c, at):
        o = Occurrence(c, at, self.occs)
        self.occs.append(o)
        return o

    def findAttributes(self, group, name):
        seen = []
        for o in self.occs:
            if o.component not in seen:
                seen.append(o.component)
        return [types.SimpleNamespace(parent=c, value=c.store[(group, name)]) for c in seen if (group, name) in c.store]


class AddIn(unittest.TestCase):
    def setUp(self):
        core.Application.get = lambda: App()
        fusion.Component.cast = lambda x: x
        sys.modules.pop('Scan2CAD.Scan2CAD', None)
        from importlib import import_module
        self.m = import_module('Scan2CAD.Scan2CAD')
        self.design = Design()
        self.plan = client.check_plan(plan())

    def test_a_part_is_built_in_a_component_of_its_own_and_stamped(self):
        comp, missed = self.m.build_part(self.design, 'j1', self.plan)
        self.assertEqual(missed, [])
        self.assertEqual(comp.name, self.plan['name'])
        (c, s), = self.m.stamped(self.design)
        self.assertIs(c, comp)
        self.assertEqual((s['id'], s['rev']), ('j1', self.plan['rev']))
        self.assertEqual(set(s['parameters']), set(self.design.params))

    def test_updated_where_it_stood_under_its_own_parameter_names(self):
        old, _ = self.m.build_part(self.design, 'j1', self.plan)
        self.design.occs[0].transform2 = 'nowhere'
        self.design.occs[0].isGroundToParent = False
        self.design.occs[0].transform2 = 'A'
        self.design._existing(old, 'B')
        names = set(self.design.params)
        (c, s), = self.m.stamped(self.design)
        missed = self.m.rebuild(self.design, c, s, dict(self.plan, rev='new'))
        self.assertEqual(missed, [])
        self.assertEqual([o.transform2 for o in self.design.occs], ['A', 'B'])
        self.assertEqual([o.isGroundToParent for o in self.design.occs], [False, True])
        self.design.snapshots.add.assert_called_once()
        self.assertTrue(all(o.component is not old for o in self.design.occs))
        self.assertEqual(set(self.design.params), names)
        (_, s2), = self.m.stamped(self.design)
        self.assertEqual(s2['rev'], 'new')
        self.assertEqual(s2['parameters'], {n: n for n in names})

    def test_a_component_that_stands_nowhere_is_not_a_part_of_the_design(self):
        comp, _ = self.m.build_part(self.design, 'j1', self.plan)
        gone = types.SimpleNamespace(parent=comp, value=client.stamp('j1', self.plan, {}))
        self.design.occs.clear()
        self.design.findAttributes = lambda g, n: [gone]
        self.assertEqual(self.m.stamped(self.design), [])

    def test_a_second_of_the_same_part_beside_it(self):
        self.m.build_part(self.design, 'j1', self.plan)
        self.m.build_part(self.design, 'j1', self.plan)
        self.assertEqual(len(self.design.occs), 2)
        self.assertEqual(len(self.design.params), 2 * len(self.plan['parameters']))

    def test_a_part_inside_another_component_is_left_alone(self):
        comp, _ = self.m.build_part(self.design, 'j1', self.plan)
        self.design.occs[0].assemblyContext = object()
        with self.assertRaisesRegex(client.ScanError, 'inside another component'):
            self.m.rebuild(self.design, comp, self.m.stamped(self.design)[0][1], self.plan)
        self.assertEqual(len(self.design.occs), 1)

    def test_a_design_that_takes_no_component_says_so(self):
        def no(at):
            raise RuntimeError('part design')
        self.design.rootComponent.occurrences.addNewComponent = no
        with self.assertRaisesRegex(client.ScanError, 'takes no component'):
            self.m.build_part(self.design, 'j1', self.plan)
        self.assertEqual(self.design.params, {}, 'no parameters left behind')

    def test_a_part_linked_from_another_design_is_left_alone(self):
        comp, _ = self.m.build_part(self.design, 'j1', self.plan)
        self.design.occs[0].isReferencedComponent = True
        with self.assertRaisesRegex(client.ScanError, 'linked here'):
            self.m.rebuild(self.design, comp, self.m.stamped(self.design)[0][1], self.plan)

    def test_the_build_dialog_lists_the_parts_and_builds_the_chosen_one(self):
        m = self.m
        parts = [{'id': 'j1', 'name': 'One', 'rev': 'a', 'finished': '2026-11-23T10:00'}, {'id': 'j2', 'name': 'Two', 'rev': 'b', 'finished': '2026-11-22T10:00', 'steps': 9}]
        fusion.Design.cast = lambda x: self.design
        asked = []
        items = {}
        lines = []

        class Inputs:
            def addTextBoxCommandInput(self, i, *a):
                items[i] = types.SimpleNamespace(text='')
                return items[i]

            def addDropDownCommandInput(self, i, *a):
                items[i] = types.SimpleNamespace(listItems=types.SimpleNamespace(add=lambda text, on: lines.append((text, on))), selectedItem=types.SimpleNamespace(index=1), id='part', commandInputs=self)
                return items[i]

            def addBoolValueInput(self, i, n, box, folder, v):
                items[i] = types.SimpleNamespace(value=v)

            def itemById(self, i):
                return items[i]

        cmd = types.SimpleNamespace(commandInputs=Inputs(), execute=mock.MagicMock(), inputChanged=mock.MagicMock())
        args = types.SimpleNamespace(command=cmd, executeFailed=False)
        with mock.patch.object(client, 'read_control', lambda f: {}), mock.patch.object(client, 'parts', lambda c: parts), mock.patch.object(client, 'plan', lambda c, i: asked.append(i) or self.plan):
            m.build_created(args)
            self.assertEqual([(t.split()[0], on) for t, on in lines], [('One', True), ('Two', False)])
            m.build_changed(types.SimpleNamespace(input=items['part']))
            self.assertEqual(items['about'].text, '9 steps of its feature tree.')
            m.build_execute(args)
            self.assertEqual((asked, len(self.design.occs)), (['j2'], 1))
            m.build_execute(args)
            self.assertEqual(len(self.design.occs), 1, 'in place of the one here')
            items['replace'].value = False
            m.build_execute(args)
            self.assertEqual(len(self.design.occs), 2)

        # The app not running: said in the dialog, nothing to build.
        def down(f):
            raise client.ScanError(client.NOT_RUNNING)
        with mock.patch.object(client, 'read_control', down):
            m.build_created(args)
            self.assertEqual(items['why'].text, client.NOT_RUNNING)

    def test_update_asks_then_builds_the_changed_ones_again(self):
        m = self.m
        fusion.Design.cast = lambda x: self.design
        m.build_part(self.design, 'j1', self.plan)
        m.build_part(self.design, 'j2', self.plan)
        args = types.SimpleNamespace(executeFailed=False)
        now = [{'id': 'j1', 'name': 'One', 'rev': 'new'}]
        with mock.patch.object(client, 'read_control', lambda f: {}), mock.patch.object(client, 'parts', lambda c: now), mock.patch.object(client, 'plan', lambda c, i: dict(self.plan, rev='new')):
            m.ui.messageBox.return_value = core.DialogResults.DialogNo
            m.update_execute(args)
            self.assertIn('No longer in Scan2CAD Local', m.ui.messageBox.call_args[0][0])
            self.assertEqual([s['rev'] for _, s in m.stamped(self.design)], [self.plan['rev']] * 2)
            m.ui.messageBox.return_value = core.DialogResults.DialogYes
            m.update_execute(args)
            self.assertEqual({s['id']: s['rev'] for _, s in m.stamped(self.design)}, {'j1': 'new', 'j2': self.plan['rev']})
            m.update_execute(args)
            self.assertTrue(m.ui.messageBox.call_args[0][0].startswith('Every part here is as Scan2CAD Local has it.'))

    def test_a_command_that_fails_is_said_and_its_transaction_dropped(self):
        def boom(a):
            raise client.ScanError('in words')
        args = types.SimpleNamespace(executeFailed=False)
        self.m.guarded(boom)(None, args)
        self.assertTrue(args.executeFailed)
        self.assertEqual(self.m.ui.messageBox.call_args[0][0], 'in words')

    def test_starts_and_stops(self):
        self.m.run(None)
        self.assertFalse(self.m.ui.messageBox.called, self.m.ui.messageBox.call_args)
        self.assertEqual(len(self.m.handlers), 2)
        self.m.stop(None)
        self.assertEqual(self.m.handlers, [])


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]] + sys.argv[3:])
