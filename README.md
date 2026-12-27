# MicroExams

Aplicación web pensada para el móvil con la que practicar preguntas de exámenes de certificación de Microsoft.

Es una PWA estática: no tiene backend, no necesita compilación ni dependencias, se puede instalar en la pantalla de inicio y funciona sin conexión. El progreso y los bancos importados se guardan únicamente en el dispositivo.

## Qué hace

- **Modo práctica**: corrección y explicación después de cada pregunta.
- **Modo examen**: sin corrección hasta el final, con cronómetro y nota.
- **Tipos de pregunta**: respuesta única, respuesta múltiple, Sí/No por afirmación, ordenar pasos, emparejar o desplegables, y casos de estudio compartidos por varias preguntas.
- **Filtros**: por tema, por tipo de pregunta (respuesta única, Sí/No, arrastrar y soltar, casos de estudio…), solo preguntas no vistas o solo falladas; cantidad de preguntas y barajado configurables.
- **Preguntas bilingües**: un conmutador ES/EN muestra la traducción o el texto original de cada pregunta.
- **Seguimiento**: preguntas vistas, porcentaje de acierto, historial de intentos y repaso de las falladas.
- **Varios tests en curso**: cada test se guarda automáticamente y se puede continuar más tarde; puede haber varios a la vez, también del mismo banco.

## Ponerla en marcha

Requiere Node.js 20 o superior solo para el servidor de desarrollo y las pruebas.

```bash
npm start          # http://localhost:8080
npm run start:lan  # accesible desde el móvil en la misma red wifi
npm test           # pruebas de la lógica de preguntas
```

