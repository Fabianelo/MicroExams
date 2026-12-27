"""Extrae las preguntas de los PDF de un examen (original en inglés y traducción).

Uso:
    python3 tools/pdf-import/extract.py <carpeta_pdf> <carpeta_salida>

Los PDF cuyo nombre termina en "ES.pdf" se tratan como traducción al español;
el resto, como original en inglés. Genera en la carpeta de salida:

    extracted.json   texto y opciones de cada pregunta en ambos idiomas
    img/             imágenes de las preguntas (áreas de respuesta y figuras)

Los PDF no incluyen las respuestas: se añaden después en overlay*.json y se
combinan con build.py. Requiere PyMuPDF (pip install pymupdf).
"""

import json
import pathlib
import re
import sys

import pymupdf

HEADER = re.compile(r"^(?:Question|Pregunta) #(\d+)")
OPTION = re.compile(r"^([A-H])\.\s+(.*)$")
NOISE = re.compile(
    r"Previous Questions|Next Questions|Viewing page|Viewing questions|Browse atleast"
    r"|^(?:Topic|Tema) \d+$|^Página \d+\b|\(traducción al español\)$"
    r"|ExamTopics|^Navegue al menos|^Parte \d+ ·"
)
KIND_MARKS = {"HOTSPOT": "hotspot", "DRAG DROP": "dragdrop"}
SENTENCE_END = (".", ":", "?", "!", ")", "”", '"', ";")
CASE_END = re.compile(r"(sold by|que vende|vendidos por) Contoso\.$")
CASE_START = re.compile(r"^Contoso, Ltd\b")
SERIES_NOTE = re.compile(
    r"^(Note: This section contains.*?Review Screen\.|Nota: Esta sección contiene.*?Pantalla de revisión\.)\s*",
    re.S | re.I,
)
POINTS_NOTE = re.compile(r"^(NOTE|NOTA): (Each correct|Cada selección)", re.I)
MIN_IMAGE = (40, 20)
OPTION_INDENT = 3
PARAGRAPH_GAP = 9
LONG_LINE = 60


def page_items(page):
    """Líneas de texto e imágenes de una página, en orden de lectura."""
    items = []
    for block in page.get_text("dict")["blocks"]:
        x0, y0, x1, y1 = block["bbox"]
        if block["type"] == 1:
            if x1 - x0 > MIN_IMAGE[0] and y1 - y0 > MIN_IMAGE[1]:
                items.append({"img": block, "y": y0, "x0": x0})
            continue
        for line in block["lines"]:
            text = "".join(span["text"] for span in line["spans"]).strip()
            if text:
                lx0, ly0, lx1, ly1 = line["bbox"]
                items.append({"text": text, "y": ly0, "y1": ly1, "x0": lx0, "x1": lx1})
    items.sort(key=lambda i: (round(i["y"]), i["x0"]))
    return items


def read_pdf(path, store):
    """Reparte las líneas e imágenes del PDF entre sus preguntas."""
    pages = [(page.number, page_items(page)) for page in pymupdf.open(path)]
    # Los márgenes son los mismos en todo el documento.
    body = [i for _, items in pages for i in items if "text" in i and not NOISE.search(i["text"])]
    right = max((i["x1"] for i in body), default=0)
    left = min((i["x0"] for i in body if len(i["text"]) > 30), default=0)

    current = None
    previous = None
    for number, items in pages:
        for item in items:
            if "img" in item:
                if current is not None:
                    current["images"].append(item["img"])
                    current["lines"].append({"text": "[[IMG]]", "indent": 0, "full": False, "gap": 99})
                continue
            match = HEADER.match(item["text"])
            if match:
                current = {"lines": [], "images": []}
                store[int(match.group(1))] = current
                previous = None
                continue
            if current is None or NOISE.search(item["text"]):
                continue
            same_page = previous is not None and previous["page"] == number
            current["lines"].append(
                {
                    "text": item["text"],
                    "indent": item["x0"] - left,
                    "full": item["x1"] > right - 45,
                    "gap": item["y"] - previous["y1"] if same_page else 0,
                }
            )
            previous = {"y1": item["y1"], "page": number}


