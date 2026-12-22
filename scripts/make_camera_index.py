import gzip
import sys
from pathlib import Path

def main():
    if len(sys.argv) < 3:
        print("Usage: python make_camera_index.py <input.html> <output.h> [symbol_name]")
        sys.exit(1)

    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    sym = sys.argv[3] if len(sys.argv) > 3 else "index_ov2640_html_gz"

    compressed = gzip.compress(src.read_bytes(), mtime=0)

    lines = [
        "#pragma once",
        "#include <stddef.h>",
        "#include <stdint.h>",
        "",
        f"#define {sym}_len {len(compressed)}",
        f"static const uint8_t {sym}[] = {{",
    ]

    for i in range(0, len(compressed), 12):
        chunk = ", ".join(f"0x{b:02x}" for b in compressed[i:i + 12])
        lines.append(f"  {chunk},")

    lines.append("};")
    dst.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {len(compressed)} bytes to {dst} as {sym}")

if __name__ == "__main__":
    main()
