"""Count-only probes against one institution's SRU, paced like the harvest (PRIVATE intake).

    python -I probe.py <inst> robots                 fetch and print the host's robots.txt (one request)
    python -I probe.py <inst> count "<cql>" ...      numberOfRecords for each query (one request each)
    python -I probe.py <inst> sample "<cql>" [n]     the first n (default 1) records' MARCXML, gzipped into state/probe-*.xml.gz
"""
import gzip, os, sys, time, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions, sru  # noqa: E402


def main():
    inst, cmd, args = sys.argv[1], sys.argv[2], sys.argv[3:]
    p = institutions.get(inst)
    c = sru.Client(p, institutions.GAP)
    if cmd == "robots":
        u = urllib.parse.urlsplit(p["sru"])
        _, body, _ = c.fetch(f"{u.scheme}://{u.netloc}/robots.txt", "robots")
        open(os.path.join(p["state"], "robots.txt"), "wb").write(body)
        print(body.decode("utf-8", "replace"))
    elif cmd == "count":
        for q in args:
            try:
                n, diag, _ = c.count(q, "probe")
                print(f"{inst}\t{n}\t{q}\t{diag or ''}", flush=True)
            except sru.PersistentError as e:
                print(f"{inst}\tERR\t{q}\t{e}", flush=True)
    elif cmd == "sample":
        n = int(args[1]) if len(args) > 1 else 1
        _, body, _ = c.fetch(c.url_for(args[0], 1, n), "sample")
        out = os.path.join(p["state"], f"probe-{time.strftime('%Y%m%d-%H%M%S')}.xml.gz")
        with gzip.open(out, "wb") as f:
            f.write(body)
        print(out, len(body))


if __name__ == "__main__":
    main()
