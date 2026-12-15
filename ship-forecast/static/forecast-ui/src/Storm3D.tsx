// The 3D storm: every open ticket is a glowing particle swirling around the eye;
// blocked tickets flash like lightning, and the storm calms or darkens with the
// forecast. Loaded lazily (three.js is big), and only drawn while on screen.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { mulberry32 } from '@engine/rng';
import type { StormModel, StormParticle } from '@engine/storm';
import { STORM_SKY_COLORS } from './stormSky';

interface Props {
  model: StormModel;
  /** Called when this computer can't draw WebGL; the page falls back to the flat sky. */
  onUnavailable: () => void;
}

const CALM_SKY = new THREE.Color(STORM_SKY_COLORS.calm);
const STORM_SKY = new THREE.Color(STORM_SKY_COLORS.storm);
const COLORS: Record<StormParticle['kind'], THREE.Color> = {
  calm: new THREE.Color('#d6ecff'),
  risky: new THREE.Color('#ffc93c'),
  blocked: new THREE.Color('#c9b8ff'),
};
const SIZES: Record<StormParticle['kind'], number> = { calm: 0.3, risky: 0.4, blocked: 0.48 };
/** Faint particles that give the storm its body: two spiral arms around the eye. */
const MIST = 900;
/** Scales the unit storm to scene units. */
const SPREAD = 1.5;
const FLASH_MS = 300;
/** Where the eye sits, as a share of the width from the left (the reading is on the right). */
const EYE_AT = 0.18;

