"""Monta o pacote do manequim (malha + deformações) a partir dos dados CC0 do MakeHuman (via Anny).

Uso: python3 -I tools/mannequin/build_body.py <pasta mpfb2> <pasta de saída> (veja o README)
Saída: body.bin (binário) e body.json (índice do binário).
"""
import gzip, json, struct, sys, os
from math import sqrt

SRC, OUT = sys.argv[1], sys.argv[2]
T = os.path.join(SRC, 'targets')
groups = json.load(open(os.path.join(SRC, 'mesh_metadata', 'basemesh_vertex_groups.json')))

# --- malha base -------------------------------------------------------------------------------
verts, faces, group = [], [], None
for line in open(os.path.join(SRC, '3dobjs', 'base.obj')):
    if line.startswith('v '):
        verts.append(tuple(float(x) for x in line.split()[1:4]))
    elif line.startswith('g '):
        group = line.split()[1]
    elif line.startswith('f ') and group == 'body':
        faces.append([int(p.split('/')[0]) - 1 for p in line.split()[1:]])
N_BODY = groups['body'][0][1] + 1
assert all(i < N_BODY for f in faces for i in f)
tris = []
for f in faces:
    for k in range(1, len(f) - 1):
        tris.append((f[0], f[k], f[k + 1]))

JOINTS = ['pelvis', 'spine-4', 'spine-3', 'spine-2', 'spine-1', 'neck', 'head', 'head-2',
          'l-clavicle', 'l-shoulder', 'l-elbow', 'l-hand', 'l-hand-3', 'l-upper-leg', 'l-knee', 'l-ankle', 'l-foot-2',
          'r-clavicle', 'r-shoulder', 'r-elbow', 'r-hand', 'r-hand-3', 'r-upper-leg', 'r-knee', 'r-ankle', 'r-foot-2']
joint_range = {}
for j in JOINTS:
    (a, b), = groups['joint-' + j]
    joint_range[j] = list(range(a, b + 1))

def mean(pts):
    n = len(pts)
    return tuple(sum(p[k] for p in pts) / n for k in range(3))

joint_pos = [mean([verts[i] for i in joint_range[j]]) for j in JOINTS]
positions = verts[:N_BODY] + joint_pos  # juntas vão depois do corpo, fora das faces

# --- partes do corpo (osso mais perto) ---------------------------------------------------------
J = dict(zip(JOINTS, joint_pos))
BONES = [  # (parte, junta inicial, junta final)
    ('torso', 'pelvis', 'spine-3'), ('torso', 'spine-3', 'spine-1'), ('torso', 'spine-1', 'neck'),
    ('torso', 'l-clavicle', 'l-shoulder'), ('torso', 'r-clavicle', 'r-shoulder'),
    ('torso', 'pelvis', 'l-upper-leg'), ('torso', 'pelvis', 'r-upper-leg'),
    ('neck', 'neck', 'head'), ('head', 'head', 'head-2'),
    ('upperarm_l', 'l-shoulder', 'l-elbow'), ('forearm_l', 'l-elbow', 'l-hand'), ('hand_l', 'l-hand', 'l-hand-3'),
    ('upperarm_r', 'r-shoulder', 'r-elbow'), ('forearm_r', 'r-elbow', 'r-hand'), ('hand_r', 'r-hand', 'r-hand-3'),
    ('thigh_l', 'l-upper-leg', 'l-knee'), ('calf_l', 'l-knee', 'l-ankle'), ('foot_l', 'l-ankle', 'l-foot-2'),
    ('thigh_r', 'r-upper-leg', 'r-knee'), ('calf_r', 'r-knee', 'r-ankle'), ('foot_r', 'r-ankle', 'r-foot-2'),
]
PARTS = ['torso', 'neck', 'head', 'upperarm_l', 'forearm_l', 'hand_l', 'upperarm_r', 'forearm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r']

def seg_dist(p, a, b):
    ab = [b[k] - a[k] for k in range(3)]
    ap = [p[k] - a[k] for k in range(3)]
    t = max(0.0, min(1.0, sum(ab[k] * ap[k] for k in range(3)) / (sum(x * x for x in ab) or 1)))
    return sqrt(sum((ap[k] - t * ab[k]) ** 2 for k in range(3)))

parts = []
for p in verts[:N_BODY]:
    best = min(BONES, key=lambda bo: seg_dist(p, J[bo[1]], J[bo[2]]))
    parts.append(PARTS.index(best[0]))

