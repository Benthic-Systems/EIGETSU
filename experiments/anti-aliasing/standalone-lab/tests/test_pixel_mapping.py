"""Exercise the actual screenshot channel assignments with synthetic pixels."""
import re
import subprocess
import tempfile
from pathlib import Path

source = (Path(__file__).resolve().parent.parent / "src" / "main.cpp").read_text()
assignments = re.findall(r"row\[x \* 3 \+ [012]\] = pixel\[[012]\];", source)
if len(assignments) != 3:
    raise SystemExit("Expected exactly three screenshot channel assignments")
program = """
#include <array>
#include <cassert>
int main() {
  const std::array<unsigned char, 4> pixel = {17, 83, 201, 255};
  std::array<unsigned char, 3> row = {};
  const int x = 0;
""" + "\n".join(assignments) + """
  assert(row[0] == 201 && row[1] == 83 && row[2] == 17);
}
"""
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    cpp, exe = root / "test.cpp", root / "test.exe"
    cpp.write_text(program, encoding="utf-8")
    subprocess.run(["g++", "-std=c++17", str(cpp), "-o", str(exe)], check=True)
    subprocess.run([str(exe)], check=True)
print("Synthetic RGBA to BMP BGR mapping passed")