def paragraphs(lines):
    """Une las líneas partidas por el ancho de página y separa las opciones."""
    paras, options = [], []
    join_next = soft = False
    in_options = False
    for line in lines:
        text = line["text"]
        special = text.startswith(("•", "[[IMG"))
        option = OPTION.match(text) if line["indent"] > OPTION_INDENT else None
        if option:
            in_options = True
            options.append(option.group(2))
            continue
        if in_options and not special and line["indent"] > OPTION_INDENT:
            options[-1] += " " + text
            continue
        in_options = False
        blank = line["gap"] > PARAGRAPH_GAP
        # Una línea que no llega al margen solo continúa si la siguiente empieza en minúscula.
        continues = join_next and not blank and not special and (not soft or text[0].islower())
        if paras and continues:
            paras[-1]["text"] += " " + text
        else:
            paras.append({"text": text, "blank": blank})
        unfinished = len(text) > LONG_LINE and not text.endswith(SENTENCE_END)
        # Tras un punto final no se une aunque la línea llegue al margen: empieza otra frase.
        closed = text.endswith((".", "?", "!", ":"))
        join_next = ((line["full"] and not closed) or unfinished) and not text.startswith("[[IMG")
        soft = not line["full"]
    return paras, options


def to_text(paras):
    out = ""
    for para in paras:
        if out:
            # Las viñetas quedan pegadas a su lista; el resto son párrafos.
            out += "\n" if para["text"].startswith("•") else "\n\n"
        out += para["text"]
    return out.strip()


def clean(raw):
    """Devuelve (texto de la pregunta, opciones, tipo, párrafos del caso de estudio)."""
    paras, options = paragraphs(raw["lines"])
    paras = [p for p in paras if not p["text"].startswith("[[IMG")]
    kind = "choice"
    if paras and paras[0]["text"] in KIND_MARKS:
        kind = KIND_MARKS[paras.pop(0)["text"]]
    elif paras and paras[0]["text"].isupper() and len(paras[0]["text"]) < 25:
        paras.pop(0)  # marca traducida (por ejemplo, "ARRASTRAR Y SOLTAR")

    case = None
    ends = [i for i, p in enumerate(paras) if CASE_END.search(p["text"])]
    starts = [i for i, p in enumerate(paras) if CASE_START.match(p["text"])]
    if ends and starts:
        case = paras[max(0, starts[0] - 2) : ends[-1] + 1]
        paras = paras[ends[-1] + 1 :]

    paras = [p for p in paras if not POINTS_NOTE.match(p["text"])]
    text = SERIES_NOTE.sub("", to_text(paras)).strip()
    return text, options, kind, case


def main():
    source, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    (out / "img").mkdir(parents=True, exist_ok=True)
    files = sorted(source.glob("*.pdf"))
    raw = {"en": {}, "es": {}}
    for path in files:
        read_pdf(path, raw["es" if path.stem.endswith("ES") else "en"])

    questions = []
    case_study = {}
    for number in sorted(raw["en"]):
        record = {"n": number, "images": []}
        for lang in ("en", "es"):
            if number not in raw[lang]:
                sys.exit(f"Falta la pregunta {number} en el PDF en '{lang}'.")
            text, options, kind, case = clean(raw[lang][number])
            record[lang] = {"text": text, "options": options}
            if lang == "en":
                record["kind"] = kind
            record["case"] = record.get("case", False) or case is not None
            # Se conserva la copia del caso con mejor formato (la que trae viñetas).
            bullets = sum(p["text"].startswith("•") for p in case) if case else -1
            if bullets > case_study.get(lang, {}).get("bullets", -1):
                case_study[lang] = {"bullets": bullets, "content": to_text(case)}
        for index, image in enumerate(raw["en"][number]["images"], 1):
            name = f"q{number:03d}-{index}.{image['ext']}"
            (out / "img" / name).write_bytes(image["image"])
            record["images"].append(name)
        if len(record["en"]["options"]) != len(record["es"]["options"]):
            sys.exit(f"La pregunta {number} tiene distinto número de opciones en cada idioma.")
        questions.append(record)

    result = {
        "caseStudy": {lang: data["content"] for lang, data in case_study.items()},
        "questions": questions,
    }
    (out / "extracted.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    kinds = {}
    for q in questions:
        kinds[q["kind"]] = kinds.get(q["kind"], 0) + 1
    print(f"{len(questions)} preguntas: {kinds}; con caso de estudio: {sum(q['case'] for q in questions)}")


if __name__ == "__main__":
    main()
