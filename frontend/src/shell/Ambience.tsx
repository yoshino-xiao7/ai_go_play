// VisionOS-grade Living Liquid Glass Ambience:
// A deep, calm, organic fluid light field behind the floating glass panels.
// The fluid filaments of soft rose quartz and deep slate refract through
// the 28px frosted glass, giving the entire studio an authentic living liquid crystal feel.
import { useEffect, useRef } from "react";
import { isLightPalette, usePalette, useMotionReduced } from "../design/appearance";

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
const FRAG = `
precision mediump float;
uniform vec2 r;
uniform float t;
uniform vec2 m;
uniform float light;
uniform float calm;

float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){
  vec2 i=floor(p),f=fract(p);
  vec2 u=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y);
}
float fbm(vec2 p){
  float v=0.,a=.5;
  mat2 R=mat2(.8,.6,-.6,.8);
  for(int i=0;i<4;i++){v+=a*n(p);p=R*p*2.02;a*=.5;}
  return v;
}

vec3 liquidColor(float x){
  // Refined rose quartz & slate liquid spectrum
  vec3 rose = vec3(0.92, 0.58, 0.70);
  vec3 plum = vec3(0.38, 0.18, 0.32);
  vec3 slate = vec3(0.12, 0.14, 0.20);
  float w = 0.5 + 0.5 * sin(6.2832 * x);
  return mix(slate, mix(plum, rose, w * 0.7), w);
}

void main(){
  vec2 uv = gl_FragCoord.xy / r;
  vec2 p = (gl_FragCoord.xy - 0.5 * r) / r.y;
  float s = t * (0.025 + 0.02 * (1.0 - calm));
  vec2 mp = (m - 0.5) * vec2(r.x / r.y, -1.0);
  p += mp * 0.05;

  vec2 q = vec2(fbm(p * 1.2 + s), fbm(p * 1.2 - s + 3.1));
  vec2 w = vec2(fbm(p * 1.5 + q * 1.4 + vec2(1.7, 9.2) + s), fbm(p * 1.5 + q * 1.4 + vec2(8.3, 2.8) - s));
  float f = fbm(p + w * 1.4);

  // Soft luminous fluid veils
  float band = smoothstep(0.2, 0.85, f) * (1.0 - smoothstep(0.0, 1.4, length(p - vec2(0.3, 0.35) + mp * 0.2)));
  float veil = pow(smoothstep(0.3, 0.95, fbm(p * 2.2 + w * 1.5 + s * 1.5)), 2.0);
  vec3 col = liquidColor(f * 0.85 + w.x * 0.5 + s * 0.4);

  float glow = exp(-3.0 * length(p - mp * 0.8)) * 0.3;
  float k = (band * 0.7 + veil * 0.3 + glow) * mix(1.0, 0.45, calm);

  vec3 darkBase = vec3(0.045, 0.05, 0.07);
  vec3 night = darkBase + col * k * 0.45;
  vec3 lightBase = vec3(0.96, 0.94, 0.96);
  vec3 day = mix(lightBase, col * 1.2, k * 0.25);
  vec3 outColor = mix(night, day, light);

  // Soft vignette
  float vig = smoothstep(1.5, 0.35, length(uv - 0.5) * 1.5);
  outColor = mix(outColor * mix(0.65, 0.94, light), outColor, vig);

  gl_FragColor = vec4(outColor, 1.0);
}
`;

export default function Ambience({ calm }: { calm: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const palette = usePalette();
  const reduced = useMotionReduced();
  const state = useRef({
    calm: calm ? 1 : 0,
    calmTarget: calm ? 1 : 0,
    light: isLightPalette(palette) ? 1 : 0,
    lightTarget: isLightPalette(palette) ? 1 : 0,
  });
  state.current.calmTarget = calm ? 1 : 0;
  state.current.lightTarget = isLightPalette(palette) ? 1 : 0;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    });
    if (!gl) {
      canvas.dataset.failed = "true";
      return;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      canvas.dataset.failed = "true";
      return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const u = {
      r: gl.getUniformLocation(program, "r"),
      t: gl.getUniformLocation(program, "t"),
      m: gl.getUniformLocation(program, "m"),
      light: gl.getUniformLocation(program, "light"),
      calm: gl.getUniformLocation(program, "calm"),
    };

    const s = state.current;
    s.light = s.lightTarget;
    s.calm = s.calmTarget;

    const scale = 0.4;
    const resize = () => {
      const w = Math.max(1, Math.round(window.innerWidth * scale));
      const h = Math.max(1, Math.round(window.innerHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    window.addEventListener("resize", resize);

    const mouse = { x: 0.5, y: 0.4, tx: 0.5, ty: 0.4 };
    const pointer = (e: PointerEvent) => {
      mouse.tx = e.clientX / window.innerWidth;
      mouse.ty = e.clientY / window.innerHeight;
    };
    window.addEventListener("pointermove", pointer, { passive: true });

    let raf = 0;
    let start = performance.now();
    let hidden = false;
    const onVisibility = () => { hidden = document.hidden; };
    document.addEventListener("visibilitychange", onVisibility);

    const frame = (now: number) => {
      if (hidden) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = Math.min(0.05, (now - start) * 0.001);
      start = now;

      s.calm += (s.calmTarget - s.calm) * Math.min(1, dt * 2.5);
      s.light += (s.lightTarget - s.light) * Math.min(1, dt * 3.0);
      mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 3.0);
      mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 3.0);

      gl.uniform2f(u.r, canvas.width, canvas.height);
      gl.uniform1f(u.t, now * 0.0006);
      gl.uniform2f(u.m, mouse.x, mouse.y);
      gl.uniform1f(u.light, s.light);
      gl.uniform1f(u.calm, s.calm);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!reduced) raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", pointer);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [reduced]);

  return (
    <div className="ambience" aria-hidden="true">
      <canvas ref={ref} />
      <div className="ambience-grain" />
    </div>
  );
}
