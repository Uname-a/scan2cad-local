# SPDX-License-Identifier: AGPL-3.0-only
# Talking to Scan2CAD Local on this computer, and what can be decided without
# Fusion: nothing here imports adsk, so it is tested outside Fusion
# (server/test/fusion_addin_test.py).
#
# The app writes control.json in its own folder for each launch: its address
# on 127.0.0.1 and the token its API asks for, readable by the user alone and
# removed when the app closes. The scan2cad command finds the app the same way.
#
# What comes back is data (a part's steps as numbers and names), never code:
# the steps are run by runner.py beside this file.

import http.client
import json
import math
import os
import re
import stat
import sys
import urllib.parse

# The plan's formats this takes (server/src/fusionaddin.js): 2 has a gear's outline, 3 a body brought in from a STEP.
FORMATS = (1, 2, 3)
TIMEOUT_S = 6
MAX_BYTES = 64 * 1024 * 1024
# What runner.py builds. Another is refused before anything is built: an update would put a part short of it in the place of a whole one.
STEP_KINDS = ('sketch', 'extrude', 'revolve', 'boolean', 'mirror', 'trim', 'copy', 'draft', 'shell', 'fillet', 'chamfer', 'hole', 'body')


class ScanError(Exception):
    """What went wrong, in words to show."""


NOT_RUNNING = 'Scan2CAD Local is not running. Start it, then try again.'


def control_path(env=None, platform=None, home=None):
    """Where the running app says how to reach it (server/bin/scan2cad.mjs controlFile)."""
    env = os.environ if env is None else env
    platform = sys.platform if platform is None else platform
    home = os.path.expanduser('~') if home is None else home
    if env.get('SCANLOCAL_USER_DATA'):
        return os.path.join(env['SCANLOCAL_USER_DATA'], 'control.json')
    if platform == 'win32':
        base = env.get('APPDATA') or os.path.join(home, 'AppData', 'Roaming')
    elif platform == 'darwin':
        base = os.path.join(home, 'Library', 'Application Support')
    else:
        base = env.get('XDG_CONFIG_HOME') or os.path.join(home, '.config')
    return os.path.join(base, 'Scan2CAD Local', 'control.json')


def read_control(file):
    """{ host, port, token } of the running app, or ScanError. Never an address off this computer."""
    try:
        with open(file, 'r', encoding='utf-8') as f:
            if os.name == 'posix':
                st = os.fstat(f.fileno())
                if st.st_uid != os.getuid() or stat.S_IMODE(st.st_mode) & 0o077:
                    raise ScanError('The file that says how to reach Scan2CAD Local can be read by others on this computer, so it is not used. Close Scan2CAD Local and start it again.')
            c = json.load(f)
    except FileNotFoundError:
        raise ScanError(NOT_RUNNING)
    except (OSError, ValueError) as err:
        raise ScanError('How to reach Scan2CAD Local could not be read: ' + str(err))
    try:
        url = urllib.parse.urlsplit(str(c['url']))
        token = c['token']
        port = url.port
    except (KeyError, TypeError, ValueError):
        raise ScanError('How to reach Scan2CAD Local could not be read. Start it again.')
    if url.scheme != 'http' or url.hostname not in ('127.0.0.1', 'localhost', '::1') or not port or url.username or url.password:
        raise ScanError('Scan2CAD Local is not on this computer: its address is refused.')
    if not isinstance(token, str) or not re.fullmatch(r'[\x21-\x7e]{1,512}', token):
        raise ScanError('How to reach Scan2CAD Local could not be read. Start it again.')
    return {'host': url.hostname, 'port': port, 'token': token}


