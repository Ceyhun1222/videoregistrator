const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uAspect;
uniform float uStrength;
uniform float uCircle;
uniform vec2 uCrop;
uniform vec2 uOffset;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= uAspect;
  float rmax = mix(length(vec2(uAspect, 1.0)), 1.0, uCircle);
  float r = length(p) / rmax;
  if (uCircle > 0.5 && r > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec2 q = p * (1.0 + uStrength * r * r) / (1.0 + uStrength);
  q.x /= uAspect;
  vec2 suv = q * 0.5 + 0.5;
  suv = uOffset + suv * uCrop;
  gl_FragColor = vec4(texture2D(uTex, clamp(suv, 0.0, 1.0)).rgb, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('Ошибка шейдера: ' + log);
  }
  return shader;
}

export class FisheyeRenderer {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
    });
    if (!gl) throw new Error('WebGL недоступен');
    this.gl = gl;

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('Ошибка линковки шейдера: ' + gl.getProgramInfoLog(program));
    }
    this.program = program;

    this.loc = {
      aPos: gl.getAttribLocation(program, 'aPos'),
      uTex: gl.getUniformLocation(program, 'uTex'),
      uAspect: gl.getUniformLocation(program, 'uAspect'),
      uStrength: gl.getUniformLocation(program, 'uStrength'),
      uCircle: gl.getUniformLocation(program, 'uCircle'),
      uCrop: gl.getUniformLocation(program, 'uCrop'),
      uOffset: gl.getUniformLocation(program, 'uOffset'),
    };

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.useProgram(program);
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.vertexAttribPointer(this.loc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(this.loc.uTex, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  clear() {
    const gl = this.gl;
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  upload(video) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  render({ x, y, w, h, circle, strength, srcW, srcH }) {
    const gl = this.gl;
    const aspect = w / h;

    let cropX = 1;
    let cropY = 1;
    let offX = 0;
    let offY = 0;
    const srcAspect = srcW / srcH;
    if (srcAspect > aspect) {
      cropX = aspect / srcAspect;
      offX = (1 - cropX) / 2;
    } else {
      cropY = srcAspect / aspect;
      offY = (1 - cropY) / 2;
    }

    gl.viewport(x, this.height - y - h, w, h);
    gl.useProgram(this.program);
    gl.uniform1f(this.loc.uAspect, aspect);
    gl.uniform1f(this.loc.uStrength, strength);
    gl.uniform1f(this.loc.uCircle, circle ? 1 : 0);
    gl.uniform2f(this.loc.uCrop, cropX, cropY);
    gl.uniform2f(this.loc.uOffset, offX, offY);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
