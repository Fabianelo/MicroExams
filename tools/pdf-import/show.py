"""Muestra preguntas ya extraídas, para revisarlas o preparar sus respuestas.

Uso:
    python3 tools/pdf-import/show.py <carpeta_salida> <desde> <hasta> [en|es]
"""

import json
import pathlib
import sys


def main():
    out = pathlib.Path(sys.argv[1])
    first, last = int(sys.argv[2]), int(sys.argv[3])
    lang = sys.argv[4] if len(sys.argv) > 4 else "en"
    data = json.loads((out / "extracted.json").read_text(encoding="utf-8"))
    for q in data["questions"]:
        if not first <= q["n"] <= last:
            continue
        marks = [q["kind"]] + (["caso de estudio"] if q["case"] else []) + q["images"]
        print(f"\n=== {q['n']} [{', '.join(marks)}]")
        print(q[lang]["text"])
        for index, option in enumerate(q[lang]["options"]):
            print(f"   {chr(65 + index)}. {option}")


if __name__ == "__main__":
    main()
