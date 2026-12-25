"""Windows CPython 3.11+. Run with python -B scripts/test-player-conpty.py PLAYER.exe.

One JSON report on stdout. Exit 0 requires all cases and cleanup to succeed.
"""

import argparse
import ctypes as C
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack, contextmanager
from pathlib import Path
from typing import NamedTuple

if sys.platform != "win32":
    sys.exit("Windows ConPTY required")

import _winapi as win
from ctypes.wintypes import BOOL, DWORD, HANDLE, LPCWSTR, LPWSTR, WORD, _COORD

TIMEOUT = 8
PROMPT = "gtos>"
VT = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\].*?(?:\a|\x1b\\))", re.S)
K = C.WinDLL("kernel32", use_last_error=True)
PTR, SIZE = C.c_void_p, C.c_size_t


class StartupInfoEx(C.Structure):
    # STARTUPINFOW (unused fields zeroed) followed by lpAttributeList.
    _fields_ = [("cb", DWORD), ("strings", LPWSTR * 3), ("settings", DWORD * 8),
                ("reserved", WORD * 2), ("pointers", PTR * 4), ("attrs", PTR)]


class ProcessInfo(C.Structure):
    _fields_ = [("process", HANDLE), ("thread", HANDLE), ("pid", DWORD), ("tid", DWORD)]


def bind(name, result, *args):
    fn = getattr(K, name)
    fn.restype, fn.argtypes = result, args
    return fn


create_pty = bind("CreatePseudoConsole", C.c_long, _COORD, HANDLE, HANDLE, DWORD, C.POINTER(HANDLE))
close_pty = bind("ClosePseudoConsole", None, HANDLE)
init_attrs = bind("InitializeProcThreadAttributeList", BOOL, PTR, DWORD, DWORD, C.POINTER(SIZE))
set_attr = bind("UpdateProcThreadAttribute", BOOL, PTR, DWORD, SIZE, PTR, SIZE, PTR, PTR)
free_attrs = bind("DeleteProcThreadAttributeList", None, PTR)
create_process = bind("CreateProcessW", BOOL, LPCWSTR, LPWSTR, PTR, PTR, BOOL, DWORD,
                      PTR, LPCWSTR, C.POINTER(StartupInfoEx), C.POINTER(ProcessInfo))
set_std = bind("SetStdHandle", BOOL, DWORD, HANDLE)
ctrl_handler = bind("SetConsoleCtrlHandler", BOOL, PTR, BOOL)
PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016
EXTENDED_STARTUPINFO_PRESENT = 0x00080000


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def spawn(pty, exe, cwd, args):
    size = SIZE()
    init_attrs(None, 1, 0, C.byref(size))  # size query returns ERROR_INSUFFICIENT_BUFFER
    attrs = C.create_string_buffer(size.value)
    if not init_attrs(attrs, 1, 0, C.byref(size)):
        raise C.WinError(C.get_last_error())
    try:
        if not set_attr(attrs, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, pty,
                        C.sizeof(HANDLE), None, None):
            raise C.WinError(C.get_last_error())
        si = StartupInfoEx(cb=C.sizeof(StartupInfoEx), attrs=C.addressof(attrs))
        pi = ProcessInfo()
        cmd = C.create_unicode_buffer(subprocess.list2cmdline([exe, *args]))
        # A redirected host can otherwise pass its pipes even with bInheritHandles=FALSE.
        # Clear only this Python process's std slots for the duration of CreateProcessW.
        with ExitStack() as restore:
            for key in (win.STD_INPUT_HANDLE, win.STD_OUTPUT_HANDLE, win.STD_ERROR_HANDLE):
                restore.callback(set_std, key, win.GetStdHandle(key))
                if not set_std(key, None):
                    raise C.WinError(C.get_last_error())
            if not create_process(str(exe), cmd, None, None, False, EXTENDED_STARTUPINFO_PRESENT,
                                  None, str(cwd), C.byref(si), C.byref(pi)):
                raise C.WinError(C.get_last_error())
        win.CloseHandle(pi.thread)
        return pi.process
    finally:
        free_attrs(attrs)


