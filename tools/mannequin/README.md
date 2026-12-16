# Pacote do manequim 3D

Gera `apps/web/public/mannequin/body.bin` e `body.json` (malha do corpo + deformações) a partir dos
dados CC0 do MakeHuman que vêm no pacote [Anny](https://github.com/naver/anny) (Apache 2.0).

```sh
pip3 download anny==0.6.2 --no-deps -d /tmp/anny
python3 -I -m zipfile -e /tmp/anny/anny-0.6.2-py3-none-any.whl /tmp/anny/whl
python3 -I tools/mannequin/build_body.py /tmp/anny/whl/anny/data/mpfb2 apps/web/public/mannequin
```

O que entra: a malha `body` (13.380 vértices, sem olhos, dentes e cabelo), o centro de 26 juntas,
a parte do corpo de cada vértice e 72 deformações (sexo, musculatura × peso e as medidas de cada
região). O ajuste às medidas da avaliação fica em `apps/web/src/lib/mannequin/core.ts`.
