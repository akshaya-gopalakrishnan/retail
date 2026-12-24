"""Read-only source evidence for Retail-only performance stages.

Run snapshot before a stage and check afterward. Existing dirty files are part
of the baseline: this tool never resets, stages, restores or edits an app.
Ignored build/cache files are excluded; tracked files are always included.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess


def snapshot(root):
    repositories = {}
    for base in (root / "apps", root / "performance-phase1/bench/apps"):
        if not base.exists():
            continue
        for app in sorted(base.iterdir()):
            if not app.is_dir() or app.name == "retail":
                continue
            path = app.resolve()
            if str(path) in repositories:
                continue

            def git(*args):
                return subprocess.check_output(["git", "-C", str(path), *args])

            # Fail closed if an app cannot be inventoried.
            files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
            hashes = {}
            for name in sorted(set(files.split(b"\0")) - {b""}):
                key = name.decode()
                file = path / key
                hashes[key] = (
                    "symlink:" + str(file.readlink()) if file.is_symlink()
                    else hashlib.sha256(file.read_bytes()).hexdigest() if file.is_file()
                    else None
                )
            repositories[str(path)] = {
                "head": git("rev-parse", "HEAD").decode().strip(),
                "status": git("status", "--porcelain=v1", "-z", "--untracked-files=all").decode(),
                "index_sha256": hashlib.sha256(git("ls-files", "--stage", "-z")).hexdigest(),
                "files": hashes,
            }
    if not repositories:
        raise RuntimeError("No core/third-party repositories found")
    return {"repositories": repositories}


def compare(before, after):
    changes = []
    old, new = before["repositories"], after["repositories"]
    for repository in sorted(old.keys() | new.keys()):
        if repository not in old or repository not in new:
            changes.append({"repository": repository, "kind": "repository set changed"})
            continue
        for key in ("head", "status", "index_sha256"):
            if old[repository][key] != new[repository][key]:
                changes.append({"repository": repository, "kind": key})
        a, b = old[repository]["files"], new[repository]["files"]
        for file in sorted(a.keys() | b.keys()):
            if file not in a or file not in b or a[file] != b[file]:
                changes.append({"repository": repository, "kind": "file", "file": file})
    return {"unchanged": not changes, "changes": changes,
            "repositories": len(new), "files": sum(len(r["files"]) for r in new.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("snapshot", "check"))
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[3])
    args = parser.parse_args()
    current = snapshot(args.root.resolve())
    if args.action == "snapshot":
        with args.manifest.open("x") as stream:
            json.dump(current, stream, sort_keys=True)
        print(json.dumps({"manifest": str(args.manifest), "repositories": len(current["repositories"])}))
    else:
        result = compare(json.loads(args.manifest.read_text()), current)
        print(json.dumps(result, sort_keys=True))
        if not result["unchanged"]:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
