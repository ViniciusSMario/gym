'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BodyRegion, MannequinLook } from '@shapeiro/contracts';
import {
  compose, FIT_SITES, measureSite, meshBounds, REGION_FIT_SITE, regionOfVertex, torsoHeights,
  type Body, type FitSite, type Shape,
} from '../../lib/mannequin/core';
import { CLOTH_HEX, garmentField, SKIN_HEX } from '../../lib/mannequin/look';

export type MannequinMode = 'single' | 'side' | 'ghost' | 'heat';
export type MannequinView = 'front' | 'side' | 'back';
export interface MannequinTag { title: string; detail: string }

/**
 * Manequim 3D montado com as medidas reais (three.js). Mostra uma forma ou compara duas:
 * lado a lado, o corpo de antes por cima (lilás) ou o mapa do que mudou (azul diminuiu,
 * laranja aumentou). A fita amarela marca cada medida; a da região escolhida fica coral.
 * O aluno olha para a câmera: o lado direito dele fica à esquerda da tela.
 */
export interface BodyModelProps {
  body: Body;
  after: Shape;
  before?: Shape | null;
  mode: MannequinMode;
  view: MannequinView;
  look: MannequinLook;
  selected?: BodyRegion | null;
  /** Fitas visíveis (padrão: todas). A da região escolhida aparece sempre. */
  tapeSites?: readonly FitSite[];
  showTape?: boolean;
  tapeLabel?: string | null;
  /** Etiquetas sobre cada figura: [antes, depois] no lado a lado; uma só nos outros modos. */
  tags?: MannequinTag[];
  label: string;
  /** Rodapé reservado (px) para a linha do tempo, que fica por cima do desenho. */
  bottomInset?: number;
  /** Topo reservado (px) para botões e etiquetas por cima do desenho. */
  topInset?: number;
  onSelect?: (region: BodyRegion) => void;
  onUnavailable?: () => void;
}

const VIEW_ANGLE: Record<MannequinView, number> = { front: 0, side: Math.PI / 2, back: Math.PI };
const NEUTRAL = new THREE.Color('#ddd7cd'), COOL = new THREE.Color('#1f78b4'), WARM = new THREE.Color('#e4572e');
const TAPE = 0xf0b429, TAPE_ON = 0xd95838;
const GAP = 0.52;

interface Figure {
  geo: THREE.BufferGeometry;
  mesh: THREE.Mesh;
  holder: THREE.Group;
  tapes: THREE.Group;
  heatOn: { value: number };
  P: Float32Array | null;
  shape: Shape | null;
  scale: number;
  lift: number;
}

function makeMaterial(colors: { skin: THREE.Color; top: THREE.Color; bottom: THREE.Color }, heatOn: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSkin: { value: colors.skin }, uTop: { value: colors.top }, uBottom: { value: colors.bottom }, uHeat: heatOn });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 garment;\nattribute vec3 heat;\nvarying vec2 vGarment;\nvarying vec3 vHeat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGarment = garment;\nvHeat = heat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSkin;\nuniform vec3 uTop;\nuniform vec3 uBottom;\nuniform float uHeat;\nvarying vec2 vGarment;\nvarying vec3 vHeat;\nfloat clothMask;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float aT = max(fwidth(vGarment.x), 1e-4);
        float aB = max(fwidth(vGarment.y), 1e-4);
        float isTop = smoothstep(-aT, aT, vGarment.x);
        float isBottom = smoothstep(-aB, aB, vGarment.y);
        vec3 col = mix(mix(uSkin, uBottom, isBottom), uTop, isTop);
        clothMask = max(isTop, isBottom);
        diffuseColor.rgb = mix(col, vHeat, uHeat);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(0.5, 0.9, clothMask), 0.65, uHeat);');
  };
  return mat;
}