Para instalarla en el móvil como aplicación hace falta servirla por HTTPS (ver [Publicación](#publicación)). Con `start:lan` se puede usar desde el navegador del móvil, pero sin instalación ni modo sin conexión.

## Bancos incluidos

- **Permiso A2 · Normativa de motocicletas** ([exams/permiso-a2.json](exams/permiso-a2.json)): preguntas propias, no oficiales de la DGT, redactadas a partir del texto consolidado del BOE (Reglamento General de Conductores, Reglamento General de Circulación y Ley sobre Tráfico). Cada pregunta enlaza al artículo en el que se basa. La normativa cambia: conviene revisarlas cuando se modifiquen esas normas.

## Añadir preguntas

Hay dos formas de cargar un banco de preguntas:

| Forma | Cómo | Dónde quedan las preguntas |
| --- | --- | --- |
| **Importar** | Botón «Elegir archivo JSON» de la pantalla de inicio | Solo en ese dispositivo |
| **Incluir en la app** | Copiar el archivo a `exams/` y añadir su nombre a `exams/index.json` | En el repositorio y en el sitio publicado |

> **Importante:** todo lo que esté en `exams/` es visible para cualquiera que pueda acceder al repositorio o al sitio publicado. Si las preguntas no se pueden difundir, usa la importación. Las carpetas `pdfs/` y `private/` están en `.gitignore` para guardar el material de origen sin subirlo.

### Formato del banco

Un banco es un archivo JSON como este:

```json
{
  "id": "az-900",
  "title": "AZ-900 · Fundamentos de Azure",
  "description": "Texto opcional que se muestra en la lista.",
  "passPercent": 70,
  "timeLimitMinutes": 45,
  "caseStudies": [
    { "id": "contoso", "title": "Contoso", "content": "Texto del escenario…" }
  ],
  "questions": []
}
```

Solo `title` y `questions` son obligatorios. Campos comunes a todas las preguntas:

| Campo | Obligatorio | Descripción |
| --- | --- | --- |
| `type` | Sí* | `single`, `multiple`, `yesno`, `order` o `match` |
| `text` | Sí | Enunciado |
| `id` | No | Identificador único. Si falta se usa la posición (`q1`, `q2`…); conviene indicarlo para no perder el progreso al reordenar |
| `topic` | No | Tema, para filtrar y ver resultados por tema |
| `explanation` | No | Explicación que se muestra al corregir |
| `reference` | No | Enlace `https://` a la documentación |
| `images` | No | Lista de imágenes `https://`, `data:image/…;base64,…` o rutas relativas a `exams/`. También se admite `image` con una sola |
| `label` | No | Etiqueta corta junto al tema; por ejemplo, el número de la pregunta en el material de origen (`"#51"`) |
| `original` | No | Textos en el idioma original (ver [Preguntas bilingües](#preguntas-bilingües)) |
| `caseStudy` | No | `id` del caso de estudio al que pertenece |
| `format` | No | Formato de la pregunta en el examen, para practicar por tipos (por ejemplo, `"Arrastrar y soltar"`). Si falta, se deduce de `type` |
| `fixedOrder` | No | `true` para no barajar sus opciones (por ejemplo, «Todas las anteriores») |

\* Si se omite, se deduce `single`, `multiple` o `yesno` a partir del contenido.

En los enunciados, opciones y explicaciones se puede usar `` `código` `` en línea, bloques entre ```` ``` ```` y una línea en blanco para separar párrafos. El contenido siempre se muestra como texto, nunca como HTML.

Las respuestas se indican con letras (`"A"`, `"BD"`, `["A", "C"]`) o con índices que empiezan en 0 (`0`, `[0, 2]`).

**Respuesta única y múltiple**

```json
{ "type": "single", "text": "¿…?", "options": ["Uno", "Dos", "Tres"], "answer": "B" }
{ "type": "multiple", "text": "¿Qué dos…?", "options": ["Uno", "Dos", "Tres", "Cuatro"], "answer": ["A", "D"] }
```

**Sí / No por afirmación**

```json
{
  "type": "yesno",
  "text": "Indica si cada afirmación es correcta.",
  "statements": [
    { "text": "Primera afirmación", "answer": true },
    { "text": "Segunda afirmación", "answer": false }
  ]
}
```

**Ordenar** — `answer` contiene los elementos en el orden correcto. Los elementos que no aparecen en `answer` actúan como distractores.

```json
{ "type": "order", "text": "Ordena los pasos.", "items": ["Paso X", "Paso Y", "Paso Z", "Sobra"], "answer": [1, 0, 2] }
```

**Emparejar o desplegables** — las opciones pueden ser comunes (`options` en la pregunta) o propias de cada elemento (`options` en el elemento).

```json
{
  "type": "match",
  "text": "Relaciona cada servicio con su modelo.",
  "options": ["IaaS", "PaaS", "SaaS"],
  "items": [
    { "text": "Azure Virtual Machines", "answer": "A" },
    { "text": "Microsoft 365", "answer": "C" }
  ]
}
```

### Preguntas bilingües

Cada pregunta puede llevar en `original` sus textos en otro idioma. Cuando un banco tiene originales, aparece un conmutador para alternar entre ambos idiomas en las preguntas, en el caso de estudio y en la revisión de resultados. La corrección no cambia: solo cambian los textos.

```json
{
  "language": "es",
  "originalLanguage": "en",
  "questions": [
    {
      "type": "single",
      "text": "¿Qué servicio…?",
      "options": ["Uno", "Dos"],
      "answer": "B",
      "original": { "text": "Which service…?", "options": ["One", "Two"] }
    }
  ]
}
```

`original` admite `text`, `images` y, según el tipo, `options`, `statements` (lista de textos) o `items` (lista de textos, o de objetos `{ "text", "options" }` en las de emparejar). Las listas deben tener los mismos elementos y en el mismo orden que la pregunta. Lo que no se indique se muestra en el idioma principal. Los casos de estudio admiten `original` con `title` y `content`. `language` y `originalLanguage` son las etiquetas del conmutador (`es` y `en` por defecto).

[docs/ejemplo-banco.json](docs/ejemplo-banco.json) contiene un ejemplo completo con todos los tipos; no forma parte de la app. Al importar un archivo no válido, la app indica qué pregunta falla y por qué.

### Convertir un examen desde PDF

[tools/pdf-import/](tools/pdf-import/) convierte en un banco bilingüe los PDF de un examen: el original en inglés y su traducción al español (el PDF cuyo nombre termina en `ES.pdf`). Requiere Python y PyMuPDF (`pip install pymupdf`).

```bash
python3 tools/pdf-import/extract.py pdfs private/ai-103      # texto, opciones e imágenes
python3 tools/pdf-import/show.py private/ai-103 1 20         # revisar lo extraído
python3 tools/pdf-import/build.py private/ai-103 ai-103 "AI-103 · Preguntas de práctica"
```

El resultado, `private/ai-103/ai-103.json`, se importa desde la pantalla de inicio. Lleva las imágenes incrustadas, así que no depende de ningún otro archivo.

Los PDF no traen las respuestas. Se escriben aparte, en uno o varios `overlay*.json` de la misma carpeta, junto con el tema, la explicación y la transcripción de las preguntas cuya zona de respuesta es una imagen (desplegables, arrastrar y soltar). El formato está descrito al principio de [build.py](tools/pdf-import/build.py). Para corregir una respuesta, cámbiala en el overlay y vuelve a ejecutar `build.py`; al reimportar el banco se conserva el progreso.

El extractor está ajustado a la maquetación de esos PDF, y la detección del caso de estudio es específica del examen AI-103. Otro examen puede necesitar ajustes en [extract.py](tools/pdf-import/extract.py).

### Puntuación

Las preguntas de respuesta única, múltiple y de ordenar valen un punto y son todo o nada. Las de Sí/No y de emparejar valen un punto por apartado, así que admiten acierto parcial. La nota es el porcentaje de puntos obtenidos y se aprueba con `passPercent` (70 % por defecto). Es una aproximación: la escala oficial de Microsoft (700 sobre 1000) no es un porcentaje directo.

## Publicación

La app son archivos estáticos, así que sirve cualquier alojamiento con HTTPS. Con GitHub Pages: **Settings → Pages → Deploy from a branch**, rama `main` y carpeta `/ (root)`. Todas las rutas son relativas, por lo que funciona tanto en un dominio propio como en `usuario.github.io/MicroExams/`.

Tras publicar una versión nueva, los dispositivos que ya tenían la app la reciben en segundo plano y la muestran la siguiente vez que se abre.

## Estructura

```
index.html            Página única
css/styles.css        Estilos (tema claro y oscuro)
js/exam.js            Validación de bancos, sesiones y corrección (sin DOM)
js/store.js           Almacenamiento local y carga de bancos
js/question.js        Controles de respuesta para cada tipo de pregunta
js/views/             Pantallas: inicio, configuración, test y resultados
sw.js                 Service worker (uso sin conexión)
exams/                Bancos incluidos en la app
docs/                 Banco de ejemplo con todos los tipos de pregunta
tools/                Servidor de desarrollo, generador de iconos y conversor de PDF
tests/                Pruebas de js/exam.js
```

Al añadir un archivo JavaScript o CSS nuevo, inclúyelo también en la lista `SHELL` de [sw.js](sw.js) para que esté disponible sin conexión.
