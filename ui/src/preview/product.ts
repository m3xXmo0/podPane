import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import leftData from "./assets/airpods-left.json";
import rightData from "./assets/airpods-right.json";
import { tr } from "./language";

export type ProductView = {
  el: HTMLElement;
  setMotion: (enabled: boolean) => void;
  dispose: () => void;
};

// CC BY earbud meshes plus an original procedural case; no extracted Apple assets.
export const createProduct = (): ProductView => {
  const el = document.createElement("div");
  el.className = "apple-product";
  el.setAttribute("role", "img");
  el.setAttribute(
    "aria-label",
    tr("Drehbare 3D-Darstellung von zwei AirPods und einem Ladecase", "Rotatable 3D view of two AirPods and a charging case"),
  );
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
  } catch {
    el.textContent =
      tr("Die 3D-Ansicht benötigt WebGL. Die Einstellungen bleiben verfügbar.", "The 3D view requires WebGL. Settings remain available.");
    el.classList.add("apple-product-error");
    return { el, setMotion: () => {}, dispose: () => {} };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  el.append(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute("role", "group");
  renderer.domElement.setAttribute(
    "aria-label",
    tr("3D-Ansicht. Mit den Pfeiltasten nach links oder rechts drehen.", "3D view. Use the left and right arrow keys to rotate."),
  );
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2.85, 2.85, 1.2, -1.2, 0.1, 50);
  camera.position.set(0, 0.05, 8.6);
  camera.lookAt(0, 0, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.035);
  scene.environment = env.texture;
  room.dispose();
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8594, 0.65));
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(-3, 5, 5);
  scene.add(key);
  const edge = new THREE.DirectionalLight(0xdce9ff, 1.2);
  edge.position.set(4, 1, -3);
  scene.add(edge);
  const plastic = new THREE.MeshPhysicalMaterial({
    color: 0xf6f7fa,
    metalness: 0,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.9,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: 0xbfc4cc,
    metalness: 0.8,
    roughness: 0.28,
  });
  const black = new THREE.MeshStandardMaterial({
    color: 0x090b0d,
    roughness: 0.65,
  });
  const seam = new THREE.MeshStandardMaterial({
    color: 0x90959e,
    roughness: 0.65,
  });
  const mesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh => {
    const item = new THREE.Mesh(geometry, material);
    item.position.set(x, y, z);
    parent.add(item);
    return item;
  };
  const oval = (
    parent: THREE.Object3D,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
  ): THREE.Mesh => {
    const item = mesh(
      new THREE.SphereGeometry(1, 40, 28),
      material,
      parent,
      x,
      y,
      z,
    );
    item.scale.set(sx, sy, sz);
    return item;
  };
  // AirPods 4 by Falah3D, CC BY 4.0; decimated mesh supplied by FBTPods.
  // Only JSON mesh data is imported; no code from the upstream app is run.
  const bud = (data: typeof leftData): THREE.Group => {
    const group = new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        data.P.map((value) => value / data.scale),
        3,
      ),
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        data.N.map((value) => value / 127),
        3,
      ),
    );
    geometry.setIndex(data.T);
    let start = 0;
    for (let triangle = 1; triangle <= data.M.length; triangle++) {
      if (triangle === data.M.length || data.M[triangle] !== data.M[start]) {
        geometry.addGroup(start * 3, (triangle - start) * 3, data.M[start]);
        start = triangle;
      }
    }
    const grille = new THREE.MeshStandardMaterial({
      color: 0x26282a,
      roughness: 0.65,
    });
    group.add(new THREE.Mesh(geometry, [black, grille, plastic, metal]));
    group.scale.setScalar(0.78);
    return group;
  };
  const left = bud(leftData);
  left.position.set(-1.75, -0.02, 0);
  left.rotation.set(-0.08, 0.32, -0.1);
  scene.add(left);
  const right = bud(rightData);
  right.position.set(0, -0.02, 0);
  right.rotation.set(-0.08, -0.75, 0.1);
  scene.add(right);
  const caseGroup = new THREE.Group();
  caseGroup.position.set(1.75, -0.12, -0.08);
  caseGroup.rotation.y = -0.17;
  scene.add(caseGroup);
  mesh(
    new RoundedBoxGeometry(1.65, 1.42, 0.72, 10, 0.32),
    plastic,
    caseGroup,
    0,
    0,
    0,
  );
  mesh(
    new RoundedBoxGeometry(0.55, 0.035, 0.012, 4, 0.015),
    new THREE.MeshStandardMaterial({ color: 0xd9dce2, roughness: 0.4 }),
    caseGroup,
    0,
    0.31,
    0.358,
  );
  // Seam follows the rounded perimeter of the case, including its sides and back.
  const seamPoints: THREE.Vector3[] = [];
  const halfWidth = 0.825,
    halfDepth = 0.36,
    radius = 0.22;
  for (let corner = 0; corner < 4; corner++) {
    const centers = [
      [halfWidth - radius, halfDepth - radius],
      [-halfWidth + radius, halfDepth - radius],
      [-halfWidth + radius, -halfDepth + radius],
      [halfWidth - radius, -halfDepth + radius],
    ];
    const center = centers[corner]!;
    for (let step = 0; step <= 16; step++) {
      const angle = (corner * Math.PI) / 2 + ((step / 16) * Math.PI) / 2;
      seamPoints.push(
        new THREE.Vector3(
          center[0]! + Math.cos(angle) * radius,
          0.28,
          center[1]! + Math.sin(angle) * radius,
        ),
      );
    }
  }
  const seamCurve = new THREE.CatmullRomCurve3(seamPoints, true, "centripetal");
  mesh(
    new THREE.TubeGeometry(seamCurve, 200, 0.003, 5, true),
    seam,
    caseGroup,
    0,
    0,
    0,
  );
  const ledMaterial = new THREE.MeshStandardMaterial({
    color: 0x66ed8d,
    emissive: 0x36dc70,
    emissiveIntensity: 0.6,
  });
  oval(caseGroup, ledMaterial, 0, 0.13, 0.362, 0.015, 0.015, 0.003);
  mesh(
    new RoundedBoxGeometry(0.62, 0.15, 0.014, 4, 0.04),
    metal,
    caseGroup,
    0,
    0.27,
    -0.365,
  );
  mesh(
    new RoundedBoxGeometry(0.21, 0.025, 0.06, 3, 0.012),
    black,
    caseGroup,
    0,
    -0.708,
    0.02,
  );

  // No continuous rendering while hidden, off screen, or motion is disabled.
  let motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let inView = true,
    disposed = false,
    frame = 0,
    dragging = false;
  let dragStart = 0,
    rotation = 0;
  let spin = 0,
    lastTime = performance.now();
  const objects = [left, right, caseGroup];
  const baseAngles = objects.map((object) => object.rotation.y);
  const draw = (): void => {
    if (disposed || !inView || document.hidden) {
      frame = 0;
      return;
    }
    const now = performance.now();
    if (motion && !reduced.matches && !dragging)
      spin += Math.min((now - lastTime) / 1000, 0.05) * 0.22;
    lastTime = now;
    objects.forEach((object, index) => {
      object.rotation.y = baseAngles[index]! + rotation + spin;
    });
    renderer.render(scene, camera);
    frame =
      motion && !reduced.matches && !dragging ? requestAnimationFrame(draw) : 0;
  };
  const redraw = (): void => {
    if (!frame) draw();
  };
  renderer.domElement.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    rotation += event.key === "ArrowLeft" ? -0.15 : 0.15;
    redraw();
  });
  const resize = new ResizeObserver(() => {
    const width = el.clientWidth,
      height = el.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height);
    const halfHeight = (2.85 * height) / width;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    redraw();
  });
  resize.observe(el);
  const observer = new IntersectionObserver((entries) => {
    inView = entries[0]?.isIntersecting ?? false;
    redraw();
  });
  observer.observe(el);
  const visibility = (): void => {
    redraw();
  };
  document.addEventListener("visibilitychange", visibility);
  reduced.addEventListener("change", redraw);
  renderer.domElement.addEventListener("pointerdown", (event) => {
    dragging = true;
    dragStart = event.clientX;
    renderer.domElement.setPointerCapture(event.pointerId);
  });
  renderer.domElement.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    rotation += (event.clientX - dragStart) * 0.012;
    dragStart = event.clientX;
    redraw();
  });
  const stopDrag = (): void => {
    dragging = false;
    redraw();
  };
  renderer.domElement.addEventListener("pointerup", stopDrag);
  renderer.domElement.addEventListener("pointercancel", stopDrag);
  return {
    el,
    setMotion: (value) => {
      motion = value;
      redraw();
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      reduced.removeEventListener("change", redraw);
      const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          geometries.add(object.geometry);
          const mat = object.material;
          if (Array.isArray(mat)) mat.forEach((item) => materials.add(item));
          else materials.add(mat);
        }
      });
      geometries.forEach((geo) => geo.dispose());
      materials.forEach((mat) => mat.dispose());
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
};
