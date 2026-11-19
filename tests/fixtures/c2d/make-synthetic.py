# Writes the two small SQLite files src/c2d/sqlite.test.ts reads (run: python3 -I make-synthetic.py).
# synthetic.sqlite: 1024-byte pages, UTF-8, a table deep enough for interior pages, blobs that
# spill over several overflow pages, every integer width, floats, NULLs and an INTEGER PRIMARY KEY.
# synthetic-utf16.sqlite: the same kind of table in UTF-16le.
import os, sqlite3

here = os.path.dirname(os.path.abspath(__file__))

def blob(n, seed):
    return bytes((i * 31 + seed) % 251 for i in range(n))

def make(name, encoding, page):
    path = os.path.join(here, name)
    if os.path.exists(path):
        os.remove(path)
    c = sqlite3.connect(path)
    c.execute(f"PRAGMA encoding='{encoding}'")
    c.execute(f"PRAGMA page_size={page}")
    c.execute("CREATE TABLE things(id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT, -- a, (comment)\n n INT, f REAL, data BLOB)")
    ints = [0, 1, -1, 127, -128, 300, -300, 70000, -70000, 2**31 + 5, -(2**31) - 5, 2**40 + 7, 2**50 + 3]
    for i in range(1, 301):
        n = ints[i % len(ints)] if i % 7 else None
        data = blob(5000 + i, i) if i in (10, 150, 299) else (blob(i % 40, i) if i % 5 else None)
        c.execute("INSERT INTO things(label, n, f, data) VALUES (?,?,?,?)", (f"row {i} é中", n, i / 8 + 0.1, data))
    c.commit()
    c.close()

make("synthetic.sqlite", "UTF-8", 1024)
make("synthetic-utf16.sqlite", "UTF-16le", 1024)
