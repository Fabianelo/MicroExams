"""Combina las preguntas extraídas con sus respuestas y genera el banco JSON.

Uso:
    python3 tools/pdf-import/build.py <carpeta_salida> <id> "<título>"

Lee extracted.json (de extract.py) y todos los overlay*.json de la carpeta, y
escribe <id>.json listo para importar en la app. El español es el idioma
principal y el inglés queda como original (conmutador ES/EN).

Formato de overlay*.json: un objeto cuya clave es el número de pregunta.

  Preguntas de elegir opción (el texto y las opciones salen del PDF):
    "51": { "topic": "…", "answer": "B", "explanation": "…", "confidence": "alta" }
    "61": { "topic": "…", "answer": "AC", "explanation": "…" }        (varias respuestas)

  Preguntas con área de respuesta en imagen (HOTSPOT / DRAG DROP): se transcriben.
    "66": {
      "topic": "…", "type": "match",
      "code": "texto o código con huecos [1], [2] (opcional; se añade al enunciado)",
      "items": [
        { "en": "Blank [1]", "es": "Hueco [1]", "options": ["create", "list"], "answer": "A" }
      ],
      "explanation": "…"
    }
    "94": { "type": "match", "options": ["…"], "options_es": ["…"],     (opciones comunes)
            "items": [ { "en": "…", "es": "…", "answer": "A" } ], … }
    "93": { "type": "yesno", "statements": [ { "en": "…", "es": "…", "answer": false } ], … }
    "15": { "type": "order", "items": [ { "en": "…", "es": "…" } ], "answer": [2, 0, 1], … }

  Campos opcionales:
    "options_es"  traducción de "options" (misma longitud); si falta se usa "options".
    "exhibits"    números (desde 1) de las imágenes que son figuras necesarias para
                  responder; se muestran siempre. El resto de imágenes de una pregunta
                  transcrita solo se muestra al ver el original.
    "confidence"  "alta", "media" o "baja". Con "baja" se avisa en la explicación.

  "answer" admite letras ("A", "BD") o índices desde 0. En "order" es la lista de
  índices de "items" en el orden correcto.
"""

import base64
import json
import pathlib
import sys

TOPICS = [
    "Agentes",
    "Evaluación y observabilidad",
    "Modelos e IA generativa",
    "Procesamiento de documentos",
    "RAG y búsqueda",
    "Seguridad e IA responsable",
    "Voz y traducción",
]
MIME = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"}
LOW_CONFIDENCE = "Respuesta dudosa: no se ha podido confirmar con la documentación.\n\n"


def data_uri(path):
    mime = MIME[path.suffix.lstrip(".").lower()]
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def with_code(text, code):
    return f"{text}\n\n```\n{code.strip()}\n```" if code else text