def get(control, path):
    """One GET of the app's API as JSON. No proxy, no redirect followed: the token goes to the app alone."""
    conn = http.client.HTTPConnection(control['host'], control['port'], timeout=TIMEOUT_S)
    try:
        try:
            conn.request('GET', path, headers={'x-scan2cad-token': control['token'], 'accept': 'application/json'})
            r = conn.getresponse()
            body = r.read(MAX_BYTES + 1)
        except (OSError, http.client.HTTPException):
            raise ScanError(NOT_RUNNING)
    finally:
        conn.close()
    if len(body) > MAX_BYTES:
        raise ScanError('Scan2CAD Local answered with more than can be read here.')
    try:
        answer = json.loads(body.decode('utf-8'))
    except (ValueError, RecursionError):
        answer = None
    if r.status == 401:
        raise ScanError('Scan2CAD Local was started again in between. Try once more.')
    if r.status != 200:
        why = answer.get('error') if isinstance(answer, dict) else None
        if why == 'Unknown API':
            why = 'this Scan2CAD Local is older than the add-in: update it.'
        raise ScanError('Scan2CAD Local: ' + str(why or r.status))
    if not isinstance(answer, dict):
        raise ScanError('Scan2CAD Local answered with something else than expected.')
    return answer


def parts(control):
    """The finished parts that can be built here, newest first: [{ id, name, rev, finished, status, withinT, T, steps, missed }]."""
    out = []
    for p in get(control, '/api/fusion/parts').get('parts') or []:
        if isinstance(p, dict) and isinstance(p.get('id'), str) and isinstance(p.get('name'), str) and isinstance(p.get('rev'), str):
            out.append(p)
    return out


def plan(control, part_id):
    """A part's steps, checked."""
    return check_plan(get(control, '/api/fusion/parts/' + urllib.parse.quote(part_id, safe='')))


def _numbers(v):
    if isinstance(v, bool) or v is None or isinstance(v, str):
        return True
    if isinstance(v, (int, float)):
        return math.isfinite(v)
    if isinstance(v, list):
        return all(_numbers(x) for x in v)
    if isinstance(v, dict):
        return all(_numbers(x) for x in v.values())
    return False


def check_plan(p):
    """The plan as the runner takes it, or ScanError where it cannot be."""
    if p.get('format') not in FORMATS:
        raise ScanError('This add-in and Scan2CAD Local are of different versions: get the add-in again from its Help › Guide.')
    name, rev, steps, missed, params = p.get('name'), p.get('rev'), p.get('steps'), p.get('missed'), p.get('parameters')
    ok = isinstance(name, str) and isinstance(rev, str) and isinstance(steps, list) and isinstance(missed, list) and isinstance(params, list)
    ok = ok and all(isinstance(s, dict) and isinstance(s.get('kind'), str) and isinstance(s.get('name'), str) for s in steps) and _numbers(steps)
    ok = ok and all(isinstance(m, str) for m in missed)
    ok = ok and all(isinstance(q, list) and len(q) == 3 and isinstance(q[0], str) and isinstance(q[1], str) and (q[2] is None or (isinstance(q[2], (int, float)) and _numbers(q[2]))) for q in params)
    if not ok:
        raise ScanError('The part\'s steps could not be read.')
    unknown = sorted({s['kind'] for s in steps} - set(STEP_KINDS))
    if unknown:
        raise ScanError('This part has steps this add-in does not know (' + ', '.join(unknown) + '): get the add-in again from Scan2CAD Local\'s Help › Guide.')
    came = p.get('brought')
    if not isinstance(came, list) or not all(isinstance(m, str) for m in came):
        came = []
    return {'name': name, 'rev': rev, 'steps': steps, 'missed': list(missed), 'brought': came, 'parameters': params}


def free_name(name, taken):
    """name, or name_2, name_3 … where the design has it already."""
    if name not in taken:
        return name
    n = 2
    while name + '_' + str(n) in taken:
        n += 1
    return name + '_' + str(n)