# --- deformações -------------------------------------------------------------------------------
def load_target(rel):
    d = {}
    with gzip.open(os.path.join(T, rel), 'rt') as fh:
        for line in fh:
            s = line.split()
            if len(s) == 4 and not line.startswith('#'):
                d[int(s[0])] = (float(s[1]), float(s[2]), float(s[3]))
    return d

def to_sparse(d):
    """Corpo + centro de cada junta (média dos deltas do cubinho)."""
    out = {i: v for i, v in d.items() if i < N_BODY}
    for k, j in enumerate(JOINTS):
        ds = [d.get(i, (0, 0, 0)) for i in joint_range[j]]
        m = mean(ds)
        if any(abs(x) > 1e-6 for x in m):
            out[N_BODY + k] = m
    return out

def avg_targets(rels):
    acc = {}
    for rel in rels:
        for i, v in load_target(rel).items():
            a = acc.setdefault(i, [0, 0, 0])
            for k in range(3):
                a[k] += v[k] / len(rels)
    return {i: tuple(v) for i, v in acc.items()}

targets = []  # (nome, dict esparso)
for g in ('female', 'male'):  # forma do sexo: média das três bases do MakeHuman, adulto jovem
    targets.append((f'base-{g}', to_sparse(avg_targets([f'macrodetails/{r}-{g}-young.target.gz' for r in ('african', 'asian', 'caucasian')]))))
    for m in ('min', 'average', 'max'):
        for w in ('min', 'average', 'max'):
            targets.append((f'macro-{g}-{m}muscle-{w}weight',
                            to_sparse(load_target(f'macrodetails/universal-{g}-young-{m}muscle-{w}weight.target.gz'))))

PAIRS = {  # parâmetro com sinal: + usa "incr", - usa "decr"
    'neck': 'neck/measure-neck-circ', 'chest': 'torso/measure-bust-circ', 'underbust': 'torso/measure-underbust-circ',
    'waist': 'torso/measure-waist-circ', 'hips': 'torso/measure-hips-circ', 'shoulders': 'torso/measure-shoulder-dist',
    'vshape': 'torso/torso-vshape', 'pectoral': 'torso/torso-muscle-pectoral', 'belly': 'stomach/stomach-pregnant',
    'buttocks': 'buttocks/buttocks-volume',
}
for side in ('l', 'r'):
    for seg, folder in (('upperarm', 'arms'), ('lowerarm', 'arms'), ('upperleg', 'legs'), ('lowerleg', 'legs')):
        for kind in ('muscle', 'fat'):
            PAIRS[f'{side}-{seg}-{kind}'] = f'{folder}/{side}-{seg}-{kind}'
for name, rel in PAIRS.items():
    for sign, suffix in (('+', 'incr'), ('-', 'decr')):
        targets.append((f'{name}{sign}', to_sparse(load_target(f'{rel}-{suffix}.target.gz'))))

# --- binário -----------------------------------------------------------------------------------
QUANT = 1e-4  # 0,01 mm por unidade (a malha está em decímetros)
buf = bytearray()
def align4():
    while len(buf) % 4:
        buf.append(0)
meta = {'nBody': N_BODY, 'joints': JOINTS, 'parts': PARTS, 'quant': QUANT, 'targets': []}
meta['positions'] = len(buf); buf += struct.pack(f'<{len(positions) * 3}f', *[c for p in positions for c in p])
meta['indices'] = len(buf); meta['nTris'] = len(tris); buf += struct.pack(f'<{len(tris) * 3}H', *[i for t in tris for i in t]); align4()
meta['partOf'] = len(buf); buf += bytes(parts); align4()
for name, d in targets:
    idx = sorted(d)
    q = [int(round(c / QUANT)) for i in idx for c in d[i]]
    assert all(-32768 <= x <= 32767 for x in q), name
    entry = {'name': name, 'count': len(idx), 'idx': len(buf)}
    buf += struct.pack(f'<{len(idx)}H', *idx); align4()
    entry['delta'] = len(buf); buf += struct.pack(f'<{len(q)}h', *q); align4()
    meta['targets'].append(entry)
open(os.path.join(OUT, 'body.bin'), 'wb').write(buf)
json.dump(meta, open(os.path.join(OUT, 'body.json'), 'w'))
height = max(p[1] for p in verts[:N_BODY]) - min(p[1] for p in verts[:N_BODY])
print(f'vértices {N_BODY}, triângulos {len(tris)}, deformações {len(targets)}, {len(buf) / 1e6:.2f} MB, altura base {height:.2f} dm')
print('ombro esquerdo x =', round(J['l-shoulder'][0], 2), '| partes:', {p: parts.count(i) for i, p in enumerate(PARTS)})
