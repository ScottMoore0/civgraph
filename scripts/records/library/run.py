"""Supervisor for one institution's harvest (detached, long-running). Generalised from the QUB supervisor.

    python -I run.py <inst>

- Runs `harvest.py <inst> run`. Exit 0 = finished or stopped on request, 3 = already running, 4 = BLOCKED: the supervisor
  exits (a block is never retried; a human must look at <root>\\state\\BLOCKED).
- Exit 2 (persistent server/network error, already backed off ~30 min) or 1 (unexpected): wait 1 hour, retry. After 3
  consecutive failures with no new pages harvested, give up and log GAVE UP (needs a human).
"""
import os, sqlite3, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    inst = sys.argv[1]
    p = institutions.get(inst)
    st = p["state"]
    os.makedirs(st, exist_ok=True)
    logf = os.path.join(st, "harvest.log")
    stopfile = os.path.join(st, "STOP")
    open(os.path.join(st, "supervisor.pid"), "w").write(str(os.getpid()))

    def log(m):
        with open(logf, "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}  [supervisor] {m}\n")

    def pages():
        try:
            c = sqlite3.connect(os.path.join(st, "progress.sqlite"), timeout=60)
            return c.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
        except Exception:
            return 0

    fails = 0
    log(f"supervisor start pid {os.getpid()} for {inst}")
    try:
        while True:
            before = pages()
            with open(os.path.join(st, "harvest.stdout.log"), "a", encoding="utf-8") as out:
                rc = subprocess.call([sys.executable, "-I", os.path.join(HERE, "harvest.py"), inst, "run"],
                                     stdout=out, stderr=subprocess.STDOUT, cwd=p["root"])
            if rc in (0, 3, 4):
                log(f"harvester exited rc={rc}{' (BLOCKED: needs a human)' if rc == 4 else ''}; supervisor exiting")
                break
            fails = fails + 1 if pages() == before else 1
            if fails > 3:
                log("GAVE UP after 3 consecutive failed attempts with no progress. Needs a human; see harvest.log.")
                break
            log(f"harvester exited rc={rc} (attempt {fails}/3 without progress); waiting 1 hour before retry")
            for _ in range(360):
                if os.path.exists(stopfile):
                    log("STOP file present; supervisor exiting")
                    return 0
                time.sleep(10)
    finally:
        try:
            os.remove(os.path.join(st, "supervisor.pid"))
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