class Terminal:
    def __init__(self, tx, rx):
        self.tx = tx
        self.output = bytearray()
        self.read_error = None
        self.reader = threading.Thread(target=self.drain, args=(rx,), daemon=True)
        self.reader.start()

    def drain(self, rx):
        # Keep draining during ClosePseudoConsole, including on a failed test.
        try:
            while True:
                chunk, _ = win.ReadFile(rx, 8192)
                if not chunk:
                    break
                if len(self.output) < 1 << 20:
                    self.output.extend(chunk)
        except BrokenPipeError:
            pass
        except OSError as exc:
            self.read_error = exc

    def join(self):
        self.reader.join(TIMEOUT)
        check(not self.reader.is_alive(), "ConPTY output did not close")
        if self.read_error:
            raise self.read_error

    def text(self, start=0):
        return VT.sub("", self.output[start:].decode("utf-8", "replace")).replace("\r", "")

    def send(self, keys):
        start = len(self.output)
        data = keys.encode()
        n, _ = win.WriteFile(self.tx, data)
        check(n == len(data), "short ConPTY write")
        return start

    def exited(self, ms=0):
        return win.WaitForSingleObject(self.process, ms) == win.WAIT_OBJECT_0

    def expect(self, start, needle=PROMPT):
        end = time.monotonic() + TIMEOUT
        while needle not in (reply := self.text(start)):
            if self.exited():
                raise RuntimeError(f"exit {win.GetExitCodeProcess(self.process)} before {needle!r}")
            if time.monotonic() > end:
                raise TimeoutError(f"waiting for {needle!r}")
            time.sleep(.01)
        return reply

    def command(self, line, match=None):
        try:
            reply = self.expect(self.send(line + "\r"))
        except (RuntimeError, TimeoutError) as exc:
            raise type(exc)(f"{line!r}: {exc}") from exc
        if match is None:
            check("错误" not in reply, f"{line!r} rejected")
        else:
            check(match in reply, f"{line!r} expected {match!r}")
        return reply

    def wait(self, action):
        if not self.exited(TIMEOUT * 1000):
            raise TimeoutError(f"{action}: player did not exit")
        return win.GetExitCodeProcess(self.process)

    def kill(self):
        win.TerminateProcess(self.process, 137)
        code = self.wait("TerminateProcess")
        check(code == 137, f"unexpected termination code {code}")
        return code

    def stop(self):
        if not self.exited():
            self.kill()


@contextmanager
def session(exe, path, *, new=True, interval=60):
    args = [path, "--save-interval", str(interval)]
    if new:
        args += ["--new", "--seed", "42"]
    pty = HANDLE()
    with ExitStack() as resources:
        with ExitStack() as ends:
            stdin, tx = win.CreatePipe(None, 0)
            ends.callback(win.CloseHandle, stdin)
            resources.callback(win.CloseHandle, tx)
            rx, stdout = win.CreatePipe(None, 0)
            ends.callback(win.CloseHandle, stdout)
            resources.callback(win.CloseHandle, rx)
            hr = create_pty(_COORD(180, 40), stdin, stdout, 0, C.byref(pty))
            if hr:
                raise OSError(f"CreatePseudoConsole HRESULT 0x{hr & 0xffffffff:08x}")
        with ExitStack() as console:
            console.callback(close_pty, pty)
            t = Terminal(tx, rx)
            resources.callback(t.join)
            t.process = spawn(pty, exe, path.parent, args)
            console.callback(win.CloseHandle, t.process)
            console.callback(t.stop)
            try:
                t.expect(0)
                yield t
                check(t.exited(), "player still running")
            except Exception as exc:
                raise RuntimeError(f"{type(exc).__name__}: {exc} | terminal={t.text()[-250:]!r}") from exc


@contextmanager
def reader(path, share):
    handle = win.CreateFile(str(path), win.GENERIC_READ, share, 0, win.OPEN_EXISTING, 0, 0)
    try:
        yield handle
    finally:
        win.CloseHandle(handle)