def build_question(record, overlay, out):
    number = record["n"]
    es, en = record["es"], record["en"]
    code = overlay.get("code", "")
    question = {
        "id": f"q{number:03d}",
        "label": f"#{number}",
        "topic": overlay["topic"],
        "text": with_code(es["text"], code),
    }
    original = {"text": with_code(en["text"], code)}
    kind = overlay.get("type")

    if kind is None:
        if not en["options"]:
            raise ValueError("no tiene opciones en el PDF: hay que transcribirla (type, items…)")
        answer = overlay["answer"]
        several = isinstance(answer, (list, tuple)) or (isinstance(answer, str) and len(answer.strip()) > 1)
        question["type"] = "multiple" if several else "single"
        question["options"] = es["options"]
        question["answer"] = answer
        original["options"] = en["options"]
        if len(en["options"]) <= 2:
            question["fixedOrder"] = True  # series de Sí/No
    elif kind == "match":
        shared_en = overlay.get("options")
        shared_es = overlay.get("options_es", shared_en)
        question["type"] = "match"
        question["items"] = []
        original["items"] = []
        for item in overlay["items"]:
            options_en = item.get("options", shared_en)
            options_es = item.get("options_es", shared_es if "options" not in item else options_en)
            question["items"].append({"text": item["es"], "options": options_es, "answer": item["answer"]})
            original["items"].append({"text": item["en"], "options": options_en})
    elif kind == "yesno":
        question["type"] = "yesno"
        question["statements"] = [{"text": s["es"], "answer": s["answer"]} for s in overlay["statements"]]
        original["statements"] = [s["en"] for s in overlay["statements"]]
    elif kind == "order":
        question["type"] = "order"
        question["items"] = [item["es"] for item in overlay["items"]]
        question["answer"] = overlay["answer"]
        original["items"] = [item["en"] for item in overlay["items"]]
    else:
        raise ValueError(f'tipo no admitido: "{kind}"')

    # Formato de la pregunta en el examen, para poder practicar por tipos.
    if question["type"] == "yesno" or (kind is None and len(en["options"]) <= 2):
        question["format"] = "Sí / No"
    elif record["kind"] == "dragdrop":
        question["format"] = "Arrastrar y soltar"
    elif record["kind"] == "hotspot":
        question["format"] = "Desplegables"

    images = [data_uri(out / "img" / name) for name in record["images"]]
    if kind is None:
        shown, original_only = images, []
    else:
        exhibits = {int(i) for i in overlay.get("exhibits", [])}
        shown = [img for index, img in enumerate(images, 1) if index in exhibits]
        original_only = [img for index, img in enumerate(images, 1) if index not in exhibits]
    if shown:
        question["images"] = shown
    if original_only:
        original["images"] = shown + original_only

    explanation = overlay.get("explanation", "").strip()
    if overlay.get("confidence") == "baja":
        explanation = LOW_CONFIDENCE + explanation
    question["explanation"] = explanation
    if record["case"]:
        question["caseStudy"] = "case"
    question["original"] = original
    return question


def main():
    out = pathlib.Path(sys.argv[1])
    bank_id, title = sys.argv[2], sys.argv[3]
    data = json.loads((out / "extracted.json").read_text(encoding="utf-8"))
    overlay = {}
    for path in sorted(out.glob("overlay*.json")):
        overlay.update(json.loads(path.read_text(encoding="utf-8")))

    questions, problems, missing = [], [], []
    for record in data["questions"]:
        entry = overlay.get(str(record["n"]))
        if entry is None:
            missing.append(record["n"])
            continue
        try:
            if entry.get("topic") not in TOPICS:
                raise ValueError(f'tema no válido: "{entry.get("topic")}"')
            questions.append(build_question(record, entry, out))
        except (KeyError, ValueError) as err:
            problems.append(f"Pregunta {record['n']}: {err}")

    if problems:
        sys.exit("\n".join(problems))

    doubtful = sum(1 for n, e in overlay.items() if e.get("confidence") == "baja")
    bank = {
        "id": bank_id,
        "title": title,
        "description": (
            f"{len(questions)} preguntas en español con el original en inglés. "
            "Los PDF de origen no incluían las respuestas: las de este banco están razonadas "
            "con la documentación de Microsoft y no son oficiales."
        ),
        "language": "es",
        "originalLanguage": "en",
        "passPercent": 70,
        "questions": questions,
    }
    if any(q.get("caseStudy") for q in questions):
        case = data["caseStudy"]
        bank["caseStudies"] = [
            {
                "id": "case",
                "title": "Contoso, Ltd",
                "content": case["es"],
                "original": {"title": "Contoso, Ltd", "content": case["en"]},
            }
        ]
    target = out / f"{bank_id}.json"
    target.write_text(json.dumps(bank, ensure_ascii=False), encoding="utf-8")
    print(f"{target}: {len(questions)} preguntas, {target.stat().st_size / 1e6:.1f} MB")
    print(f"Respuestas marcadas como dudosas: {doubtful}")
    if missing:
        print(f"Sin respuesta en overlay ({len(missing)}): {missing}")


if __name__ == "__main__":
    main()
