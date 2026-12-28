"""Lit les tâches locales de l'app Claude et gère le fichier de rangement.

Usage : collect.py read | assign <task> <folder> | add-folder <label> [parent] | remove-folder <folder>
        | color <folder> <#rrggbb|auto> | hub <name|''> | language <code|auto>
Les erreurs sortent en codes (`code` ou `code: détail`) : le panneau les traduit.
Aucune écriture hors de ~/.claude/task-tree/layout.json.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata

HOME = os.path.expanduser("~")
APP = os.path.join(HOME, "Library/Application Support/Claude")
SESSIONS = os.path.join(APP, "claude-code-sessions/*/*")
LAYOUT = os.path.join(HOME, ".claude/task-tree/layout.json")
MAX_RUNS = 5
MAX_HUB = 40
EMPTY = {"folders": [], "assignments": {}, "sources": {}}


def load_layout():
    if not os.path.exists(LAYOUT):
        return dict(EMPTY)
    with open(LAYOUT, encoding="utf-8") as handle:
        return {**EMPTY, **json.load(handle)}


def save_layout(layout):
    os.makedirs(os.path.dirname(LAYOUT), exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=os.path.dirname(LAYOUT))
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(layout, handle, ensure_ascii=False, indent=2)
    os.replace(temp, LAYOUT)


def busy_sessions(errors):
    try:
        # L'app ne transmet pas toujours le PATH du terminal.
        command = shutil.which("claude") or os.path.join(HOME, ".local/bin/claude")
        if not os.path.exists(command):
            return set()  # Sans la commande, l'état « en cours » reste simplement inconnu.
        out = subprocess.run([command, "agents", "--json"], capture_output=True, text=True, timeout=15)
        return {s["sessionId"] for s in json.loads(out.stdout) if s.get("status") == "busy"}
    except Exception as error:
        errors.append(f"busy-unreadable: {type(error).__name__}")
        return set()


def recent_sessions(errors):
    """Dernières sessions de chaque tâche planifiée, la plus récente d'abord."""
    found = {}
    unreadable = 0
    for path in glob.glob(os.path.join(SESSIONS, "local_*.json")):
        try:
            with open(path, encoding="utf-8") as handle:
                text = handle.read()
            if '"scheduledTaskId"' not in text:
                continue
            session = json.loads(text)
        except (OSError, ValueError):
            unreadable += 1
            continue
        task = session.get("scheduledTaskId")
        if task:
            found.setdefault(task, []).append(session)
    if unreadable:
        errors.append(f"sessions-unreadable: {unreadable}")
    return {
        task: sorted(sessions, key=lambda one: one.get("createdAt", 0), reverse=True)[:MAX_RUNS]
        for task, sessions in found.items()
    }


def to_run(session, busy):
    turn = session.get("postTurnSummary") or {}
    if session.get("cliSessionId") in busy:
        status = "running"
    elif session.get("error"):
        status = "failed"
    else:
        # « review_ready » : le travail est fait et attend une relecture.
        status = {"completed": "done", "review_ready": "done", "blocked": "blocked"}.get(turn.get("status_category"), "unknown")
    summary = (session.get("turnWrapUp") or {}).get("description") or turn.get("status_detail")
    if not summary and session.get("error"):
        summary = str(session["error"])
    return {
        "sessionId": session.get("sessionId", ""),
        "startedAt": session.get("createdAt", 0),
        "status": status,
        "summary": summary[:600] if summary else None,
    }


def describe(path):
    try:
        with open(path, encoding="utf-8") as handle:
            found = re.search(r"^description: (.*)$", handle.read(4000), re.M)
        return found.group(1).strip().strip("\"'") if found else ""
    except OSError:
        return ""


def millis(value):
    if not value:
        return None
    if isinstance(value, (int, float)):
        return int(value)
    from datetime import datetime
    return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)