def snapshot(path):
    # FILE_SHARE_READ | WRITE | DELETE so polling never blocks atomic replacement.
    with reader(path, 7) as handle:
        chunks = []
        while chunk := win.ReadFile(handle, 65536)[0]:
            chunks.append(chunk)
        return b"".join(chunks)


class Progress(NamedTuple):
    last: int
    game: float
    job: str
    left: float


def progress(raw):
    state = json.loads(raw)
    check(len(state["jobs"]) == 1, "expected one active furnace job on disk")
    job = state["jobs"][0]
    check(job["recipe"] == "smoothStone", "unexpected furnace recipe")
    return Progress(state["last"], state["environment"]["elapsed"], job["id"], job["remaining"])


def advanced(before, after, action, minimum):
    dt = after.game - before.game
    work = before.left - after.left
    check(after.job == before.job and after.last > before.last and dt >= minimum
          and abs(dt - work) < .06, f"{action}: expected production, got {before} -> {after}")
    return round(dt, 3)


def furnace(t):
    # Seed 42, starter allowance only. No direct injection of devices or jobs.
    for cmd in ("collect forest log 2", "collect river gravel 15", "craft flint 5",
                "craft bench", "deploy bench", "collect cave stone 8", "collect cave coal 1",
                "craft furnace", "deploy furnace", "smelt smoothStone 2"):
        t.command(cmd)


def jobs(reply, job):
    match = re.search(rf"\b{re.escape(job)}\s+smoothStone\s+剩余\s+([\d.]+)", reply)
    check(match, f"missing jobs response for {job}")
    return float(match[1])


def next_save(t, path, old, label):
    start = time.monotonic()
    while time.monotonic() - start < TIMEOUT:
        check(not t.exited(), f"{label}: premature exit")
        now = progress(snapshot(path))
        if now != old:
            dt = advanced(old, now, label, .85)
            wall = time.monotonic() - start
            check(dt <= 1.15 and .5 <= wall <= 1.6, f"{label}: game={dt}s wall={wall:.3f}s")
            return now, round(wall, 3)
        time.sleep(.025)
    raise TimeoutError(f"{label}: no new disk generation after {old}")


def frozen(t, path, raw, label):
    check(not t.exited(1250), f"{label}: premature exit")
    check(snapshot(path) == raw, f"{label}: save changed with autosave off")


def realtime(exe, path, result):
    with session(exe, path, interval=1) as t:
        result["prompt"] = PROMPT
        t.command("autosave", "每 1 秒")
        furnace(t)
        t.command("save", "已保存")  # Establish a fresh one-second deadline.
        start = t.send("jo")
        t.expect(start, "jo")
        p = progress(snapshot(path))
        result["half_line_left_s"] = [round(p.left, 3)]
        result["autosave_wall_s"] = []
        for n in (1, 2):
            p, wall = next_save(t, path, p, f"half-line autosave {n}")
            result["half_line_left_s"].append(round(p.left, 3))
            result["autosave_wall_s"].append(wall)
        check(PROMPT not in t.text(start), "incomplete line was submitted")
        jobs(t.command("bs"), p.job)
        t.command("invalid_command", "错误")
        t.command("autosave off", "自动保存已关闭")
        result["error_recovered"] = True
        raw = snapshot(path)
        frozen(t, path, raw, "before manual save")
        t.command("save", "已保存")
        manual = snapshot(path)
        saved = progress(manual)
        result["manual_advance_s"] = advanced(progress(raw), saved, "manual save", 1.1)
        frozen(t, path, manual, "before Ctrl+C")
        result["autosave_off"] = True
        t.send("\x03")  # ETX via ConPTY. Leave the input pipe open until process exit.
        result["ctrl_c_exit"] = t.wait("Ctrl+C")
        check(result["ctrl_c_exit"] == 0, "unclean Ctrl+C exit")
        result["ctrl_c_advance_s"] = advanced(saved, progress(snapshot(path)), "Ctrl+C save", 1.1)


