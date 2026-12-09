'use client';

import { useEffect, useRef } from 'react';
import styles from './hero.module.css';

const sea = '/brand/marketplace/hero-sea.webp';
const cut = '/brand/marketplace/meduza-cut.webp';
const relief = '/brand/marketplace/meduza-depth.webp';

// The artwork is 1584 x 672. The Meduza was cut out of it (colour + alpha) and given a
// depth map (white = closest), then rebuilt here as a real mesh seen through a camera.
const art = [1584, 672] as const;
const area = { x0: 0.55, x1: 0.97, y0: 0.08, y1: 0.95 };
const columns = 200;
const rows = 200;

const flat = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`;

const backdrop = `
precision mediump float;
uniform sampler2D sea;
uniform vec2 canvas;
uniform vec2 drawn;
uniform vec2 offset;
uniform vec2 tilt;
uniform float time;
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, canvas.y - gl_FragCoord.y);
  vec2 uv = (pixel - offset) / drawn + tilt * vec2(0.004, 0.003);
  vec3 colour = texture2D(sea, uv).rgb;
  // A soft glow behind the Meduza that swells with its pulse.
  vec2 away = (uv - vec2(0.77 - tilt.x * 0.01, 0.46)) * vec2(2.4, 1.0);
  float glow = exp(-dot(away, away) * 7.0) * (0.75 + 0.25 * sin(time * 1.7));
  colour += vec3(0.06, 0.26, 0.7) * glow * 0.55;
  gl_FragColor = vec4(colour, 1.0);
}
`;

// Each vertex is a place on the artwork (u, v) plus how near it stands (depth, 0..1).
// Tentacles sway and the head breathes before the whole body is turned toward the pointer.
const meshVertex = `
attribute vec3 vert;
uniform vec2 canvas;
uniform vec2 drawn;
uniform vec2 offset;
uniform vec2 tilt;
uniform float time;
varying vec2 uv;

