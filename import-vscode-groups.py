#!/usr/bin/env python3
"""Copy session groups and open session tabs from the Claude Code VS Code extension into
Ryder Control Center.

    python3 import-vscode-groups.py            # copy them
    python3 import-vscode-groups.py --dry-run  # only show what would be copied
    python3 import-vscode-groups.py --db PATH  # use a specific global state.vscdb

A one-way, one-time copy: nothing is written to VS Code, and nothing syncs afterwards.
Running it again is safe. Groups that were already copied are skipped (matched by the id
VS Code gave them), so later changes made in either place are left alone.

VS Code keeps the extension's groups in its own state database (state.vscdb, on the Windows
side when VS Code is connected to WSL), one list per workspace folder. Archived sessions are
left out of groups, as the extension itself hides them.

The session tabs that are open in VS Code are kept per workspace, in workspaceStorage next
to that database. They become one group called "Open tabs", placed first. A tab in VS Code
is a conversation kept at hand, running or not, and a group is the closest thing here:
drag a session out to "close" it, drag one in to keep it at hand.
"""
import glob
import json
import os
import shutil
import sqlite3
import sys
import tempfile

EXTENSION_KEY = 'Anthropic.claude-code'
CONFIG = os.path.join(os.environ.get('XDG_CONFIG_HOME') or os.path.expanduser('~/.config'), 'ryder-control-center')
GROUPS_FILE = os.path.join(CONFIG, 'groups.json')
TABS_GROUP_ID = 'vscode-open-tabs'


def find_db():
    found = glob.glob('/mnt/c/Users/*/AppData/Roaming/Code/User/globalStorage/state.vscdb')
    found += glob.glob(os.path.expanduser('~/.config/Code/User/globalStorage/state.vscdb'))
    return max(found, key=os.path.getmtime) if found else None


def read_extension_state(db_path):
    # Work on a copy: VS Code has the real file open.
    with tempfile.TemporaryDirectory() as tmp:
        for suffix in ('', '-wal', '-shm'):
            if os.path.exists(db_path + suffix):
                shutil.copy(db_path + suffix, os.path.join(tmp, 'state.vscdb' + suffix))
        db = sqlite3.connect(os.path.join(tmp, 'state.vscdb'))
        try:
            row = db.execute('select value from ItemTable where key = ?', (EXTENSION_KEY,)).fetchone()
        finally:
            db.close()
    return json.loads(row[0]) if row else {}


def open_tabs(global_db):
    """Session ids of the tabs open in VS Code, most recently used workspace first."""
    storage = os.path.join(os.path.dirname(os.path.dirname(global_db)), 'workspaceStorage')
    ids = []
    for db in sorted(glob.glob(os.path.join(storage, '*', 'state.vscdb')), key=os.path.getmtime, reverse=True):
        try:
            tabs = read_extension_state(db).get('panelTabSessions') or []
        except (sqlite3.Error, ValueError, OSError):
            continue
        for tab in tabs:
            sid = tab.get('sessionId') if isinstance(tab, dict) else None
            if isinstance(sid, str) and sid not in ids:
                ids.append(sid)
    return ids


def has_conversation(session_id):
    root = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')
    return bool(glob.glob(os.path.join(root, 'projects', '*', session_id + '.jsonl')))


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    db_path = args[args.index('--db') + 1] if '--db' in args else find_db()
    if not db_path or not os.path.exists(db_path):
        sys.exit('Could not find VS Code\'s state.vscdb. Pass its location with --db PATH.')

    state = read_extension_state(db_path)
    archived = set(state.get('hiddenSessionIds') or [])
    scopes = {k.split(':', 1)[1]: v for k, v in state.items() if k.startswith('sessionGroups:') and isinstance(v, list)}

    try:
        with open(GROUPS_FILE) as f:
            groups = json.load(f).get('groups', [])
    except (OSError, ValueError):
        groups = []
    known = {g['id'] for g in groups}
    taken = {sid for g in groups for sid in g['sessionIds']}

    added = 0
    for folder, vs_groups in scopes.items():
        print(f'From {folder}:')
        for g in vs_groups:
            name = str(g.get('name') or 'New group')
            if g.get('id') in known:
                print(f'  skipped  {name!r} (already copied)')
                continue
            wanted = [sid for sid in g.get('sessionIds') or [] if isinstance(sid, str)]
            if not wanted:
                print(f'  skipped  {name!r} (empty)')
                continue
            ids = [sid for sid in wanted if sid not in archived and sid not in taken]
            taken.update(ids)
            known.add(g.get('id'))
            groups.append({'id': g.get('id'), 'name': name, 'collapsed': bool(g.get('collapsed')), 'sessionIds': ids})
            added += 1
            left_out = len(wanted) - len(ids)
            print(f'  copied   {name!r}: {len(ids)} sessions' + (f' ({left_out} archived or already grouped, left out)' if left_out else ''))

    tabs = open_tabs(db_path)
    if TABS_GROUP_ID in known:
        print("Open tabs: skipped (already copied)")
    elif tabs:
        ids = [sid for sid in tabs if sid not in taken and has_conversation(sid)]
        left_out = len(tabs) - len(ids)
        if ids:
            groups.insert(0, {'id': TABS_GROUP_ID, 'name': 'Open tabs', 'collapsed': False, 'sessionIds': ids})
            added += 1
        print(f'Open tabs: {len(ids)} sessions' + (f' ({left_out} already grouped or with no conversation left, left out)' if left_out else ''))

    if dry:
        print(f'Dry run: {added} groups would be copied. Nothing was written.')
        return
    if added:
        os.makedirs(CONFIG, exist_ok=True)
        tmp = GROUPS_FILE + '.tmp'
        with open(tmp, 'w') as f:
            json.dump({'groups': groups}, f, indent=2)
            f.write('\n')
        os.replace(tmp, GROUPS_FILE)
    print(f'{added} groups copied to {GROUPS_FILE}. The app shows them within a few seconds.' if added else 'Nothing new to copy.')


if __name__ == '__main__':
    main()
