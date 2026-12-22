#!/usr/bin/env python3
"""Gera o catálogo de exercícios do Supineiro a partir do wger (https://wger.de).

Uso (a partir da raiz do repositório):
    python3 -I tools/exercise-catalog/build_catalog.py --cache /caminho/para/cache

O que faz:
  1. Baixa (ou reaproveita do cache) exerciseinfo, exerciseimage e video da API pública do wger.
  2. Mantém só os exercícios listados em names_pt_br.py (nome revisado em português do Brasil).
  3. Filtra as mídias de origem confiável (ver TRUSTED_*) e converte até 2 imagens por exercício para WebP (480 px) e o vídeo principal para MP4 curto,
     sem som e em loop (faz o papel do GIF), em apps/web/public/exercicios/.
  4. Escreve apps/api/prisma/exercises/catalog.json e apps/web/public/exercicios/CREDITOS.md.

Licenças: os dados e as mídias do wger são CC-BY-SA 3/4, CC-BY 4 ou CC0, com autor por arquivo.
As mídias convertidas continuam sob a licença original (compartilha igual), com crédito no app.
Precisa de: ffmpeg, cwebp e magick (ImageMagick) no PATH.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
MEDIA_DIR = ROOT / 'apps/web/public/exercicios'
CATALOG_FILE = ROOT / 'apps/api/prisma/exercises/catalog.json'
API = 'https://wger.de/api/v2'
USER_AGENT = 'shapeiro-catalog-builder/1.0'

MUSCLES = {
    1: 'BICEPS', 2: 'ANTERIOR_DELTOID', 3: 'SERRATUS', 4: 'PECTORALS', 5: 'TRICEPS', 6: 'RECTUS_ABDOMINIS',
    7: 'GASTROCNEMIUS', 8: 'GLUTES', 9: 'TRAPEZIUS', 10: 'QUADRICEPS', 11: 'HAMSTRINGS', 12: 'LATS',
    13: 'BRACHIALIS', 14: 'OBLIQUES', 15: 'SOLEUS',
}
EQUIPMENT = {
    1: 'BARBELL', 2: 'EZ_BAR', 3: 'DUMBBELL', 4: 'MAT', 5: 'SWISS_BALL', 6: 'PULL_UP_BAR', 7: 'BODYWEIGHT',
    8: 'BENCH', 9: 'INCLINE_BENCH', 10: 'KETTLEBELL', 11: 'RESISTANCE_BAND', 12: 'CABLE',
}
# Equipamentos que o wger não tem, deduzidos do nome revisado.
EQUIPMENT_BY_NAME = [
    (('máquina', 'leg press', 'hack', 'cadeira ', 'mesa flexora', 'voador', 'graviton', 'peck deck', 'flexora em pé', 'pêndulo'), 'MACHINE'),
    (('smith',), 'SMITH'),
    (('trx', 'argolas'), 'TRX'),
    (('medicine ball', 'wall ball'), 'MEDICINE_BALL'),
    (('com rolo',), 'FOAM_ROLLER'),
    (('step', 'caixote'), 'BOX'),
    (('anilha',), 'PLATE'),
    (('esteira', 'bicicleta'), 'CARDIO_MACHINE'),
]
CATEGORIES = {
    'Abs': 'ABS', 'Arms': 'ARMS', 'Back': 'BACK', 'Calves': 'CALVES', 'Cardio': 'CARDIO', 'Chest': 'CHEST',
    'Legs': 'LEGS', 'Shoulders': 'SHOULDERS',
}
LICENSES = {1: 'CC-BY-SA-3.0', 2: 'CC-BY-SA-4.0', 3: 'CC0-1.0', 4: 'CC-BY-4.0', 5: 'ODbL-1.0'}
# Só mídias com origem confiável (revisão de 2026-12-13, ADR-008). No wger qualquer usuário pode
# enviar arquivo e marcar a licença; várias imagens coloridas vieram de sites comerciais (uma com marca
# d'água) ou de bancos sem licença (free-exercise-db). Ficam:
#   - as ilustrações da Everkinetic, liberadas em CC-BY-SA pelo próprio autor, e as do wger;
#   - os vídeos gravados para o wger pelos autores abaixo (material original, mesma academia).
TRUSTED_IMAGE_AUTHORS = {'Everkinetic', 'wger.de'}
TRUSTED_VIDEO_AUTHORS = {'Goulart', 'gustavo5'}
EXCLUDED_VIDEO_EXERCISES = {379}  # vídeo é uma ilustração renderizada, não gravação original


def trusted_image(row: dict) -> bool:
    author = (row.get('license_author') or '').strip()
    # As 3 imagens de licença 1 sem autor são originais da Everkinetic (mesmo traço e nome de arquivo).
    return author in TRUSTED_IMAGE_AUTHORS or (row['license'] == 1 and not author and not row.get('is_ai_generated'))


def trusted_video(row: dict) -> bool:
    return (row.get('license_author') or '').strip() in TRUSTED_VIDEO_AUTHORS and row['exercise'] not in EXCLUDED_VIDEO_EXERCISES


MAX_IMAGES = 2
VIDEO_SECONDS = 8


def load_names() -> dict[int, tuple[str, str | None]]:
    spec = importlib.util.spec_from_file_location('names_pt_br', HERE / 'names_pt_br.py')
    module = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(module)
    return module.NAMES


def fetch(url: str, target: Path) -> Path:
    if target.exists() and target.stat().st_size > 0:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=120) as response, open(target, 'wb') as out:
        shutil.copyfileobj(response, out)
    time.sleep(0.2)  # educado com o servidor do wger
    return target


def fetch_json(endpoint: str, cache: Path) -> list[dict]:
    path = fetch(f'{API}/{endpoint}/?limit=5000', cache / f'{endpoint}.json')
    return json.loads(path.read_text())['results']


def authors(row: dict) -> list[str]:
    names = [row.get('license_author') or '', *row.get('author_history', [])]
    seen: list[str] = []
    for name in (n.strip() for n in names):
        if name and name not in seen:
            seen.append(name)
    return seen or ['Colaboradores do wger']


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def convert_image(source: Path, target: Path) -> None:
    if source.suffix.lower() == '.gif':
        run(['magick', str(source), '-coalesce', '-resize', '480x480>', '-quality', '70', str(target)])
        return
    flat = target.with_suffix('.tmp.png')
    run(['magick', str(source) + '[0]', '-background', 'white', '-flatten', '-resize', '480x480>', str(flat)])
    run(['cwebp', '-quiet', '-q', '72', str(flat), '-o', str(target)])
    flat.unlink()


def convert_video(source: Path, target: Path) -> None:
    run([
        'ffmpeg', '-y', '-loglevel', 'error', '-i', str(source), '-t', str(VIDEO_SECONDS), '-an',
        '-vf', 'scale=480:-2:flags=lanczos,fps=24', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
        '-crf', '30', '-preset', 'slow', '-movflags', '+faststart', str(target),
    ])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', required=True, type=Path, help='pasta para os downloads do wger')
    args = parser.parse_args()
    cache: Path = args.cache.resolve()
    for tool in ('ffmpeg', 'cwebp', 'magick'):
        if not shutil.which(tool):
            print(f'Falta a ferramenta {tool} no PATH.', file=sys.stderr)
            return 1

    names = load_names()
    info = {row['id']: row for row in fetch_json('exerciseinfo', cache)}
    images: dict[int, list[dict]] = {}
    for row in fetch_json('exerciseimage', cache):
        images.setdefault(row['exercise'], []).append(row)
    videos: dict[int, list[dict]] = {}
    for row in fetch_json('video', cache):
        videos.setdefault(row['exercise'], []).append(row)

    if MEDIA_DIR.exists():
        for old in MEDIA_DIR.iterdir():
            if old.suffix in ('.webp', '.mp4'):
                old.unlink()
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)

    catalog: list[dict] = []
    credits: list[str] = []
    for wger_id, (name, category_override) in sorted(names.items(), key=lambda item: item[1][0]):
        exercise = info.get(wger_id)
        if not exercise:
            print(f'aviso: exercício {wger_id} sumiu do wger, ficou de fora', file=sys.stderr)
            continue
        name_en = next((t['name'] for t in exercise['translations'] if t['language'] == 2), None)
        equipment = [EQUIPMENT[e['id']] for e in exercise['equipment'] if e['id'] in EQUIPMENT]
        lowered = name.lower()
        for needles, key in EQUIPMENT_BY_NAME:
            if any(needle in lowered for needle in needles) and key not in equipment:
                equipment.append(key)
        if len(equipment) > 1 and 'BODYWEIGHT' in equipment:
            equipment.remove('BODYWEIGHT')

        media: list[dict] = []
        picked = sorted((r for r in images.get(wger_id, []) if trusted_image(r)), key=lambda r: (not r['is_main'], r['id']))[:MAX_IMAGES]
        for position, row in enumerate(picked):
            ext = row['image'].rsplit('.', 1)[-1].lower()
            source = fetch(row['image'], cache / 'images' / f"{row['uuid']}.{ext}")
            filename = f'{wger_id}-{position + 1}.webp'
            convert_image(source, MEDIA_DIR / filename)
            media.append({'kind': 'IMAGE', 'file': filename, 'mimeType': 'image/webp',
                          'license': LICENSES.get(row['license'], 'CC-BY-SA-4.0'), 'authors': authors(row),
                          'sourceUrl': row['image'], 'aiGenerated': bool(row.get('is_ai_generated'))})
        video_rows = sorted((r for r in videos.get(wger_id, []) if trusted_video(r)), key=lambda r: (not r['is_main'], r['id']))[:1]
        for row in video_rows:
            source = fetch(row['video'], cache / 'videos' / f"{row['uuid']}.mp4")
            filename = f'{wger_id}.mp4'
            convert_video(source, MEDIA_DIR / filename)
            media.append({'kind': 'VIDEO', 'file': filename, 'mimeType': 'video/mp4',
                          'license': LICENSES.get(row['license'], 'CC-BY-SA-4.0'), 'authors': authors(row),
                          'sourceUrl': row['video'], 'aiGenerated': False})
        # Sem mídia confiável o exercício entra assim mesmo (os dados são livres); a academia pode enviar a sua.
        for item in media:
            item['sizeBytes'] = (MEDIA_DIR / item['file']).stat().st_size

        license_short = exercise['license']['short_name'] if isinstance(exercise['license'], dict) else 'CC-BY-SA 4'
        catalog.append({
            'externalId': f"wger:{exercise['uuid']}",
            'name': name,
            'nameEn': name_en,
            'category': category_override or CATEGORIES.get(exercise['category']['name'], 'LEGS'),
            'primaryMuscles': [MUSCLES[m['id']] for m in exercise['muscles'] if m['id'] in MUSCLES],
            'secondaryMuscles': [MUSCLES[m['id']] for m in exercise['muscles_secondary'] if m['id'] in MUSCLES],
            'equipment': equipment,
            'credit': {
                'source': 'wger',
                'sourceUrl': f'https://wger.de/exercise/{wger_id}/view/',
                'license': license_short.replace(' ', '-') + ('.0' if license_short[-1].isdigit() else ''),
                'authors': authors(exercise),
            },
            'media': media,
        })
        media_credits = '; '.join(f"{m['file']}: {', '.join(m['authors'])} ({m['license']})" for m in media) or 'sem mídia'
        credits.append(f"- **{name}** ({name_en}) — dados: {', '.join(authors(exercise))}; mídia: {media_credits}. "
                       f"Fonte: https://wger.de/exercise/{wger_id}/view/")

    CATALOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    CATALOG_FILE.write_text(json.dumps({'source': 'wger.de', 'generatedAt': time.strftime('%Y-%m-%d'),
                                        'exercises': catalog}, ensure_ascii=False, indent=1) + '\n')
    (MEDIA_DIR / 'CREDITOS.md').write_text(
        '# Créditos das imagens e vídeos de exercícios\n\n'
        'Dados e mídias vindos do [wger](https://wger.de), um projeto livre de treino. Cada arquivo mantém a licença '
        'original (CC-BY-SA 3.0/4.0, CC-BY 4.0 ou CC0) e os autores listados abaixo. As mídias foram reduzidas e '
        'convertidas (WebP/MP4 sem som, até 8 s); por serem obras derivadas de material CC-BY-SA, continuam sob a mesma '
        'licença. Os nomes em português são tradução revisada pelo projeto Shapeiro.\n\n' + '\n'.join(credits) + '\n')
    total = sum(m['sizeBytes'] for e in catalog for m in e['media'])
    print(f'{len(catalog)} exercícios, {sum(len(e["media"]) for e in catalog)} mídias, {total / 1e6:.1f} MB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