void main() {
  vec2 a = vert.xy;
  float depth = vert.z;
  uv = a;

  vec2 body = (a - vec2(0.766, 0.45)) * vec2(2.36, 1.0);
  float jelly = 1.0 - smoothstep(0.38, 0.62, length(body));
  a.y += jelly * 0.012 * sin(time * 1.7 - 1.2);
  a.x += jelly * (a.x - 0.766) * 0.035 * sin(time * 1.7);

  // The head leans toward the pointer; the tentacles trail behind it.
  float head = 1.0 - smoothstep(0.1, 0.5, a.y);
  a += head * tilt * vec2(0.014, 0.02);

  float reach = smoothstep(0.43, 0.82, a.y) * smoothstep(0.52, 0.6, a.x)
    * (1.0 - smoothstep(0.93, 0.99, a.x));
  float phase = time * 2.4 - a.y * 9.0 + a.x * 10.0;
  a.x += reach * (0.009 * sin(phase) + 0.003 * sin(time * 1.1 + a.x * 18.0));
  a.y += reach * 0.01 * sin(time * 1.9 + a.x * 14.0);

  vec2 centre = vec2(1210.0, 340.0);
  vec3 p = vec3(a * vec2(1584.0, 672.0) - centre, (depth - 0.3) * 150.0);
  p.z += reach * 7.0 * sin(phase * 0.8);

  // Turn toward the pointer: the face swings to the side and up or down where it is.
  float yaw = tilt.x * 0.42;
  float pitch = -tilt.y * 0.26;
  p = vec3(p.x * cos(yaw) + p.z * sin(yaw), p.y, p.z * cos(yaw) - p.x * sin(yaw));
  p = vec3(p.x, p.y * cos(pitch) - p.z * sin(pitch), p.y * sin(pitch) + p.z * cos(pitch));
  p.xy *= 900.0 / (900.0 - p.z);

  vec2 pixel = offset + (centre + p.xy) / vec2(1584.0, 672.0) * drawn;
  gl_Position = vec4(pixel.x / canvas.x * 2.0 - 1.0, 1.0 - pixel.y / canvas.y * 2.0, -p.z / 400.0, 1.0);
}
`;

const meshFragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D body;
uniform sampler2D relief;
uniform vec2 tilt;
uniform float time;
varying vec2 uv;

// One eye, in artwork pixels: the drawn arc is painted over with visor and an open,
// glowing eye takes its place. As "open" falls the lid closes and the arc returns.
vec3 eye(vec3 colour, vec2 p, vec2 centre, float open) {
  vec2 d = p - centre;
  vec2 q = vec2(0.971 * d.x - 0.238 * d.y, 0.238 * d.x + 0.971 * d.y);
  float shown = smoothstep(0.05, 0.4, open);
  float socket = 1.0 - smoothstep(0.85, 1.2, length(q / vec2(32.0, 25.0)));
  colour = mix(colour, texture2D(body, vec2(0.744, 0.292)).rgb, socket * shown);
  float r = length(q / vec2(15.0, max(21.0 * open, 2.0)));
  colour += vec3(0.05, 0.4, 0.9) * exp(-max(r - 1.0, 0.0) * 3.5) * 0.55 * shown;
  colour = mix(colour, vec3(0.86, 0.98, 1.0), (1.0 - smoothstep(0.88, 1.06, r)) * shown);
  float spark = 1.0 - smoothstep(0.7, 1.2, length((q - vec2(-4.0, -8.0 * open)) / 4.0));
  return mix(colour, vec3(1.0), spark * shown);
}

void main() {
  vec4 texel = texture2D(body, uv);
  if (texel.a < 0.1) discard;
  vec3 colour = texel.rgb;

  // Open most of the time: a quick blink, then a longer happy squint, every five seconds.
  float t = mod(time, 5.0);
  float blink = 1.0 - smoothstep(0.0, 0.16, abs(t - 1.9));
  float squint = smoothstep(3.6, 3.8, t) * (1.0 - smoothstep(4.6, 4.8, t));
  vec2 p = uv * vec2(1584.0, 672.0);
  float open = 1.0 - max(blink, squint);
  colour = eye(colour, p, vec2(1126.0, 230.0), open);
  colour = eye(colour, p, vec2(1240.0, 202.0), open);

  // Shape from the depth map: lit from the upper left, the light slides as the view turns.
  vec2 step = vec2(2.0 / 1584.0, 2.0 / 672.0);
  float dx = texture2D(relief, uv + vec2(step.x, 0.0)).r - texture2D(relief, uv - vec2(step.x, 0.0)).r;
  float dy = texture2D(relief, uv + vec2(0.0, step.y)).r - texture2D(relief, uv - vec2(0.0, step.y)).r;
  vec3 n = normalize(vec3(-dx * 30.0, -dy * 30.0, 1.0));
  vec3 light = normalize(vec3(-0.5 - tilt.x * 0.7, -0.65 - tilt.y * 0.5, 0.75));
  float diffuse = max(dot(n, light), 0.0);
  float shine = pow(max(dot(n, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
  float rim = pow(1.0 - n.z, 1.6);
  colour = colour * (0.88 + 0.22 * diffuse)
    + vec3(0.35, 0.65, 1.0) * (shine * 0.18 + rim * 0.22 * smoothstep(0.1, 0.5, colour.b));
  gl_FragColor = vec4(colour * texel.a, texel.a);
}
`;

