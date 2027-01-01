import type { MotionValue } from "motion/react";
import { useEffect, useRef } from "react";

const vertexShader = `#version 300 es
  out vec2 point;
  void main() {
    vec2 pos = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
    gl_Position = vec4(pos, 0., 1.);
    point = pos * 3.;
  }
`;

const fragmentShader = `#version 300 es
  precision highp float;
  in vec2 point;
  out vec4 color;
  uniform float seconds;
  uniform float focus;
  uniform vec2 pointer;

  float randomAt(vec2 p) {
    vec3 n = fract(p.xyx * .1031);
    n += dot(n, n.yzx + 33.33);
    return fract((n.x + n.y) * n.z);
  }

  float noise(vec2 xy) {
    vec2 p = floor(xy), f = fract(xy);
    f = f * f * (3. - 2. * f);
    return mix(mix(randomAt(p), randomAt(p + vec2(1., 0.)), f.x),
               mix(randomAt(p + vec2(0., 1.)), randomAt(p + vec2(1.)), f.x), f.y);
  }

  void main() {
    float radius = length(point);
    if (radius > 2.95) discard;
    float distanceToRim = radius - 1.;
    float outside = max(.0, distanceToRim);
    vec2 radial = point / max(radius, .0001);
    vec2 tangent = vec2(-radial.y, radial.x);
    float t = seconds;
    float angle = 2.39 + .17 * sin(t * .43) + .18 * clamp(pointer.x, -1., 1.) + focus * .35;
    vec2 peak = vec2(cos(angle), sin(angle));
    vec2 offset = point - peak;
    float flare = exp(-length(offset) * 10.);
    float streak = exp(-abs(offset.y) * 48. - abs(offset.x) * 2.9);
    float pulse = 1. + .16 * sin(t * 2.3) + .09 * sin(t * 3.79);
    vec3 light = vec3(.72, .91, 1.) * (flare * 2.8 + streak * .86) * pulse;
    float rim = abs(distanceToRim);
    float intensity = .9 + .14 * sin(t * 1.24);
    if (distanceToRim > -.045) {
      float plume = noise(radial * 4. - t * .31 + outside * .8);
      float bend = (noise(point * 6. - .25 * t) - .5) * .06;
      vec2 flow = radial + tangent * (bend + .025 * sin(t + outside * 4.));
      vec2 wind = vec2(1., -.79) * (outside * 4. - t * 1.65);
      float strands = .53 * noise(flow * 32. + wind) + .31 * noise(flow * 83. - wind)
                    + .16 * noise(flow * 160. + wind * 3.);
      float jet = pow(max(dot(peak, radial), 0.), 14.) + .52 * pow(max(radial.x, .0), 9.);
      float reach = .23 + .33 * plume + .36 * jet + focus * .13;
      float corona = exp(-outside * 1.8 / reach) * (strands * strands + .03) * (.45 + plume + jet);
      float arcs = pow(noise(flow * 18. + wind * 1.4), 2.) * exp(-outside * 12.);
      float nearPointer = exp(-length(pointer - radial) * 3.);
      intensity += jet * .45 + nearPointer * 1.4 + .26 * strands;
      float fire = (corona * 1.25 + arcs * .56) * (1. + nearPointer * 2. + focus * .31);
      light += vec3(.26, .61, 1.) * fire * smoothstep(-.042, .0, distanceToRim);
    }
    light += vec3(.15, .48, 1.) * .37 * exp(-rim * 14.) * intensity;
    light += vec3(.81, .96, 1.) * exp(-rim * 78.) * intensity * 1.3;
    vec3 disk = vec3(.012, .024, .052) + vec3(.014, .021, .035) * pow(min(radius, 1.), 5.);
    float shadow = 1. - smoothstep(-.012, .016, distanceToRim);
    light *= 1. - smoothstep(2.15, 2.94, radius);
    color = vec4(light + disk * shadow, max(shadow, min(1., light.b)));
  }
`;

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  for (const [stage, source] of [
    [gl.VERTEX_SHADER, vertexShader],
    [gl.FRAGMENT_SHADER, fragmentShader],
  ] as const) {
    const shader = gl.createShader(stage);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL API, unrelated to React hooks.
  gl.useProgram(program);
  return program;
}

interface EclipseProps {
  opacity: MotionValue<number>;
  focus: MotionValue<number>;
  scale: MotionValue<number>;
  x: MotionValue<number>;
  y: MotionValue<number>;
}

function illuminate(canvas: HTMLCanvasElement, { opacity, focus, scale, x, y }: EclipseProps) {
  const gl = canvas.getContext("webgl2", { alpha: true, depth: false, powerPreference: "low-power" });
  if (!gl) return;
  const program = compile(gl);
  if (!program) return;
  const timeUniform = gl.getUniformLocation(program, "seconds");
  const pointerUniform = gl.getUniformLocation(program, "pointer");
  const focusUniform = gl.getUniformLocation(program, "focus");
  let seconds = 0;
  let frame = 0;
  let last = 0;
  let showing = false;
  let radius = 1;
  let verticalOffset = 0;

  function draw(now: number) {
    if (!gl) return;
    frame = requestAnimationFrame(draw);
    const delta = now - last;
    if (delta < 1000 / 32) return;
    seconds += Math.min(delta, 55) / 1000;
    last = now;
    gl.uniform1f(timeUniform, seconds);
    const size = radius * scale.get();
    const dx = x.get() * (window.innerWidth + 28);
    const dy = y.get() * (window.innerHeight + 16) + verticalOffset - focus.get() * window.innerHeight * 0.09;
    gl.uniform2f(pointerUniform, dx / size, -dy / size);
    gl.uniform1f(focusUniform, focus.get());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function update() {
    const visible = opacity.get() > 0.005 && !document.hidden && !gl?.isContextLost();
    if (showing === visible) return;
    showing = visible;
    cancelAnimationFrame(frame);
    if (visible) {
      last = 0;
      draw(performance.now());
      canvas.dataset.live = "";
    }
  }

  function resize() {
    if (!gl) return;
    radius = Math.max(1, canvas.clientWidth / 6);
    verticalOffset = window.innerHeight / 2 - (canvas.parentElement?.offsetTop ?? 0);
    const side = Math.min(1024, Math.ceil(canvas.clientWidth * Math.min(2, window.devicePixelRatio * 1.3)));
    if (canvas.width === side && canvas.height === side) return;
    canvas.width = canvas.height = side;
    gl.viewport(0, 0, side, side);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  update();
  const stop = opacity.on("change", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    stop();
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener("visibilitychange", update);
    gl.deleteProgram(program);
    delete canvas.dataset.live;
  };
}

export function Eclipse({ opacity, focus, scale, x, y }: EclipseProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    let dispose = illuminate(node, { opacity, focus, scale, x, y });
    function lost(event: Event) {
      event.preventDefault();
      dispose?.();
    }
    function restore() {
      if (node) dispose = illuminate(node, { opacity, focus, scale, x, y });
    }
    node.addEventListener("webglcontextlost", lost);
    node.addEventListener("webglcontextrestored", restore);
    return () => {
      dispose?.();
      node.removeEventListener("webglcontextlost", lost);
      node.removeEventListener("webglcontextrestored", restore);
    };
  }, [opacity, focus, scale, x, y]);
  return <canvas ref={canvas} className="absolute inset-0 size-full" />;
}
