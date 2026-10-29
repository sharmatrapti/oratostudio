// gl-transitions (MIT, https://github.com/gl-transitions/gl-transitions) run on a WebGL2
// canvas of their own (spec 07, section 7). The shaders are the collection's GLSL ES 1.00
// sources wrapped in the collection's standard prelude: `getFromColor`, `getToColor`,
// `progress`, `ratio`. Textures are uploaded from the two scene canvases each frame.
import glTransitions from 'gl-transitions/gl-transitions.json'

interface GlTransitionSource {
  name: string
  glsl: string
  defaultParams: Record<string, unknown>
  paramsTypes: Record<string, string>
}

const SOURCES = new Map<string, GlTransitionSource>(
  (glTransitions as GlTransitionSource[]).map((t) => [t.name, t]),
)

/** Names of every bundled gl-transitions entry. */
export function glTransitionNames(): string[] {
  return [...SOURCES.keys()]
}

const VERTEX = `
attribute vec2 _p;
varying vec2 _uv;
void main() {
  gl_Position = vec4(_p, 0.0, 1.0);
  _uv = vec2(0.5, 0.5) * (_p + vec2(1.0, 1.0));
}`

function fragment(glsl: string): string {
  return `
precision highp float;
varying vec2 _uv;
uniform sampler2D from, to;
uniform float progress, ratio, _fromR, _toR;
vec4 getFromColor(vec2 uv) { return texture2D(from, uv); }
vec4 getToColor(vec2 uv) { return texture2D(to, uv); }
${glsl}
void main() { gl_FragColor = transition(_uv); }`
}

export type GlParam = number | number[]

interface Program {
  program: WebGLProgram
  types: Record<string, string>
  defaults: Record<string, unknown>
}

/** True when a WebGL renderer string names a software rasteriser (spec 8.1, D6). */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|software|llvmpipe|mesa offscreen|basic render/i.test(renderer)
}

export class GlTransitionRunner {
  readonly canvas: HTMLCanvasElement
  /** The unmasked WebGL renderer string, '' when WebGL2 is unavailable. */
  readonly renderer: string
  private readonly gl: WebGL2RenderingContext | null
  private readonly programs = new Map<string, Program>()
  private textures: [WebGLTexture, WebGLTexture] | null = null

  constructor() {
    this.canvas = document.createElement('canvas')
    this.gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
      stencil: false,
    })
    let renderer = ''
    if (this.gl) {
      const ext = this.gl.getExtension('WEBGL_debug_renderer_info')
      renderer = String(
        ext
          ? this.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : this.gl.getParameter(this.gl.RENDERER),
      )
    }
    this.renderer = renderer
  }

  get available(): boolean {
    return this.gl !== null
  }

  get software(): boolean {
    return this.gl !== null && isSoftwareRenderer(this.renderer)
  }

  has(name: string): boolean {
    return SOURCES.has(name)
  }

  /** Compile now so a broken shader fails at load, not mid-render. */
  prepare(name: string): void {
    this.program(name)
  }

  /** Draw transition `name` at progress p into this runner's canvas and return it. */
  render(
    name: string,
    params: Record<string, GlParam>,
    from: TexImageSource,
    to: TexImageSource,
    p: number,
    size: { width: number; height: number },
  ): HTMLCanvasElement {
    const gl = this.gl
    if (!gl) throw new Error('WebGL2 is unavailable')
    if (this.canvas.width !== size.width || this.canvas.height !== size.height) {
      this.canvas.width = size.width
      this.canvas.height = size.height
    }
    const prog = this.program(name)
    gl.viewport(0, 0, size.width, size.height)
    gl.useProgram(prog.program)
    const [texFrom, texTo] = this.ensureTextures(gl)
    upload(gl, texFrom, 0, from)
    upload(gl, texTo, 1, to)
    gl.uniform1i(gl.getUniformLocation(prog.program, 'from'), 0)
    gl.uniform1i(gl.getUniformLocation(prog.program, 'to'), 1)
    gl.uniform1f(gl.getUniformLocation(prog.program, 'progress'), p)
    const ratio = size.width / size.height
    gl.uniform1f(gl.getUniformLocation(prog.program, 'ratio'), ratio)
    gl.uniform1f(gl.getUniformLocation(prog.program, '_fromR'), ratio)
    gl.uniform1f(gl.getUniformLocation(prog.program, '_toR'), ratio)
    for (const [key, type] of Object.entries(prog.types)) {
      const value = (params[key] ?? prog.defaults[key]) as GlParam | boolean | undefined
      if (value === undefined) continue
      setUniform(gl, gl.getUniformLocation(prog.program, key), type, value)
    }
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return this.canvas
  }

  private ensureTextures(gl: WebGL2RenderingContext): [WebGLTexture, WebGLTexture] {
    if (this.textures) return this.textures
    const make = (): WebGLTexture => {
      const t = gl.createTexture()
      if (!t) throw new Error('could not create a WebGL texture')
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return t
    }
    this.textures = [make(), make()]
    return this.textures
  }

  private program(name: string): Program {
    const cached = this.programs.get(name)
    if (cached) return cached
    const gl = this.gl
    if (!gl) throw new Error('WebGL2 is unavailable')
    const src = SOURCES.get(name)
    if (!src) throw new Error(`unknown gl-transition "${name}"`)
    const program = gl.createProgram()
    if (!program) throw new Error('could not create a WebGL program')
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX, name))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment(src.glsl), name))
    gl.bindAttribLocation(program, 0, '_p')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`gl-transition "${name}" did not link: ${gl.getProgramInfoLog(program)}`)
    }
    // One full-frame quad, shared by every program through attribute 0.
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const p = { program, types: src.paramsTypes, defaults: src.defaultParams }
    this.programs.set(name, p)
    return p
  }
}

function compile(gl: WebGL2RenderingContext, type: number, source: string, name: string) {
  const s = gl.createShader(type)
  if (!s) throw new Error('could not create a WebGL shader')
  gl.shaderSource(s, source)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(`gl-transition "${name}" did not compile: ${gl.getShaderInfoLog(s)}`)
  }
  return s
}

function upload(gl: WebGL2RenderingContext, tex: WebGLTexture, unit: number, img: TexImageSource) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
}

function setUniform(
  gl: WebGL2RenderingContext,
  loc: WebGLUniformLocation | null,
  type: string,
  value: GlParam | boolean,
): void {
  if (!loc) return
  const arr = Array.isArray(value) ? value : [Number(value)]
  switch (type) {
    case 'float':
      gl.uniform1f(loc, arr[0]!)
      break
    case 'int':
    case 'bool':
      gl.uniform1i(loc, Math.round(arr[0]!))
      break
    case 'vec2':
      gl.uniform2fv(loc, arr)
      break
    case 'vec3':
      gl.uniform3fv(loc, arr)
      break
    case 'vec4':
      gl.uniform4fv(loc, arr)
      break
    case 'ivec2':
      gl.uniform2iv(loc, arr.map(Math.round))
      break
    case 'ivec3':
      gl.uniform3iv(loc, arr.map(Math.round))
      break
    case 'ivec4':
      gl.uniform4iv(loc, arr.map(Math.round))
      break
    default:
      // sampler2D params (a few collection entries take an extra texture) are not supported.
      break
  }
}
