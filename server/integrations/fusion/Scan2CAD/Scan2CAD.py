# SPDX-License-Identifier: AGPL-3.0-only
# Scan2CAD for Fusion (ROADMAP D2): two commands in Utilities › Add-Ins.
#   Build a Scan2CAD part    the finished parts of the running Scan2CAD Local;
#                            the chosen one is built in the open design, as a
#                            component of its own.
#   Update Scan2CAD parts    the parts of this design that have changed in
#                            Scan2CAD Local since, built again in their place.
# Each is one step to undo. Nothing is sent anywhere: the app answers on this
# computer (client.py), and what it answers is run by runner.py.

import os
import traceback

import adsk.core
import adsk.fusion

from . import client, runner

GROUP, NAME = 'Scan2CADLocal', 'part'
WORKSPACE, PANEL = 'FusionSolidEnvironment', 'SolidScriptsAddinsPanel'
BUILD, UPDATE = 'Scan2CADLocal_build', 'Scan2CADLocal_update'
ICONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'resources', '')

app = adsk.core.Application.get()
ui = app.userInterface
handlers = []  # Kept, or Fusion drops them.
listed = []  # The parts the open dialog lists, in its order.


def say(text):
    ui.messageBox(text, 'Scan2CAD Local')


def guarded(handler):
    """A handler whose error is shown, not swallowed: in words where they are known. A command that fails leaves the design as it was."""

    def failed(args, text):
        if hasattr(args, 'executeFailed'):
            args.executeFailed = True  # Its transaction is dropped whole.
        say(text)

    def notify(self, args):
        try:
            handler(args)
        except client.ScanError as err:
            failed(args, str(err))
        except Exception:
            failed(args, 'Failed:\n' + traceback.format_exc())

    return notify


def on(event, base, handler):
    h = type('Handler', (base,), {'notify': guarded(handler)})()
    event.add(h)
    handlers.append(h)


# ---- The design


def open_design():
    design = adsk.fusion.Design.cast(app.activeProduct)
    if not design:
        raise client.ScanError('Open a design first (or a new one), in the Design workspace.')
    if design.designType != adsk.fusion.DesignTypes.ParametricDesignType:
        raise client.ScanError('This design does not capture its history. Turn that on (right-click its name in the browser, Capture Design History), then try again.')
    return design


def stamped(design):
    """[(component, its stamp)] for the parts this add-in built in the design."""
    out = []
    for a in design.findAttributes(GROUP, NAME):
        comp = adsk.fusion.Component.cast(a.parent)
        s = client.read_stamp(a.value) if comp else None
        # One taken out of the design may still be found, standing nowhere in it.
        if s and (comp == design.rootComponent or design.rootComponent.allOccurrencesByComponent(comp).count):
            out.append((comp, s))
    return out


def build_part(design, part_id, plan):
    """The plan built in a new component where the design's origin is: (component, what could not be built)."""
    used = [design.allParameters.item(i).name for i in range(design.allParameters.count)]
    p, own = client.with_free_names(plan, used)
    try:
        occ = design.rootComponent.occurrences.addNewComponent(adsk.core.Matrix3D.create())
    except Exception:
        occ = None
    if not occ:
        raise client.ScanError('This design takes no component (a part design holds one part alone). Open an assembly or a hybrid design, then try again.')
    comp = occ.component
    try:
        comp.name = p['name']
    except Exception:
        pass  # A name the design has already: Fusion's own is kept.
    made, missed = runner.add_parameters(design, p['parameters'])
    missed = list(p['missed']) + missed + runner.build_steps(app, comp, p['steps'], made, occ)
    comp.attributes.add(GROUP, NAME, client.stamp(part_id, p, {n: own[n] for n in made}))
    return comp, missed


def drop_parameters(design, names):
    for n in reversed(list(names)):
        q = design.userParameters.itemByName(n)
        if q:
            try:
                q.deleteMe()
            except Exception:
                pass  # Something else in the design uses it: it stays.


