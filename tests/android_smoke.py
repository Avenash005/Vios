"""Smoke-test the public screens of a running, signed-out Android client via adb."""

import re
import subprocess
import time
import xml.etree.ElementTree as ET


def shell(*args):
    return subprocess.check_output(
        ["adb", "shell", *args], encoding="utf-8", timeout=20
    )


def locate(label):
    deadline = time.monotonic() + 18
    while time.monotonic() < deadline:
        status = shell("uiautomator", "dump", "/sdcard/signalboard-test.xml")
        if "dumped to:" not in status:
            time.sleep(0.3)
            continue
        tree = ET.fromstring(shell("cat", "/sdcard/signalboard-test.xml"))
        for node in tree.iter("node"):
            if label in (node.get("text"), node.get("content-desc")):
                return node
        time.sleep(0.3)
    raise AssertionError(f"Android screen did not show {label!r}")


def tap(label):
    bounds = locate(label).attrib["bounds"]
    left, top, right, bottom = map(int, re.findall(r"-?\d+", bounds))
    shell("input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def main():
    tap("Feed")
    locate("Opportunity feed")
    tap("Filters")
    tap("Certification")
    tap("Remote only")
    tap("Show opportunities")
    locate("Azure Fundamentals Certification")
    tap("Bookmark")
    locate("Continue with GitHub")
    locate("Continue with Google")
    tap("Close")
    tap("Companies")
    locate("Follow")
    tap("Hubs")
    locate("Join Discord ↗")
    locate("Join WhatsApp ↗")
    tap("Open source")
    locate("Repository ↗")
    locate("Preview issues")
    tap("Feed")
    print(
        "Android feed, filters, account gate, companies, hubs, and repositories passed."
    )


if __name__ == "__main__":
    main()