def app_locale():
    """Langue de l'app Claude, sinon celle du système."""
    try:
        with open(os.path.join(APP, "config.json"), encoding="utf-8") as handle:
            found = json.load(handle).get("locale")
        if isinstance(found, str) and found:
            return found
    except (OSError, ValueError, AttributeError):
        pass
    try:
        out = subprocess.run(["/usr/bin/defaults", "read", "-g", "AppleLanguages"], capture_output=True, text=True, timeout=5).stdout
        match = re.search(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*", out)
        return match.group(0) if match else None
    except (OSError, subprocess.SubprocessError):
        return None


def zone():
    """Nom du fuseau de l'ordinateur, pour dater juste malgré l'heure d'été."""
    _, found, name = os.path.realpath("/etc/localtime").partition("/zoneinfo/")
    return name if found else None


def read():
    errors = []
    registries = glob.glob(os.path.join(SESSIONS, "scheduled-tasks.json"))
    # Sans registre, il n'y a simplement pas de tâche locale ; sans le dossier de l'app, il y a un problème.
    if not registries and not os.path.isdir(APP):
        errors.append("app-not-found")
    busy = busy_sessions(errors)
    sessions = recent_sessions(errors)
    offset = time.localtime().tm_gmtoff // 60
    tasks = []
    for registry in registries:
        with open(registry, encoding="utf-8") as handle:
            entries = json.load(handle).get("scheduledTasks", [])
        for entry in entries:
            runs = [to_run(session, busy) for session in sessions.get(entry["id"], [])]
            tasks.append({
                "key": "local:" + entry["id"],
                "origin": "local",
                "title": entry.get("displayName") or entry["id"].replace("-", " ").capitalize(),
                "cron": entry.get("cronExpression"),
                "offsetMinutes": offset,
                "isEnabled": bool(entry.get("enabled")),
                "isReminder": False,
                "createdAt": millis(entry.get("createdAt")),
                "lastRunAt": millis(entry.get("lastRunAt")),
                "nextRunAt": millis(entry.get("fireAt")) if entry.get("enabled") else None,
                "runs": runs,
                "isPersistent": False,
                "isRunning": any(run["status"] == "running" for run in runs),
                "summary": describe(entry.get("filePath", ""))[:400],
                "source": entry.get("cwd", "").replace(HOME, "~"),
            })
    print(json.dumps({"tasks": tasks, "layout": load_layout(), "errors": errors, "locale": app_locale(), "zone": zone(), "offsetMinutes": offset}, ensure_ascii=False))


def slug(label):
    plain = unicodedata.normalize("NFKD", label).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-") or "folder"


def main(argv):
    if argv[:1] == ["read"] and len(argv) == 1:
        return read()
    layout = load_layout()
    known = {folder["id"] for folder in layout["folders"]}
    if argv[:1] == ["assign"] and len(argv) == 3:
        if argv[2] not in known:
            sys.exit("unknown-folder")
        layout["assignments"][argv[1]] = argv[2]
    elif argv[:1] == ["add-folder"] and len(argv) in (2, 3) and argv[1].strip():
        parent = argv[2] if len(argv) == 3 else None
        if parent and parent not in known:
            sys.exit("unknown-folder")
        label = argv[1].strip()
        if any(folder["parent"] == parent and folder["label"].casefold() == label.casefold() for folder in layout["folders"]):
            sys.exit(f"folder-exists: {label}")
        base = slug(label)
        name, index = base, 2
        while name in known:
            name, index = f"{base}-{index}", index + 1
        layout["folders"].append({"id": name, "label": label, "parent": parent})
    elif argv[:1] == ["remove-folder"] and len(argv) == 2:
        if argv[1] not in known:
            sys.exit("unknown-folder")
        # Un dossier encore cité ne part pas : ses tâches perdraient leur place.
        used = {folder["parent"] for folder in layout["folders"]} | set(layout["assignments"].values()) | set(layout["sources"].values())
        if argv[1] in used:
            sys.exit("folder-in-use")
        layout["folders"] = [folder for folder in layout["folders"] if folder["id"] != argv[1]]
    elif argv[:1] == ["color"] and len(argv) == 3 and re.fullmatch(r"#[0-9a-f]{6}|auto", argv[2]):
        if argv[1] not in known:
            sys.exit("unknown-folder")
        for folder in layout["folders"]:
            if folder["id"] == argv[1]:
                folder.pop("color", None)
                if argv[2] != "auto":
                    folder["color"] = argv[2]
    elif argv[:1] == ["hub"] and len(argv) == 2:
        layout.pop("hub", None)
        if argv[1].strip():
            layout["hub"] = " ".join(argv[1].split())[:MAX_HUB]
    elif argv[:1] == ["language"] and len(argv) == 2 and re.fullmatch(r"[a-z]{2}|auto", argv[1]):
        layout.pop("language", None)
        if argv[1] != "auto":
            layout["language"] = argv[1]
    else:
        sys.exit(__doc__)
    save_layout(layout)
    print(json.dumps(layout, ensure_ascii=False))


main(sys.argv[1:])