def recovery(exe, path, result):
    with session(exe, path, interval=1) as t:
        furnace(t)
        t.command("save", "已保存")
        p, _ = next_save(t, path, progress(snapshot(path)), "pre-kill autosave")
        t.command("autosave off", "自动保存已关闭")
        raw = snapshot(path)
        check(progress(raw) == p, "unexpected checkpoint change")
        frozen(t, path, raw, "before forced exit")
        live = jobs(t.command("jobs"), p.job)
        check(live < p.left - 1, "no unsaved work before kill")
        result["kill_exit"] = t.kill()
    check(snapshot(path) == raw, "forced exit changed checkpoint bytes")
    result["checkpoint_unchanged"] = True
    with session(exe, path, new=False) as t:
        restored = jobs(t.command("jobs"), p.job)
        result["left_s"] = dict(saved=round(p.left, 3), live=round(live, 3), restored=round(restored, 3))
        check(0 <= p.left - restored < .4, "did not restore latest saved job progress")
        t.send("quit\r")
        check(t.wait("quit after recovery") == 0, "recovered session could not exit cleanly")
    current = progress(snapshot(path))
    check(current.job == p.job and current.game >= p.game and current.left <= restored + .001,
          "recovered session did not retain production state")


def protection(exe, path, result, kind, reason):
    tmp = path.with_name(path.name + ".gtidle.tmp")
    marker = b"owned by another writer"
    interval = 1 if kind == "external_edit" else 60
    with ExitStack() as fault, session(exe, path, interval=interval) as t:
        original = snapshot(path)
        if kind == "external_edit":
            # Same length, still valid JSON. Let the periodic writer discover it.
            original, count = re.subn(rb'("nativeActionRng"\s*:\s*)42\b', rb'\g<1>43', original)
            check(count == 1, "could not stage external edit")
            path.write_bytes(original)
        else:
            if kind == "temp_busy":
                with tmp.open("xb") as f:
                    f.write(marker)
            else:
                fault.enter_context(reader(path, 1))  # deny FILE_SHARE_DELETE
            t.send("save\r")
        result["exit"] = t.wait(kind)
    check(snapshot(path) == original, "original bytes overwritten")
    if kind == "temp_busy":
        check(tmp.read_bytes() == marker, "foreign temp removed or overwritten")
    else:
        check(not tmp.exists(), "staged file left behind")
    result["preserved"] = True
    output = t.text()
    check(result["exit"] == 1 and reason in output and "已保存" not in output,
          f"expected refusal {reason!r}, got {output[-250:]!r}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    exe = parser.parse_args().exe.resolve()
    report = dict(exe=str(exe), python=sys.version.split()[0], build=sys.getwindowsversion().build,
                  terminal="ConPTY", ok=False)
    try:
        if exe.suffix.lower() != ".exe" or not exe.is_file():
            raise ValueError("expected an existing Windows .exe")
        with exe.open("rb") as f:
            report["sha256"] = hashlib.file_digest(f, "sha256").hexdigest()
        # Do not propagate a runner's inherited ignore-Ctrl+C bit to the player.
        if not ctrl_handler(None, False):
            raise C.WinError(C.get_last_error())
        cases = [
            ("realtime", realtime), ("recovery", recovery),
            ("external_edit", protection, "external_edit", "已被其他程序修改"),
            ("temp_busy", protection, "temp_busy", "无法创建或核验临时存档"),
            ("replace_blocked", protection, "replace_blocked", "无法原子替换存档"),
        ]
        results = report["cases"] = {}
        for name, test, *args in cases:
            result = results[name] = {"ok": False}
            try:
                with tempfile.TemporaryDirectory(prefix="gtidle-conpty-") as root:
                    test(exe, Path(root) / "test player.json", result, *args)
                result["ok"] = True
            except Exception as exc:
                result["error"] = str(exc)
        report["ok"] = all(r["ok"] for r in results.values())
    except (Exception, KeyboardInterrupt) as exc:
        report["error"] = f"{type(exc).__name__}: {exc}"
    print(json.dumps(report, separators=(",", ":")))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