const vertexShader = `
  attribute float size;
  attribute vec3 color;
  varying vec3 vColor;
  uniform float scale;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const fragmentShader = `
  varying vec3 vColor;
  uniform float opacity;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor * (0.6 + a), a * opacity);
  }`;

export default function Storm3D({ model, onUnavailable }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const modelRef = useRef(model);
  modelRef.current = model;
  const rebuild = useRef<() => void>(() => {});
  const [hover, setHover] = useState<{ x: number; y: number; p: StormParticle } | null>(null);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      onUnavailable();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    el.appendChild(renderer.domElement);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    camera.position.set(0, 1.55, 3.0);
    camera.lookAt(0, -0.1, 0);

    // The storm's body: faint mist in two spiral arms. Fixed layout, so it never jumps.
    const mistRng = mulberry32(20261222);
    const mist = Array.from({ length: MIST }, (_, i) => {
      const r = 0.12 + 0.95 * Math.sqrt(mistRng());
      const arm = i % 2;
      const phase = arm * Math.PI + 2.4 * Math.log(r) + (mistRng() - 0.5) * 1.1;
      return { r, phase, h: (mistRng() * 2 - 1) * (0.08 + 0.3 * r), size: 0.18 + 0.3 * mistRng() };
    });
    const mistPositions = new Float32Array(MIST * 3);
    const mistGeometry = new THREE.BufferGeometry();
    mistGeometry.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
    const mistColor = new Float32Array(MIST * 3);
    for (let i = 0; i < MIST; i++) mistColor.set([0.62, 0.68, 0.8], i * 3);
    mistGeometry.setAttribute('color', new THREE.BufferAttribute(mistColor, 3));
    mistGeometry.setAttribute('size', new THREE.BufferAttribute(new Float32Array(mist.map((m) => m.size)), 1));
    const mistMaterial = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 }, opacity: { value: 0.2 } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    scene.add(new THREE.Points(mistGeometry, mistMaterial));

    const material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 }, opacity: { value: 1 } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    let geometry = new THREE.BufferGeometry();
    const points = new THREE.Points(geometry, material);
    scene.add(points);

    const boltMaterial = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0 });
    const bolt = new THREE.Line(new THREE.BufferGeometry(), boltMaterial);
    scene.add(bolt);

    let particles: StormParticle[] = [];
    let positions = new Float32Array(0);
    let colors = new Float32Array(0);
    let nextFlash: number[] = [];
    let flashing = -1;
    let flashUntil = 0;

    const flashGap = () => (7 - 4 * modelRef.current.intensity) * (0.5 + Math.random()) * 1000;

    rebuild.current = () => {
      particles = modelRef.current.particles;
      geometry.dispose();
      geometry = new THREE.BufferGeometry();
      positions = new Float32Array(particles.length * 3);
      colors = new Float32Array(particles.length * 3);
      // Many tickets: smaller particles, so a big release reads as a swarm, not a blob.
      const crowd = Math.min(1, Math.max(0.35, Math.sqrt(80 / Math.max(1, particles.length))));
      const sizes = new Float32Array(particles.map((p) => SIZES[p.kind] * crowd));
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
      points.geometry = geometry;
      const now = performance.now();
      nextFlash = particles.map((p) => (p.kind === 'blocked' ? now + flashGap() : Infinity));
      scene.background = CALM_SKY.clone().lerp(STORM_SKY, modelRef.current.darkness);
      draw(now);
    };

    const swirl = (t: number, phase: number, radius: number) =>
      phase + (reduced ? 0 : t) * modelRef.current.spin * ((Math.PI * 2) / 10) / Math.sqrt(radius + 0.15);

    const place = (t: number) => {
      const { intensity } = modelRef.current;
      mist.forEach((m, i) => {
        const a = swirl(t, m.phase, m.r);
        mistPositions[i * 3] = Math.cos(a) * m.r * SPREAD;
        mistPositions[i * 3 + 1] = m.h;
        mistPositions[i * 3 + 2] = Math.sin(a) * m.r * SPREAD;
      });
      mistGeometry.attributes.position.needsUpdate = true;
      particles.forEach((p, i) => {
        // Inner tickets orbit faster, like a real vortex.
        const angle = swirl(t, p.phase, p.radius);
        const r = p.radius * SPREAD;
        positions[i * 3] = Math.cos(angle) * r;
        positions[i * 3 + 1] = p.height * 0.55 + (reduced ? 0 : Math.sin(t * 1.3 + p.phase) * 0.03 * (0.3 + intensity));
        positions[i * 3 + 2] = Math.sin(angle) * r;
        const c = i === flashing ? new THREE.Color('#ffffff') : COLORS[p.kind];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      });
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
      geometry.computeBoundingSphere();
    };

    const strike = (i: number, now: number) => {
      flashing = i;
      flashUntil = now + FLASH_MS;
      // A jagged bolt from the cloud deck down to the ticket.
      const to = new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      const from = new THREE.Vector3(to.x * 0.6 + (Math.random() - 0.5) * 0.3, 1.0, to.z * 0.6 + (Math.random() - 0.5) * 0.3);
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 6; k++) {
        const v = from.clone().lerp(to, k / 6);
        if (k > 0 && k < 6) v.add(new THREE.Vector3((Math.random() - 0.5) * 0.12, 0, (Math.random() - 0.5) * 0.12));
        pts.push(v);
      }
      bolt.geometry.dispose();
      bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      boltMaterial.opacity = 1;
    };

    const draw = (now: number) => {
      const t = now / 1000;
      if (!reduced) {
        for (let i = 0; i < nextFlash.length; i++) {
          if (now >= nextFlash[i] && flashing === -1) {
            place(t);
            strike(i, now);
            nextFlash[i] = now + flashGap();
          }
        }
        if (flashing !== -1 && now > flashUntil) {
          flashing = -1;
          boltMaterial.opacity = 0;
        }
      }
      // The mist thickens with the storm and lights up when lightning strikes.
      mistMaterial.uniforms.opacity.value = flashing !== -1 ? 0.6 : 0.1 + 0.12 * modelRef.current.darkness;
      place(t);
      renderer.render(scene, camera);
    };

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Shift the view so the eye sits on the left, away from the numbers.
      camera.setViewOffset(w, h, w * (0.5 - EYE_AT), 0, w, h);
      camera.updateProjectionMatrix();
      material.uniforms.scale.value = h * renderer.getPixelRatio();
      mistMaterial.uniforms.scale.value = h * renderer.getPixelRatio();
      draw(performance.now());
    };

    let frame = 0;
    let visible = true;
    const loop = (now: number) => {
      frame = 0;
      if (!visible || document.visibilityState !== 'visible') return;
      draw(now);
      frame = requestAnimationFrame(loop);
    };
    const start = () => {
      if (!reduced && !frame) frame = requestAnimationFrame(loop);
    };

    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(el);
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
    });
    viewObserver.observe(el);
    const onVisibility = () => start();
    document.addEventListener('visibilitychange', onVisibility);

    // Hover: name the ticket under the pointer.
    const raycaster = new THREE.Raycaster();
    raycaster.params.Points = { threshold: 0.06 };
    const pointer = new THREE.Vector2();
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(points)[0];
      setHover(hit?.index !== undefined ? { x: e.clientX - rect.left, y: e.clientY - rect.top, p: particles[hit.index] } : null);
    };
    const onLeave = () => setHover(null);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    rebuild.current();
    resize();
    start();

    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      geometry.dispose();
      bolt.geometry.dispose();
      material.dispose();
      mistGeometry.dispose();
      mistMaterial.dispose();
      boltMaterial.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
    // The scene is built once; model changes go through rebuild().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => rebuild.current(), [model]);

  return (
    <div className="storm3d" ref={host}>
      {hover && (
        <div className="storm3d__label" style={{ left: hover.x, top: hover.y }}>
          <strong>{hover.p.key}</strong> {hover.p.summary}
          {hover.p.kind === 'blocked' && <span className="storm3d__tag">blocked</span>}
        </div>
      )}
    </div>
  );
}
