import {
  AdditiveBlending,
  Color,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import type { BandLighting } from "./band-lighting.ts";
import { LIGHT_ATLAS_SIZE, roomSurfaces } from "./room-surfaces.ts";
import { lightingFragment, lightingVertex } from "./room-lighting-shader.ts";

/** Bake diffuse surface illumination only when LED output or placement changes. */
export class RoomLighting {
  readonly target = new WebGLRenderTarget(LIGHT_ATLAS_SIZE, LIGHT_ATLAS_SIZE, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  private readonly bands = new Map<BandLighting, { revision: number; matrix: Matrix4 }>();
  private dirty = true;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly geometry = new PlaneGeometry(2, 2);
  private readonly material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: lightingVertex,
    fragmentShader: lightingFragment,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      leds: { value: null },
      ledCount: { value: 0 },
      bandLength: { value: 10 },
      bandMatrix: { value: new Matrix4() },
      centers: { value: roomSurfaces.map((surface) => new Vector3(...surface.position)) },
      axesU: { value: roomSurfaces.map((surface) => new Vector3(...surface.u)) },
      axesV: { value: roomSurfaces.map((surface) => new Vector3(...surface.v)) },
      normals: { value: roomSurfaces.map((surface) => new Vector3(...surface.normal)) },
    },
  });
  private readonly clearColor = new Color();
  private readonly viewport = new Vector4();
  private readonly scissor = new Vector4();

  constructor() {
    this.target.texture.channel = 1;
    this.scene.add(new Mesh(this.geometry, this.material));
  }

  register(band: BandLighting) {
    this.bands.set(band, { revision: -1, matrix: new Matrix4() });
    this.dirty = true;
    return () => {
      this.bands.delete(band);
      if (this.material.uniforms.leds.value === band.texture) this.material.uniforms.leds.value = null;
      this.dirty = true;
    };
  }

  render(renderer: WebGLRenderer) {
    let changed = this.dirty;
    for (const [band, previous] of this.bands) {
      if (band.revision !== previous.revision || !band.matrix.equals(previous.matrix)) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    const previousTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    const scissorTest = renderer.getScissorTest();
    renderer.getClearColor(this.clearColor);
    renderer.getViewport(this.viewport);
    renderer.getScissor(this.scissor);
    try {
      renderer.setRenderTarget(this.target);
      renderer.setScissorTest(false);
      renderer.autoClear = false;
      renderer.setClearColor(0, 0);
      renderer.clear();
      for (const [band, previous] of this.bands) {
        const uniforms = this.material.uniforms;
        uniforms.leds.value = band.texture;
        uniforms.ledCount.value = band.count;
        uniforms.bandLength.value = band.length;
        uniforms.bandMatrix.value = band.matrix;
        renderer.render(this.scene, this.camera);
        previous.revision = band.revision;
        previous.matrix.copy(band.matrix);
      }
      this.dirty = false;
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
      renderer.setClearColor(this.clearColor, alpha);
      renderer.setViewport(this.viewport);
      renderer.setScissor(this.scissor);
      renderer.setScissorTest(scissorTest);
    }
  }

  dispose() {
    this.target.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.bands.clear();
    this.dirty = true;
  }
}