def rebuild(design, comp, s, plan):
    """A part built again where it stood: the new one first, then the old one taken away. What could not be built."""
    occs = design.rootComponent.allOccurrencesByComponent(comp)
    occs = [occs.item(i) for i in range(occs.count)]
    if not occs:
        raise client.ScanError(s.get('name', 'A part') + ' is the design itself, or stands nowhere in it: build it anew.')
    if any(o.assemblyContext for o in occs):
        raise client.ScanError(s.get('name', 'A part') + ' stands inside another component: it is updated where it stands at the top of the design only.')
    if any(o.isReferencedComponent for o in occs):
        raise client.ScanError(s.get('name', 'A part') + ' is in a design of its own, linked here: open that one and update it there.')
    places = [(o.transform2, o.isGroundToParent, o.isGrounded) for o in occs]
    new, missed = build_part(design, s['id'], plan)
    for t, _, _ in places[1:]:
        design.rootComponent.occurrences.addExistingComponent(new, t)
    old = comp.attributes.itemByName(GROUP, NAME)
    if old:
        old.deleteMe()
    for o in reversed(occs):  # The copies before the one they were made from.
        if o.isValid:
            o.deleteMe()
    # Placed once the old ones are gone: a place not captured is lost with the next change to the timeline.
    news = design.rootComponent.allOccurrencesByComponent(new)
    news = [news.item(i) for i in range(news.count)]
    for o, (t, _, _) in zip(news, places):
        o.isGroundToParent = o.isGrounded = False  # Fusion grounds a new component, and a grounded one is not moved.
        o.transform2 = t
    if design.snapshots.hasPendingSnapshot:
        design.snapshots.add()
    for o, (_, to_parent, pinned) in zip(news, places):
        o.isGroundToParent, o.isGrounded = to_parent, pinned
    drop_parameters(design, s['parameters'])
    # The new one's parameters under the part's own names, now they are free.
    st = client.read_stamp(new.attributes.itemByName(GROUP, NAME).value)
    names = {}
    for n, own in st['parameters'].items():
        q = design.userParameters.itemByName(n)
        if q and n != own and not design.userParameters.itemByName(own):
            try:
                q.name = own
            except Exception:
                pass
        names[q.name if q else n] = own
    new.attributes.add(GROUP, NAME, client.stamp(s['id'], plan, names))
    try:
        new.name = plan['name']
    except Exception:
        pass
    return missed


def outcome(title, missed, brought):
    return title + ('\n\nBrought in as bodies:\n- ' + '\n- '.join(brought) if brought else '') + ('\n\nNot rebuilt here (the STEP has them):\n- ' + '\n- '.join(missed) if missed else '')


# ---- Build a Scan2CAD part


def build_created(args):
    global listed
    listed = []
    cmd = args.command
    cmd.isExecutedWhenPreEmpted = False
    inputs = cmd.commandInputs
    try:
        design = open_design()
        found = client.parts(client.read_control(client.control_path()))
        if not found:
            raise client.ScanError('Scan2CAD Local has no finished part with a feature tree yet.')
    except client.ScanError as err:
        inputs.addTextBoxCommandInput('why', '', '', 4, True).text = str(err)
        cmd.okButtonText = 'Close'
        on(cmd.execute, adsk.core.CommandEventHandler, lambda a: None)
        return
    stamps = [s for _, s in stamped(design)]
    listed = found
    drop = inputs.addDropDownCommandInput('part', 'Part', adsk.core.DropDownStyles.TextListDropDownStyle)
    for i, text in enumerate(client.labels(found, stamps)):
        drop.listItems.add(text, i == 0)
    inputs.addTextBoxCommandInput('about', '', '', 4, True).text = client.details(found[0])
    inputs.addBoolValueInput('replace', 'In place of the one here', True, '', True)
    inputs.itemById('replace').tooltip = 'Where this design has the part already, the new one takes its place. Changes made to it in Fusion, and joints to it, are lost. Off: it is added beside it.'
    cmd.okButtonText = 'Build'
    on(cmd.inputChanged, adsk.core.InputChangedEventHandler, build_changed)
    on(cmd.execute, adsk.core.CommandEventHandler, build_execute)