def with_free_names(p, taken):
    """The plan with its parameters under names the design has free, in its expressions too, and { new name: the part's own }."""
    taken = set(taken)
    names = {}
    for q in p['parameters']:
        # Not a name the part itself uses either, under which it would be taken for that one.
        new = free_name(q[0], taken | {r[0] for r in p['parameters'] if r[0] != q[0]})
        names[q[0]] = new
        taken.add(new)
    def renamed(expr):
        return re.sub(r'[A-Za-z_]\w*', lambda m: names.get(m.group(0), m.group(0)), expr) if isinstance(expr, str) else expr
    steps = []
    for s in p['steps']:
        s = dict(s)
        if isinstance(s.get('exprs'), dict):
            s['exprs'] = {k: renamed(v) for k, v in s['exprs'].items()}
        if 'expr' in s:
            s['expr'] = renamed(s['expr'])
        for part in ('upTo', 'stand'):
            if isinstance(s.get(part), dict) and 'expr' in s[part]:
                s[part] = dict(s[part], expr=renamed(s[part]['expr']))
        if isinstance(s.get('ties'), list):
            s['ties'] = [dict(t, expr=renamed(t['expr'])) if isinstance(t, dict) and 'expr' in t else t for t in s['ties']]
        if isinstance(s.get('groups'), list):
            s['groups'] = [dict(g, expr=renamed(g['expr'])) if isinstance(g, dict) and 'expr' in g else g for g in s['groups']]
        steps.append(s)
    params = [[names[n], renamed(e), v] for n, e, v in p['parameters']]
    return dict(p, steps=steps, parameters=params), {v: k for k, v in names.items()}


def stamp(part_id, p, names):
    """What is written on the component: which part it is, which version, and its parameters' names in the design."""
    return json.dumps({'id': part_id, 'rev': p['rev'], 'name': p['name'], 'parameters': names})


def read_stamp(text):
    """A component's stamp, or None."""
    try:
        s = json.loads(text)
    except (TypeError, ValueError):
        return None
    if not isinstance(s, dict) or not isinstance(s.get('id'), str) or not isinstance(s.get('rev'), str):
        return None
    if not isinstance(s.get('parameters'), dict):
        s['parameters'] = {}
    return s


def outdated(stamps, listed):
    """Of the stamps in a design, those whose part has changed in the app, and those the app no longer has."""
    by = {p['id']: p for p in listed}
    changed = [s for s in stamps if s['id'] in by and by[s['id']]['rev'] != s['rev']]
    gone = [s for s in stamps if s['id'] not in by]
    return changed, gone


def label(part, stamps):
    """A part's line in the list: its name, when, and how it stands in this design."""
    here = [s for s in stamps if s['id'] == part['id']]
    said = part['name'] + '  ·  ' + str(part.get('finished') or '')[:16].replace('T', ' ')
    if here:
        said += '  ·  in this design' + (', changed since' if any(s['rev'] != part['rev'] for s in here) else '')
    return said


def labels(listed, stamps):
    """The list's lines, each its own: Fusion tells the chosen one by its place, people by its text."""
    out = []
    for p in listed:
        said = label(p, stamps)
        n = 2
        base = said
        while said in out:
            said = base + ' (' + str(n) + ')'
            n += 1
        out.append(said)
    return out


def details(part):
    """What is known of a part before it is built."""
    L = [str(part.get('steps') or '?') + ' steps of its feature tree.']
    if isinstance(part.get('withinT'), (int, float)) and isinstance(part.get('T'), (int, float)):
        L.append('{:g} % of the scan within ±{:g} mm.'.format(part['withinT'], part['T']))
    if part.get('status') == 'not_done':
        L.append('Its run ended before the part was finished.')
    if part.get('brought'):
        L.append(str(part['brought']) + (' feature comes' if part['brought'] == 1 else ' features come') + ' as the body they made, not as steps to edit.')
    if part.get('missed'):
        L.append(str(part['missed']) + (' feature is' if part['missed'] == 1 else ' features are') + ' not in the steps: the STEP has the part whole.')
    return '\n'.join(L)
