import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

type SceneVariant = 'hero' | 'splash';

/** Repli statique si WebGL n’est pas disponible sur la machine. */
function FallbackArt() {
  return (
    <svg className="scene-fallback-art" viewBox="0 0 320 240" aria-hidden="true">
      <ellipse cx="160" cy="196" rx="112" ry="22" fill="var(--scene-base)" />
      <rect x="104" y="146" width="18" height="46" rx="9" fill="var(--scene-ink)" opacity=".5" />
      <rect x="132" y="116" width="18" height="76" rx="9" fill="var(--scene-ink)" opacity=".72" />
      <rect x="160" y="78" width="18" height="114" rx="9" fill="var(--scene-ink)" />
      <rect x="188" y="128" width="18" height="64" rx="9" fill="var(--scene-ink)" opacity=".62" />
      <rect x="216" y="158" width="18" height="34" rx="9" fill="var(--scene-ink)" opacity=".42" />
      <circle cx="169" cy="55" r="12" fill="var(--scene-ink)" />
      <ellipse cx="160" cy="134" rx="92" ry="22" fill="none" stroke="var(--scene-ink)" strokeWidth="2" opacity=".4" transform="rotate(-12 160 134)" />
    </svg>
  );
}

/**
 * Sculpture 3D monochrome : cinq pilotis de hauteurs différentes, une sphère
 * en équilibre et un anneau, éclairés en studio. Le rendu suit le thème
 * clair/sombre et réagit doucement au pointeur. Le contexte WebGL est libéré
 * au démontage.
 */