function load(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function pixels(image: HTMLImageElement) {
  const sheet = document.createElement('canvas');
  sheet.width = image.width;
  sheet.height = image.height;
  const context = sheet.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

/** The mesh: a grid over the Meduza, dropping every cell that holds nothing of it. */
function build(body: ImageData, relief: ImageData) {
  const vertices = new Float32Array((columns + 1) * (rows + 1) * 3);
  const alpha = new Uint8Array((columns + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const u = area.x0 + ((area.x1 - area.x0) * i) / columns;
      const v = area.y0 + ((area.y1 - area.y0) * j) / rows;
      const x = Math.min(body.width - 1, Math.round(u * body.width));
      const y = Math.min(body.height - 1, Math.round(v * body.height));
      const at = j * (columns + 1) + i;
      vertices.set([u, v, relief.data[(y * relief.width + x) * 4]! / 255], at * 3);
      alpha[at] = body.data[(y * body.width + x) * 4 + 3]!;
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i;
      const b = a + 1;
      const c = a + columns + 1;
      const d = c + 1;
      if (Math.max(alpha[a]!, alpha[b]!, alpha[c]!, alpha[d]!) < 8) continue;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices, indices: new Uint16Array(indices) };
}

/**
 * Draws the Meduza as a 3D object: the picture was cut out and given real depth, so its
 * head turns toward the pointer while it is over the banner, it blinks, and its tentacles
 * sway. The plain picture stays under it for browsers without WebGL and for visitors who
 * asked for less motion.
 */
export function Ocean({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const paused = useRef(still);

  useEffect(() => {
    paused.current = still;
  }, [still]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) return;

    const program = (vertexSource: string, fragmentSource: string, attribute: string) => {
      const made = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertexSource],
        [gl.FRAGMENT_SHADER, fragmentSource],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(made, shader);
      }
      gl.bindAttribLocation(made, 0, attribute);
      gl.linkProgram(made);
      return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null;
    };
    const back = program(flat, backdrop, 'corner');
    const front = program(meshVertex, meshFragment, 'vert');
    if (!back || !front) return;

    const place = (unit: number, image: HTMLImageElement) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };

    // The pointer relative to the Meduza's head, -1..1, only while it is over the banner;
    // the view eases toward it, and back to a slow sway when the pointer leaves.
    let aim: [number, number] | null = null;
    let turnX = 0;
    let turnY = 0;
    const look = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (!inside) {
        aim = null;
        return;
      }
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      aim = [
        clamp((event.clientX - box.left - box.width * 0.75) / (box.width * 0.3)),
        clamp((event.clientY - box.top - box.height * 0.3) / (box.height * 0.5)),
      ];
    };
    window.addEventListener('pointermove', look);
    const leave = () => {
      aim = null;
    };
    document.addEventListener('pointerleave', leave);

    let frame = 0;
    let stopped = false;
    let visible = true;
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    watcher.observe(canvas);
    Promise.all([load(sea), load(cut), load(relief)])
      .then(([seaImage, cutImage, reliefImage]) => {
        if (stopped) return;
        const { vertices, indices } = build(pixels(cutImage), pixels(reliefImage));
        place(0, seaImage);
        place(1, cutImage);
        place(2, reliefImage);

        const cornerBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const meshBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        const indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);

        const at = (made: WebGLProgram, name: string) => gl.getUniformLocation(made, name);
        let clock = 0;
        let before = 0;
        let slow = 0;
        let frames = 0;
        const draw = (now: number) => {
          frame = requestAnimationFrame(draw);
          // Nothing is drawn while the banner is off screen or the tab is hidden, and the
          // rest is capped at about 40 frames a second to spare weaker devices.
          if (!visible || document.hidden || (before && now - before < 24)) return;
          // A device that cannot keep up (no graphics hardware) gets the plain picture back.
          if (before && now - before < 1000) {
            slow = slow * 0.7 + Math.min(now - before, 400) * 0.3;
            if (++frames > 8 && slow > 90) {
              cancelAnimationFrame(frame);
              canvas.dataset.ready = 'false';
              return;
            }
          }
          if (!paused.current) clock += Math.min(now - before, 50) / 1000;
          before = now;
          const ratio = Math.min(window.devicePixelRatio, 1.25);
          const width = Math.round(canvas.clientWidth * ratio);
          const height = Math.round(canvas.clientHeight * ratio);
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          gl.viewport(0, 0, width, height);
          if (!paused.current) {
            const [x, y] = aim ?? [0.35 * Math.sin(clock * 0.7), 0.2 * Math.sin(clock * 0.45)];
            const ease = aim ? 0.1 : 0.04;
            turnX += (x - turnX) * ease;
            turnY += (y - turnY) * ease;
          }
          // The same framing as the picture underneath: cover, with its focus point.
          const scale = Math.max(width / art[0], height / art[1]);
          const w = art[0] * scale;
          const h = art[1] * scale;
          const shared = (made: WebGLProgram) => {
            gl.useProgram(made);
            gl.uniform2f(at(made, 'canvas'), width, height);
            gl.uniform2f(at(made, 'drawn'), w, h);
            gl.uniform2f(at(made, 'offset'), (width - w) * 0.8, (height - h) * 0.4);
            gl.uniform2f(at(made, 'tilt'), turnX, turnY);
          };

          gl.disable(gl.DEPTH_TEST);
          gl.disable(gl.BLEND);
          shared(back);
          gl.uniform1i(at(back, 'sea'), 0);
          gl.uniform1f(at(back, 'time'), clock);
          gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
          gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);

          gl.clear(gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          shared(front);
          gl.uniform1f(at(front, 'time'), clock);
          gl.uniform1i(at(front, 'body'), 1);
          gl.uniform1i(at(front, 'relief'), 2);
          gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
          gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
          canvas.dataset.ready = 'true';
        };
        frame = requestAnimationFrame(draw);
      })
      .catch(() => {});

    return () => {
      stopped = true;
      watcher.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', look);
      document.removeEventListener('pointerleave', leave);
    };
  }, []);

  return <canvas ref={ref} className={styles.sea} />;
}