def chosen(inputs):
    sel = inputs.itemById('part').selectedItem
    return listed[sel.index] if sel and sel.index < len(listed) else None


def build_changed(args):
    if args.input.id != 'part':
        return
    inputs = args.input.commandInputs
    part = chosen(inputs)
    inputs.itemById('about').text = client.details(part) if part else ''


def build_execute(args):
    inputs = args.command.commandInputs
    part = chosen(inputs)
    if not part:
        return
    design = open_design()
    plan = client.plan(client.read_control(client.control_path()), part['id'])
    here = [(c, s) for c, s in stamped(design) if s['id'] == part['id']]
    if here and inputs.itemById('replace').value:
        missed = rebuild(design, here[0][0], here[0][1], plan)
    else:
        _, missed = build_part(design, part['id'], plan)
    say(outcome(plan['name'] + ': built from its feature tree.', missed, plan['brought']))


# ---- Update Scan2CAD parts


def update_created(args):
    on(args.command.execute, adsk.core.CommandEventHandler, update_execute)


def update_execute(args):
    design = open_design()
    mine = stamped(design)
    if not mine:
        raise client.ScanError('No part of this design was built from Scan2CAD Local.')
    control = client.read_control(client.control_path())
    changed, gone = client.outdated([s for _, s in mine], client.parts(control))
    lost = '\n\nNo longer in Scan2CAD Local: ' + ', '.join(s.get('name', '?') for s in gone) + '.' if gone else ''
    if not changed:
        return say('Every part here is as Scan2CAD Local has it.' + lost)
    names = '\n- '.join(s.get('name', '?') for s in changed)
    asked = 'Changed in Scan2CAD Local:\n- ' + names + '\n\nBuild them again in their place? Changes made to them in Fusion, and joints to them, are lost.' + lost
    if ui.messageBox(asked, 'Scan2CAD Local', adsk.core.MessageBoxButtonTypes.YesNoButtonType) != adsk.core.DialogResults.DialogYes:
        return
    said = []
    for comp, s in mine:
        if s not in changed:
            continue
        try:
            plan = client.plan(control, s['id'])
            said.append(outcome(plan['name'] + ': updated.', rebuild(design, comp, s, plan), plan['brought']))
        except client.ScanError as err:
            said.append(s.get('name', '?') + ': ' + str(err))
    say('\n\n'.join(said))


# ---- Fusion's add-in entry points

COMMANDS = [
    (BUILD, 'Build a Scan2CAD part', 'A part finished in Scan2CAD Local on this computer, built in the open design with its sketches, features and parameters.', build_created),
    (UPDATE, 'Update Scan2CAD parts', 'The parts of this design that have changed in Scan2CAD Local since they were built, built again in their place.', update_created),
]


def remove():
    panel = ui.workspaces.itemById(WORKSPACE).toolbarPanels.itemById(PANEL)
    for cid, _, _, _ in COMMANDS:
        for x in (panel.controls.itemById(cid) if panel else None, ui.commandDefinitions.itemById(cid)):
            if x:
                x.deleteMe()


def run(context):
    try:
        remove()  # What an earlier stop left.
        panel = ui.workspaces.itemById(WORKSPACE).toolbarPanels.itemById(PANEL)
        for cid, name, tip, created in COMMANDS:
            definition = ui.commandDefinitions.addButtonDefinition(cid, name, tip, ICONS)
            on(definition.commandCreated, adsk.core.CommandCreatedEventHandler, created)
            control = panel.controls.addCommand(definition)
            control.isPromoted = cid == BUILD
    except Exception:
        say('The Scan2CAD add-in could not start:\n' + traceback.format_exc())


def stop(context):
    try:
        remove()
        handlers.clear()
    except Exception:
        pass