export function MonochromeScene({ variant = 'hero', className, onReady }: { variant?: SceneVariant; className?: string; onReady?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      onReadyRef.current?.();
      setFallback(true);
      return;
    }

    const readDark = () => document.documentElement.dataset.theme === 'dark';
    let dark = readDark();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Plafonné à 1,5 : au-delà, le gain visuel est négligeable face au coût de remplissage GPU.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.domElement.className = 'scene3d-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    camera.position.set(0, 1.25, 7.4);
    camera.lookAt(0, 0.42, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    let envTexture: THREE.Texture | null = null;
    const roomEnvironment = new RoomEnvironment();
    try {
      envTexture = pmrem.fromScene(roomEnvironment, 0.04).texture;
      scene.environment = envTexture;
      scene.environmentIntensity = 0.85;
    } catch {
      /* Sans environnement, les lumières ci-dessous suffisent. */
    } finally {
      roomEnvironment.dispose();
      pmrem.dispose();
    }

    const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 0.45);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(3.5, 5, 4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xffffff, 1.1);
    rimLight.position.set(-4, 2.5, -3.5);
    scene.add(rimLight);

    const group = new THREE.Group();
    scene.add(group);

    const pillarMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.3, metalness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.3 });
    const baseMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.1, clearcoat: 0.4, clearcoatRoughness: 0.5 });
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0xededeb, roughness: 0.85, metalness: 0.05 });
    const chromeMat = new THREE.MeshPhysicalMaterial({ color: 0xcfcfcd, roughness: 0.14, metalness: 1, clearcoat: 0.6 });

    const geometries: THREE.BufferGeometry[] = [];
    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };

    // Socle en deux niveaux (segments ajustés pour un rendu identique avec moins de sommets)
    const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(1.95, 1.95, 0.03, 64)), plinthMat);
    plinth.position.y = -0.965;
    group.add(plinth);
    const base = new THREE.Mesh(track(new THREE.CylinderGeometry(1.66, 1.66, 0.09, 64)), baseMat);
    base.position.y = -0.9;
    group.add(base);

    // Les pilotis, du plus court au plus haut
    const pillars = [
      { x: -0.82, z: 0.14, h: 0.72, r: 0.095 },
      { x: -0.41, z: -0.08, h: 1.32, r: 0.105 },
      { x: 0.0, z: 0.05, h: 2.04, r: 0.115 },
      { x: 0.41, z: -0.09, h: 1.14, r: 0.105 },
      { x: 0.82, z: 0.13, h: 0.58, r: 0.095 },
    ];
    for (const p of pillars) {
      const mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r * 0.94, p.r, p.h, 32, 1)), pillarMat);
      mesh.position.set(p.x, -0.855 + p.h / 2, p.z);
      group.add(mesh);
    }

    // Sphère principale et petite sphère satellites
    const sphere = new THREE.Mesh(track(new THREE.SphereGeometry(0.25, 40, 28)), chromeMat);
    const sphereBaseY = 1.57;
    sphere.position.set(0, sphereBaseY, 0.05);
    group.add(sphere);

    const satellite = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 20, 14)), chromeMat);
    satellite.position.set(-1.25, -0.42, 0.35);
    group.add(satellite);

    // Anneau incliné
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(1.16, 0.017, 14, 128)), chromeMat);
    ring.position.set(0, 0.16, 0);
    ring.rotation.x = 1.24;
    ring.rotation.y = 0.28;
    group.add(ring);

    const applyTheme = (nextDark: boolean) => {
      pillarMat.color.setHex(nextDark ? 0xf2f2ef : 0x0b0b0c);
      baseMat.color.setHex(nextDark ? 0x151516 : 0xffffff);
      plinthMat.color.setHex(nextDark ? 0x222224 : 0xededeb);
      hemi.groundColor.setHex(nextDark ? 0x0a0a0a : 0x555555);
      renderer.toneMappingExposure = nextDark ? 1.14 : 1.02;
      scene.environmentIntensity = nextDark ? 0.9 : 0.85;
    };
    applyTheme(dark);

    const themeObserver = new MutationObserver(() => {
      const next = readDark();
      if (next === dark) return;
      dark = next;
      applyTheme(dark);
      if (reduced) renderer.render(scene, camera);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onPointerMove = (ev: PointerEvent) => {
      pointer.tx = (ev.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      pointer.ty = (ev.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let inView = true;
    let focused = document.hasFocus();
    let running = false;
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        syncLoop();
      },
      { threshold: 0.05 },
    );
    io.observe(host);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const startTime = performance.now();
    const elapsed = () => (performance.now() - startTime) / 1000;
    const renderFrame = () => {
      const t = elapsed();
      pointer.x += (pointer.tx - pointer.x) * 0.045;
      pointer.y += (pointer.ty - pointer.y) * 0.045;
      group.rotation.y = Math.sin(t * 0.26) * 0.38 + pointer.x * 0.3;
      group.rotation.x = Math.sin(t * 0.21) * 0.035 + pointer.y * 0.05;
      ring.rotation.z = t * 0.1;
      sphere.position.y = sphereBaseY + Math.sin(t * 0.85) * 0.055;
      satellite.position.y = -0.42 + Math.sin(t * 0.7 + 1.3) * 0.035;
      camera.position.x = pointer.x * 0.42;
      camera.position.y = 1.25 - pointer.y * 0.18;
      camera.lookAt(0, 0.42, 0);
      renderer.render(scene, camera);
    };
    // 30 images par seconde : la sculpture reste fluide sans mobiliser le processeur en continu.
    const minFrameMs = 1000 / 30;
    let lastFrame = 0;
    const loop = (now: number) => {
      raf = 0;
      if (!inView || document.hidden || !focused) {
        running = false;
        return;
      }
      if (now - lastFrame >= minFrameMs - 1) {
        lastFrame = now;
        renderFrame();
      }
      raf = requestAnimationFrame(loop);
    };
    // La boucle ne tourne que lorsque la scène est visible et que la fenêtre est active (économie CPU/GPU).
    function syncLoop() {
      if (reduced) return;
      const shouldRun = inView && !document.hidden && focused;
      if (shouldRun && !running) {
        running = true;
        lastFrame = 0;
        raf = requestAnimationFrame(loop);
      } else if (!shouldRun && running) {
        running = false;
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
    const onVisibility = () => syncLoop();
    const onFocus = () => {
      focused = true;
      syncLoop();
    };
    const onBlur = () => {
      focused = false;
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    if (reduced) {
      group.rotation.y = -0.3;
      renderer.render(scene, camera);
    } else {
      syncLoop();
    }
    onReadyRef.current?.();

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointermove', onPointerMove);
      io.disconnect();
      ro.disconnect();
      themeObserver.disconnect();
      geometries.forEach((g) => g.dispose());
      pillarMat.dispose();
      baseMat.dispose();
      plinthMat.dispose();
      chromeMat.dispose();
      envTexture?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div ref={hostRef} className={`scene3d scene3d-${variant}${className ? ` ${className}` : ''}`} aria-hidden="true">
      {fallback && <FallbackArt />}
    </div>
  );
}
