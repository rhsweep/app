"use client";
// The hero's 3D scene: coins spiral down a machined basin and land on one stack, lit like a product shot.
// Plain three.js, no post-processing. Pauses off-screen, renders one still frame for reduced motion.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

type Face = "eth" | "usd" | "mark";

function faceTexture(kind: Face, tint: string) {
  const s = 512, c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(s * 0.38, s * 0.32, 10, s / 2, s / 2, s / 2);
  grad.addColorStop(0, "#ffffff"); grad.addColorStop(0.55, tint); grad.addColorStop(1, "#5d6b63");
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  // reeded rim and an engraved inner ring
  g.strokeStyle = "rgba(0,0,0,.32)"; g.lineWidth = 10; g.beginPath(); g.arc(s / 2, s / 2, s * 0.43, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 3; g.beginPath(); g.arc(s / 2, s / 2, s * 0.41, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    g.strokeStyle = i % 2 ? "rgba(0,0,0,.22)" : "rgba(255,255,255,.25)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * s * 0.455, s / 2 + Math.sin(a) * s * 0.455); g.lineTo(s / 2 + Math.cos(a) * s * 0.495, s / 2 + Math.sin(a) * s * 0.495); g.stroke();
  }
  g.save(); g.translate(s / 2, s / 2);
  g.fillStyle = "rgba(0,0,0,.42)"; g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 4;
  if (kind === "eth") {
    const d = (dy: number) => { g.beginPath(); g.moveTo(0, -150 + dy); g.lineTo(92, 6 + dy); g.lineTo(0, 58 + dy); g.lineTo(-92, 6 + dy); g.closePath(); };
    d(0); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-92, 34); g.lineTo(0, 150); g.lineTo(92, 34); g.lineTo(0, 86); g.closePath(); g.fill(); g.stroke();
  } else if (kind === "usd") {
    g.font = "700 250px 'Funnel Display', system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("$", 0, 10); g.strokeText("$", 0, 10);
  } else {
    g.beginPath(); g.arc(44, 0, 84, 0, Math.PI * 2); g.fill(); g.stroke();
    [[-74, 26], [-130, 18], [-172, 12]].forEach(([x, r]) => { g.beginPath(); g.arc(x, 0, r, 0, Math.PI * 2); g.fill(); g.stroke(); });
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function grooveTexture() {
  const c = document.createElement("canvas"); c.width = 8; c.height = 512;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 512; y++) { const v = 120 + Math.sin(y * 0.9) * 40 + Math.random() * 40; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 8, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function SweepScene({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); }
    catch { el.dataset.fallback = "1"; return; }
    const small = el.clientWidth < 520;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.6 : 1.8));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.55;

    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const look = new THREE.Vector3(0, 1.25, 0);

    const key = new THREE.DirectionalLight(0xfff6e8, 2.6);
    key.position.set(-5, 9, 4); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = key.shadow.camera.bottom = -7; key.shadow.camera.right = key.shadow.camera.top = 7;
    key.shadow.radius = 6; key.shadow.bias = -0.0008; scene.add(key);
    const rim = new THREE.DirectionalLight(0xd2f76b, 2.2); rim.position.set(6, 3, -7); scene.add(rim);
    const fill = new THREE.HemisphereLight(0xcfffe4, 0x0a120e, 0.35); scene.add(fill);
    const glow = new THREE.PointLight(0xd2f76b, 6, 6, 2); glow.position.set(0, 2.2, 0); scene.add(glow);

    // machined basin
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 60; i++) { const r = (i / 60) * 5.6; prof.push(new THREE.Vector2(r, 0.034 * r * r)); }
    prof.push(new THREE.Vector2(5.75, 1.16), new THREE.Vector2(5.95, 1.1), new THREE.Vector2(6.0, 0.2));
    const groove = grooveTexture(); groove.repeat.set(1, 3);
    const basin = new THREE.Mesh(new THREE.LatheGeometry(prof, 128), new THREE.MeshStandardMaterial({ color: 0x18241e, metalness: 0.85, roughness: 0.42, bumpMap: groove, bumpScale: 0.6, side: THREE.DoubleSide }));
    basin.receiveShadow = true; scene.add(basin);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(5.85, 0.07, 16, 160), new THREE.MeshStandardMaterial({ color: 0xd2f76b, metalness: 0.6, roughness: 0.3, emissive: 0x2a3a08 }));
    lip.rotation.x = Math.PI / 2; lip.position.y = 1.15; scene.add(lip);

    // coins
    const geo = new THREE.CylinderGeometry(1, 1, 0.16, 72, 1);
    const kinds: { face: Face; tint: string; color: number }[] = [
      { face: "eth", tint: "#dfe7e2", color: 0xe9efeb },
      { face: "usd", tint: "#bfe9d0", color: 0xcdeedb },
      { face: "mark", tint: "#e6ff9c", color: 0xd8f77a },
    ];
    const per = small ? 9 : 14;
    type C = { k: number; i: number; u: number; a0: number; spd: number; spin: THREE.Vector3; size: number };
    const coins: C[] = [];
    const meshes = kinds.map((k, ki) => {
      const tex = faceTexture(k.face, k.tint);
      const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 1, roughness: 0.26, bumpMap: tex, bumpScale: 0.9 });
      const side = new THREE.MeshStandardMaterial({ color: k.color, metalness: 1, roughness: 0.32, bumpMap: groove, bumpScale: 0.4 });
      const m = new THREE.InstancedMesh(geo, [side, face, face], per);
      m.castShadow = true; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m);
      for (let i = 0; i < per; i++) coins.push({ k: ki, i, u: Math.random(), a0: Math.random() * Math.PI * 2, spd: 0.055 + Math.random() * 0.05, spin: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3), size: 0.4 + Math.random() * 0.14 });
      return m;
    });

    // the stack everything lands on
    const stack = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const k = kinds[i === 8 ? 2 : i % 2];
      const tex = faceTexture(k.face, k.tint);
      const mesh = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ color: k.color, metalness: 1, roughness: 0.3, bumpMap: groove, bumpScale: 0.4 }), new THREE.MeshStandardMaterial({ map: tex, metalness: 1, roughness: 0.24, bumpMap: tex, bumpScale: 0.9 }), new THREE.MeshStandardMaterial({ color: k.color, metalness: 1, roughness: 0.3 })]);
      mesh.scale.set(0.62, 1.1, 0.62); mesh.position.set((Math.random() - 0.5) * 0.08, 0.1 + i * 0.178, (Math.random() - 0.5) * 0.08); mesh.rotation.y = Math.random() * 6;
      mesh.castShadow = mesh.receiveShadow = true; stack.add(mesh);
    }
    scene.add(stack);
    const top = 0.1 + 9 * 0.178;

    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    let boost = 0, boostTo = 0, px = 0, py = 0, tx = 0, ty = 0;
    function place(t: number, dt: number) {
      boost += (boostTo - boost) * Math.min(1, dt * 3);
      for (const c of coins) {
        c.u += dt * c.spd * (1 + boost * 2.2);
        if (c.u >= 1) { c.u -= 1; c.a0 = Math.random() * Math.PI * 2; }
        const u = c.u, inv = 1 - u;
        const r = 0.45 + 5.0 * Math.pow(inv, 0.85);
        const a = c.a0 + u * Math.PI * 4.2;
        const floor = 0.034 * r * r;
        const land = u > 0.9 ? (u - 0.9) / 0.1 : 0;
        const air = Math.abs(Math.sin(u * Math.PI * 7 + c.i)) * 0.5 * inv + 0.18;
        p.set(Math.cos(a) * r * (1 - land), floor + air + land * (top - floor - air), Math.sin(a) * r * (1 - land));
        const tumble = inv * inv;
        e.set(Math.PI / 2 * 0.0 + c.spin.x * t * tumble + Math.sin(a) * 0.4 * tumble, a + c.spin.y * t * 0.2, c.spin.z * t * tumble);
        q.setFromEuler(e);
        const grow = Math.min(1, u / 0.05) * (1 - land * 0.35);
        sc.set(c.size * grow, c.size * grow * 1.1, c.size * grow);
        m4.compose(p, q, sc); meshes[c.k].setMatrixAt(c.i, m4);
      }
      meshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
      stack.rotation.y = t * 0.15;
      px += (tx - px) * 0.05; py += (ty - py) * 0.05;
      const az = 0.5 + Math.sin(t * 0.12) * 0.18 + px * 0.25;
      const dist = small ? 14.2 : 11.4;
      cam.position.set(Math.sin(az) * dist, 6.2 + py * 0.6, Math.cos(az) * dist);
      cam.lookAt(look);
      glow.intensity = 5 + boost * 10 + Math.sin(t * 2) * 0.6;
    }

    const size = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
    const ro = new ResizeObserver(size); ro.observe(el); size();
    const move = (ev: PointerEvent) => { const b = el.getBoundingClientRect(); tx = ((ev.clientX - b.left) / b.width - 0.5) * 2; ty = ((ev.clientY - b.top) / b.height - 0.5) * 2; };
    window.addEventListener("pointermove", move, { passive: true });
    const onBoost = (ev: Event) => { boostTo = (ev as CustomEvent).detail ? 1 : 0; };
    window.addEventListener("sweep:boost", onBoost);

    let raf = 0, last = performance.now(), t = 8, visible = true;
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible && !still) { last = performance.now(); loop(); } });
    io.observe(el);
    function loop() {
      cancelAnimationFrame(raf);
      if (!visible) return;
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      place(t, dt); renderer.render(scene, cam);
      raf = requestAnimationFrame(loop);
    }
    const w = window as unknown as { __sweepManual?: boolean; __sweepFrame?: (dt: number) => void };
    w.__sweepFrame = (dt: number) => { t += dt; place(t, dt); renderer.render(scene, cam); };  // used to film the preview
    if (still || w.__sweepManual) { place(t, 0); renderer.render(scene, cam); } else loop();
    el.dataset.ready = "1";

    return () => {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      window.removeEventListener("pointermove", move); window.removeEventListener("sweep:boost", onBoost);
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []; mats.forEach((x) => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); }); });
      pmrem.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, []);
  return <div ref={host} className={className} aria-hidden="true" />;
}