export function BodyModel(props: BodyModelProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const apiRef = useRef<{ sync: () => void; invalidate: () => void } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      propsRef.current.onUnavailable?.();
      return undefined;
    }
    const { body } = propsRef.current;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', propsRef.current.label);
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.75;
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1.5, 3, 2.5);
    scene.add(key, new THREE.HemisphereLight(0xffffff, 0xd9d2c6, 0.5));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 64), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.05 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    camera.position.set(0, 0.95, 6);
    const controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(controls, { enablePan: false, enableDamping: true, minPolarAngle: Math.PI * 0.32, maxPolarAngle: Math.PI * 0.56, rotateSpeed: 0.7 });

    const colors = { skin: new THREE.Color(), top: new THREE.Color(), bottom: new THREE.Color() };
    const makeFigure = (): Figure => {
      const geo = new THREE.BufferGeometry();
      geo.setIndex(new THREE.BufferAttribute(body.index, 1));
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(body.nBody * 3), 3));
      geo.setAttribute('garment', new THREE.BufferAttribute(new Float32Array(body.nBody * 2), 2));
      geo.setAttribute('heat', new THREE.BufferAttribute(new Float32Array(body.nBody * 3), 3));
      const heatOn = { value: 0 };
      const mesh = new THREE.Mesh(geo, makeMaterial(colors, heatOn));
      const holder = new THREE.Group(), tapes = new THREE.Group();
      holder.add(mesh);
      mesh.add(tapes);
      scene.add(holder);
      return { geo, mesh, holder, tapes, heatOn, P: null, shape: null, scale: 1, lift: 0 };
    };
    const before = makeFigure(), after = makeFigure();
    const ghostGeo = new THREE.BufferGeometry();
    ghostGeo.setIndex(new THREE.BufferAttribute(body.index, 1));
    ghostGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(body.nBody * 3), 3));
    const ghost = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({
      color: 0x7b68e0, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
    }));
    scene.add(ghost);

    const setShape = (fig: Figure, shape: Shape) => {
      if (fig.shape === shape) return false;
      fig.shape = shape;
      fig.P = compose(body, shape, fig.P ?? undefined);
      const pos = fig.geo.attributes.position as THREE.BufferAttribute;
      (pos.array as Float32Array).set(fig.P.subarray(0, body.nBody * 3));
      pos.needsUpdate = true;
      fig.geo.computeVertexNormals();
      fig.geo.computeBoundingSphere();
      const { minY, height } = meshBounds(body, fig.P);
      fig.scale = shape.heightCm / 100 / height;
      fig.lift = -minY * fig.scale;
      fig.mesh.scale.setScalar(fig.scale);
      fig.mesh.position.y = fig.lift;
      return true;
    };

    const drawTapes = (fig: Figure, sites: readonly FitSite[], highlight: FitSite | null) => {
      for (const c of fig.tapes.children) { const m = c as THREE.Mesh; m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      fig.tapes.clear();
      let anchor: THREE.Vector3 | null = null;
      if (!fig.P || !fig.shape) return anchor;
      for (const site of sites) {
        const ring = measureSite(body, fig.P, site, fig.shape.levels[site]).ring;
        if (ring.length < 3) continue;
        const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length, s[2] + p[2] / ring.length], [0, 0, 0]);
        const pts = ring.map((p) => new THREE.Vector3(c[0]! + (p[0] - c[0]!) * 1.012, c[1]! + (p[1] - c[1]!) * 1.012, c[2]! + (p[2] - c[2]!) * 1.012));
        const on = site === highlight;
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), 96, (on ? 0.006 : 0.0035) / fig.scale, 6, true);
        fig.tapes.add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: on ? TAPE_ON : TAPE })));
        if (on) anchor = pts.reduce((a, b) => (b.x > a.x ? b : a));
      }
      return anchor;
    };

    const updateHeat = () => {
      const a = before, b = after;
      if (!a.P || !b.P) return;
      const nb = b.geo.attributes.normal!.array, heat = b.geo.attributes.heat as THREE.BufferAttribute, out = heat.array as Float32Array;
      const c = new THREE.Color();
      for (let i = 0; i < body.nBody; i += 1) {
        const o = i * 3;
        const dx = b.P[o]! * b.scale - a.P[o]! * a.scale;
        const dy = (b.P[o + 1]! * b.scale + b.lift) - (a.P[o + 1]! * a.scale + a.lift);
        const dz = b.P[o + 2]! * b.scale - a.P[o + 2]! * a.scale;
        const cm = (dx * nb[o]! + dy * nb[o + 1]! + dz * nb[o + 2]!) * 100;
        const t = Math.max(-1, Math.min(1, cm / 3));
        c.copy(NEUTRAL).lerp(t < 0 ? COOL : WARM, Math.abs(t) ** 0.6);
        out[o] = c.r; out[o + 1] = c.g; out[o + 2] = c.b;
      }
      heat.needsUpdate = true;
    };
    const fillNeutral = (fig: Figure) => {
      const heat = fig.geo.attributes.heat as THREE.BufferAttribute, out = heat.array as Float32Array;
      for (let i = 0; i < out.length; i += 3) { out[i] = NEUTRAL.r; out[i + 1] = NEUTRAL.g; out[i + 2] = NEUTRAL.b; }
      heat.needsUpdate = true;
    };
    /** O corpo de antes recua 2 mm: só aparece onde era maior de verdade. */
    const shrinkGhost = () => {
      const src = before.geo.attributes.position!.array, n = before.geo.attributes.normal!.array;
      const pos = ghostGeo.attributes.position as THREE.BufferAttribute, dst = pos.array as Float32Array, inset = 0.002 / before.scale;
      for (let i = 0; i < src.length; i += 1) dst[i] = src[i]! - n[i]! * inset;
      pos.needsUpdate = true;
      ghostGeo.computeBoundingSphere();
      ghost.scale.setScalar(before.scale);
      ghost.position.y = before.lift;
    };

    let lastOutfit: string | null = null;
    let anchor: THREE.Vector3 | null = null;
    let heights: Array<[BodyRegion, number]> = [];
    let heightsFor: Shape | null = null;
    let sized = { w: 0, h: 0, mode: '' };

    const fitCamera = () => {
      const w = host.clientWidth, h = host.clientHeight, mode = propsRef.current.mode;
      if (!w || !h) return;
      if (w === sized.w && h === sized.h && mode === sized.mode) return;
      sized = { w, h, mode };
      renderer.setSize(w, h);
      camera.aspect = w / h;
      const tall = 1.95, wide = mode === 'side' ? 2.25 : 1.1;
      // topo: botões e etiquetas; rodapé: linha do tempo (se houver)
      const top = propsRef.current.topInset ?? 104, bottom = propsRef.current.bottomInset ?? 0;
      const usable = Math.max(0.45, (h - top - bottom) / h);
      const half = THREE.MathUtils.degToRad(camera.fov / 2);
      const dist = Math.max(tall / usable / 2 / Math.tan(half), wide / 2 / Math.tan(half) / camera.aspect) * 1.04;
      const worldPerPx = (2 * dist * Math.tan(half)) / h;
      controls.target.set(0, 0.92 + ((top - bottom) / 2) * worldPerPx, 0);
      const dir = camera.position.clone().sub(controls.target);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0.08, 1);
      camera.position.copy(controls.target).add(dir.normalize().multiplyScalar(dist));
      controls.minDistance = dist * 0.45;
      controls.maxDistance = dist * 1.3;
      camera.updateProjectionMatrix();
    };

    /** Aplica as props na cena. */
    const sync = () => {
      const p = propsRef.current;
      const compare = p.mode !== 'single' && p.before ? p.before : null;
      const afterChanged = setShape(after, p.after);
      const beforeChanged = compare ? setShape(before, compare) : false;
      if (p.look.outfit !== lastOutfit) {
        lastOutfit = p.look.outfit;
        const field = garmentField(body, p.look.outfit);
        for (const fig of [before, after]) { const g = fig.geo.attributes.garment as THREE.BufferAttribute; (g.array as Float32Array).set(field); g.needsUpdate = true; }
      }
      colors.skin.set(SKIN_HEX[p.look.skin]);
      colors.top.set(CLOTH_HEX[p.look.top]);
      colors.bottom.set(CLOTH_HEX[p.look.bottom]);

      before.holder.visible = p.mode === 'side' && !!compare;
      before.holder.position.x = -GAP;
      after.holder.position.x = p.mode === 'side' && compare ? GAP : 0;
      ghost.visible = p.mode === 'ghost' && !!compare;
      after.heatOn.value = (p.mode === 'ghost' || p.mode === 'heat') && compare ? 1 : 0;
      if (compare && p.mode === 'heat' && (afterChanged || beforeChanged || after.heatOn.value)) updateHeat();
      if (compare && p.mode === 'ghost') { fillNeutral(after); shrinkGhost(); }
      floor.scale.setScalar(p.mode === 'side' ? 1.25 : 0.7);

      const highlight = p.selected ? REGION_FIT_SITE[p.selected] : null;
      const showAll = p.showTape !== false && p.mode !== 'heat';
      const sites = showAll ? (p.tapeSites ?? FIT_SITES) : [];
      const list = highlight && !sites.includes(highlight) ? [...sites, highlight] : sites;
      anchor = drawTapes(after, list, highlight);
      drawTapes(before, p.mode === 'side' && compare ? list : [], highlight);
      sized.mode = '';
      fitCamera();
      invalidate();
    };
    apiRef.current = { sync, invalidate: () => invalidate() };

    // --- etiquetas na tela (sem re-render do React a cada quadro) ---
    const placeLabels = () => {
      const el = labelsRef.current, p = propsRef.current;
      if (!el) return;
      const w = host.clientWidth, h = host.clientHeight;
      const project = (v: THREE.Vector3) => { const q = v.clone().project(camera); return [(q.x + 1) / 2 * w, (1 - q.y) / 2 * h] as const; };
      const parts: string[] = [];
      const figs = p.mode === 'side' && before.holder.visible ? [before, after] : [after];
      (p.tags ?? []).slice(0, figs.length).forEach((tag, i) => {
        const fig = figs[i]!;
        const [x, y] = project(new THREE.Vector3(fig.holder.position.x, (fig.shape?.heightCm ?? 170) / 100 + 0.06, 0));
        parts.push(`<div class="absolute -translate-x-1/2 whitespace-nowrap text-center" style="left:${x}px;top:${Math.max((p.topInset ?? 104) - 52, y - 46)}px">`
          + `<b class="block text-[13px] font-semibold text-[var(--shapeiro-ink)]">${escapeHtml(tag.title)}</b>`
          + `<span class="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">${escapeHtml(tag.detail)}</span></div>`);
      });
      if (anchor && p.tapeLabel) {
        const [x, y] = project(anchor.clone().applyMatrix4(after.mesh.matrixWorld));
        parts.push(`<div class="absolute -translate-y-1/2 translate-x-2 whitespace-nowrap rounded-full bg-[var(--shapeiro-ink)] px-2 py-0.5 text-[12px] tabular-nums text-[var(--shapeiro-card)]" style="left:${x}px;top:${y}px" data-testid="mannequin-tape-label">${escapeHtml(p.tapeLabel)}</div>`);
      }
      el.innerHTML = parts.join('');
    };

    let frame = 0;
    const tick = () => {
      frame = 0;
      const target = VIEW_ANGLE[propsRef.current.view];
      let moving = false;
      for (const fig of [before, after]) {
        const d = target - fig.holder.rotation.y;
        if (Math.abs(d) > 1e-3) { fig.holder.rotation.y += d * 0.18; moving = true; } else fig.holder.rotation.y = target;
      }
      ghost.rotation.y = after.holder.rotation.y;
      if (controls.update()) moving = true;
      renderer.render(scene, camera);
      placeLabels();
      if (moving) invalidate();
    };
    const invalidate = () => { if (!frame) frame = requestAnimationFrame(tick); };
    controls.addEventListener('change', invalidate);
    const resize = new ResizeObserver(() => { fitCamera(); invalidate(); });
    resize.observe(host);

    // --- tocar numa região ---
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const regionAt = (ev: PointerEvent): BodyRegion | null => {
      if (!after.P || !after.shape) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(after.mesh, false)[0];
      if (!hit?.face) return null;
      const local = after.mesh.worldToLocal(hit.point.clone());
      const pos = after.geo.attributes.position!;
      const vs = [hit.face.a, hit.face.b, hit.face.c];
      const v = vs.reduce((best, i) => (local.distanceToSquared(new THREE.Vector3().fromBufferAttribute(pos, i))
        < local.distanceToSquared(new THREE.Vector3().fromBufferAttribute(pos, best)) ? i : best));
      if (heightsFor !== after.shape) { heights = torsoHeights(body, after.P, after.shape); heightsFor = after.shape; }
      return regionOfVertex(body, after.P, v, heights);
    };
    let down: { x: number; y: number } | null = null;
    let lastMove = 0;
    const onDown = (ev: PointerEvent) => { down = { x: ev.clientX, y: ev.clientY }; };
    const onUp = (ev: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6 || !propsRef.current.onSelect) return;
      const region = regionAt(ev);
      if (region) propsRef.current.onSelect(region);
    };
    const onMove = (ev: PointerEvent) => {
      if (!propsRef.current.onSelect || down || ev.timeStamp - lastMove < 60) return;
      lastMove = ev.timeStamp;
      renderer.domElement.style.cursor = regionAt(ev) ? 'pointer' : 'grab';
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);

    sync();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      apiRef.current = null;
    };
  }, []);

  const { after, before, mode, look, selected, showTape, tapeLabel, topInset, bottomInset } = props;
  const tapeKey = props.tapeSites?.join() ?? '';
  useEffect(() => { apiRef.current?.sync(); }, [after, before, mode, look.skin, look.outfit, look.top, look.bottom, selected, showTape, tapeKey, tapeLabel, topInset, bottomInset]);
  // vista e etiquetas só pedem um quadro novo
  useEffect(() => { apiRef.current?.invalidate(); });

  return (
    <div ref={hostRef} className="absolute inset-0" data-testid="body-mannequin" data-mode={props.mode}>
      <div ref={labelsRef} className="pointer-events-none absolute inset-0" aria-hidden="true" />
    </div>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
