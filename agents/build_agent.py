#!/usr/bin/env python3
"""
build_agent.py — Compile atlas_agent.py into a standalone executable
using PyInstaller. Run this on the TARGET platform.

Usage:
    python build_agent.py            # auto-detects current OS
    python build_agent.py --windows  # cross-compile hint (must run on Windows)
    python build_agent.py --linux    # cross-compile hint (must run on Linux)
"""

import sys
import platform
import subprocess
from pathlib import Path

DIST_DIR = Path("dist")

# Base options (without add-data separators – added dynamically)
COMMON_OPTS = [
    "--onefile",               # single binary
    "--clean",
    "--noconfirm",
    "--windowed",              # GUI mode (no console)
    "--name", "ATLAS-Agent",
]

WINDOWS_OPTS = [
    "--hidden-import", "win32timezone",
    "--hidden-import", "win32evtlog",
    "--hidden-import", "win32evtlogutil",
    "--hidden-import", "win32con",
    "--hidden-import", "win32security",
    "--icon", "atlas.ico",
]

LINUX_OPTS: list[str] = []

def build():
    os_name = platform.system()
    print(f"[build] Platform: {os_name}")

    # Install pyinstaller if needed
    try:
        import PyInstaller
    except ImportError:
        print("[build] Installing PyInstaller …")
        subprocess.run([sys.executable, "-m", "pip", "install", "pyinstaller"], check=True)

    # Choose correct separator for --add-data
    if os_name == "Windows":
        sep = ";"
    else:
        sep = ":"

    # Build the full command
    cmd = [sys.executable, "-m", "PyInstaller"] + COMMON_OPTS
    cmd += [
        "--add-data", f"atlas.ico{sep}.",
    ]

    if os_name == "Windows":
        cmd += WINDOWS_OPTS
        output = "ATLAS-Agent.exe"
    else:
        cmd += LINUX_OPTS
        output = "atlas_agent"

    cmd.append("atlas_agent.py")

    print(f"[build] Running: {' '.join(cmd)}\n")
    result = subprocess.run(cmd, check=False)

    if result.returncode == 0:
        exe_path = DIST_DIR / output
        size_mb = exe_path.stat().st_size / 1_048_576 if exe_path.exists() else 0
        print(f"\n✓ Built: {exe_path}  ({size_mb:.1f} MB)")
        print(f"\nDeploy instructions:")
        if os_name == "Windows":
            print(f"  1. Copy dist\\atlas_agent.exe to the victim Windows machine")
            print(f"  2. Open PowerShell or CMD as Administrator")
            print(f"  3. Run:  .\\atlas_agent.exe --atlas http://<YOUR_IP>:8000 --hours 48")
        else:
            print(f"  1. Copy dist/atlas_agent to the victim Linux machine")
            print(f"  2. chmod +x atlas_agent")
            print(f"  3. Run:  sudo ./atlas_agent --atlas http://<YOUR_IP>:8000 --hours 48")
    else:
        print(f"\n✗ Build failed (exit code {result.returncode})")
        sys.exit(result.returncode)

if __name__ == "__main__":
    build()