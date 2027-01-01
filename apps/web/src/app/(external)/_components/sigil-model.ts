import {
  BufferGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  ShaderMaterial,
  Shape,
  TorusGeometry,
  Vector2,
} from "three";
import { sigilContours } from "./sigil-mark";

const turn = Math.PI * 2;

function silver() {
  return new ShaderMaterial({
    vertexShader: `
      varying vec3 localPoint;
      varying vec3 viewPoint;
      varying vec3 viewNormal;
      void main() {
        localPoint = position;
        vec4 pos = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          pos = instanceMatrix * pos;
          n = mat3(instanceMatrix) * n;
        #endif
        viewPoint = (modelViewMatrix * pos).xyz;
        viewNormal = normalMatrix * n;
        gl_Position = projectionMatrix * vec4(viewPoint, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 localPoint;
      varying vec3 viewPoint;
      varying vec3 viewNormal;
      float grain(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      void main() {
        vec3 n = normalize(viewNormal);
        vec3 v = normalize(-viewPoint);
        vec3 r = reflect(-v, n);
        float band = dot(r, vec3(-0.6, 0.8, 0.0));
        float sky = smoothstep(-0.12, 0.10, band);
        float sheen = 0.74 * exp(-abs(band - 0.085) * 14.0) + 0.55 * exp(-abs(band + 0.19) * 20.0);
        float edge = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        float brush = grain(floor(localPoint.xy * vec2(0.32, 10.0)));
        float speckle = grain(floor(localPoint.xy * 4.0));
        vec3 metal = mix(vec3(0.038, 0.072, 0.13), vec3(0.54, 0.71, 0.92), sky);
        metal += sheen * vec3(0.94, 0.98, 1.0) + edge * vec3(0.2, 0.45, 0.8);
        gl_FragColor = vec4(metal * (0.8 + brush * 0.16 + speckle * 0.22), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function relief(material: ShaderMaterial) {
  const letters = sigilContours.map((contour) => {
    const points = [];
    for (let index = 0; index < contour.length; index += 2) {
      points.push(new Vector2(contour[index] - 60, 31 - contour[index + 1]));
    }
    return new Shape(points);
  });
  const geometry = new ExtrudeGeometry(letters, {
    depth: 6,
    bevelSize: 1.25,
    bevelThickness: 1.4,
    bevelSegments: 2,
    bevelOffset: -0.75,
  });
  geometry.translate(0, 0, -3);
  return new Mesh(geometry, material);
}

function dial(radius: number, material: ShaderMaterial) {
  const group = new Group();
  const ticks = [];
  for (let index = 0; index < 180; index++) {
    const angle = (index / 180) * turn;
    const length = index % 15 === 0 ? 8 : index % 5 === 0 ? 4 : 1.6;
    for (const r of [radius - 2, radius - 2 - length]) {
      ticks.push(Math.cos(angle) * r, Math.sin(angle) * r, 0);
    }
  }
  const lines = new BufferGeometry();
  lines.setAttribute("position", new Float32BufferAttribute(ticks, 3));
  const stroke = new LineBasicMaterial({ color: "lightsteelblue", transparent: true, opacity: 0.6 });
  group.add(new LineSegments(lines, stroke));
  const gems = new InstancedMesh(new OctahedronGeometry(), material, 12);
  const matrix = new Matrix4();
  for (let i = 0; i < gems.count; i++) {
    const angle = (i * turn) / gems.count;
    matrix.makeRotationZ(angle);
    matrix.setPosition(radius * Math.cos(angle), radius * Math.sin(angle), 0);
    gems.setMatrixAt(i, matrix);
  }
  gems.geometry.scale(4.4, 1.85, 1.85);
  group.add(gems);
  return group;
}

export function buildSigil() {
  const material = silver();
  const root = new Group();
  const outer = dial(96, material);
  const inner = new Group();
  function ring(radius: number, tube: number) {
    return new Mesh(new TorusGeometry(radius, tube, 8, 192), material);
  }
  outer.add(ring(96, 0.38), ring(85.5, 0.2));
  inner.add(ring(78, 0.68), ring(75, 0.21));
  const orbit = ring(91, 0.28);
  orbit.rotation.set(0.58, 0.47, 0);
  inner.add(orbit);
  root.add(outer, inner, relief(material));

  return {
    root,
    pose(time: number, yaw: number, pitch: number) {
      root.rotation.set(pitch + Math.cos(time * 0.48) * 0.07, yaw + Math.sin(time * 0.38) * 0.14, 0);
      outer.rotation.set(0.12, 0.28 * Math.cos(time * 0.23), time * 0.054);
      inner.rotation.set(-0.25, -0.13, -time * 0.12);
    },
    dispose() {
      root.traverse((object) => {
        if (object instanceof Mesh || object instanceof LineSegments) object.geometry.dispose();
        if (object instanceof InstancedMesh) object.dispose();
        if (object instanceof LineSegments) object.material.dispose();
      });
      material.dispose();
    },
  };
}
