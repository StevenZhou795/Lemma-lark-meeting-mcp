"""Build clean ZIPs from an explicit allowlist; never archive the workspace."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "codex-plugin"
PLUGIN = "plugins/lark-meeting-tasks/"
VERSION = "0.1.0"
FILES = (
    "plugin.json", "mcp.json", "README.md",
    "scripts/data-directory.ps1", "scripts/configure.ps1", "scripts/start.ps1",
    "scripts/prepare-import.py",
    "skills/lark-meeting-setup/SKILL.md", "skills/lark-meeting-import/SKILL.md",
    "templates/target.example.json", "templates/task-drafts.example.json",
    "templates/mapping.example.json",
)


def archive(destination, entries):
    # Exclusive creation avoids silently replacing a previously distributed version.
    with ZipFile(destination, "x", compression=ZIP_DEFLATED) as output:
        for source, member in entries:
            output.write(source, member)
    print(destination)


if __name__ == "__main__":
    plugin_entries = [(SOURCE / PLUGIN / name, name) for name in FILES]
    marketplace_entries = [
        (SOURCE / "INSTALL.md", "INSTALL.md"),
        (SOURCE / "GUIDE.zh-Hant.md", "GUIDE.zh-Hant.md"),
        (SOURCE / ".agents/plugins/marketplace.json", ".agents/plugins/marketplace.json"),
        *[(source, PLUGIN + name) for source, name in plugin_entries],
    ]
    for source, _ in marketplace_entries:
        if not source.is_file():
            raise SystemExit(f"Missing distribution source: {source}")
    destination = ROOT / "dist"
    destination.mkdir(exist_ok=True)
    # Both builds use only these files, including dotfiles; no wildcard archiving.
    archive(destination / f"lark-meeting-tasks-{VERSION}.zip", plugin_entries)
    archive(destination / f"lark-meeting-tools-{VERSION}.zip", marketplace_entries)
