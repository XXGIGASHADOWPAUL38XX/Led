import {
  AdditiveBlending,
  Color,
  DataTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import type { BandLighting } from "./band-lighting.ts";
import type { BeamLighting } from "./beam-lighting";
import { LIGHT_ATLAS_SIZE, roomSurfaces, type RoomSurface } from "./room-surfaces.ts";
import { lightingFragment, lightingVertex } from "./room-lighting-shader.ts";

/** Bake diffuse surface illumination only when fixture output or placement changes. */
export class RoomLighting {
  readonly target = new WebGLRenderTarget(LIGHT_ATLAS_SIZE, LIGHT_ATLAS_SIZE, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  private readonly bands = new Map<BandLighting, { revision: number; matrix: Matrix4 }>();
  private readonly beams = new Map<BeamLighting, number>();
  private beamTexture = new DataTexture(new Float32Array(16), 4, 1, RGBAFormat, FloatType);
  private dirty = true;
  private readonly hazers = new Map<string, number>();
  surfaces: readonly RoomSurface[] = roomSurfaces;
  get hazeDensity() {
    return this.hazers.size ? 0.03 + Math.min(1, Math.max(...this.hazers.values())) * 0.26 : 0.23;
  }
  setHaze(id: string, density: number) {
    this.hazers.set(id, density);
  }
  removeHaze(id: string) {
    this.hazers.delete(id);
  }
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
      beamPass: { value: false },
      beams: { value: null },
      beamCount: { value: 0 },
      centers: { value: roomSurfaces.map((surface) => new Vector3(...surface.position)) },
      axesU: { value: roomSurfaces.map((surface) => new Vector3(...surface.u)) },
      axesV: { value: roomSurfaces.map((surface) => new Vector3(...surface.v)) },
      normals: { value: roomSurfaces.map((surface) => new Vector3(...surface.normal)) },
    },
  });
  private readonly clearColor = new Color();
  private readonly viewport = new Vector4();
  private readonly scissor = new Vector4();

  constructor(surfaces: readonly RoomSurface[] = roomSurfaces) {
    this.setSurfaces(surfaces);
    this.target.texture.channel = 1;
    this.scene.add(new Mesh(this.geometry, this.material));
  }

  setSurfaces(surfaces: readonly RoomSurface[]) {
    if (this.surfaces === surfaces) return;
    this.surfaces = surfaces;
    const uniforms = this.material.uniforms;
    uniforms.centers.value = surfaces.map((surface) => new Vector3(...surface.position));
    uniforms.axesU.value = surfaces.map((surface) => new Vector3(...surface.u));
    uniforms.axesV.value = surfaces.map((surface) => new Vector3(...surface.v));
    uniforms.normals.value = surfaces.map((surface) => new Vector3(...surface.normal));
    this.dirty = true;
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

  registerBeam(beam: BeamLighting) {
    this.beams.set(beam, -1);
    this.dirty = true;
    return () => {
      this.beams.delete(beam);
      this.dirty = true;
    };
  }

  private renderBeams(renderer: WebGLRenderer) {
    if (!this.beams.size) return;
    let height = this.beamTexture.image.height;
    if (height < this.beams.size) {
      while (height < this.beams.size) height *= 2;
      this.beamTexture.dispose();
      this.beamTexture = new DataTexture(new Float32Array(16 * height), 4, height, RGBAFormat, FloatType);
    }
    const data = this.beamTexture.image.data as Float32Array;
    let count = 0;
    for (const beam of this.beams.keys()) {
      this.beams.set(beam, beam.revision);
      if (!beam.energy.r && !beam.energy.g && !beam.energy.b) continue;
      const offset = 16 * count++;
      beam.origin.toArray(data, offset);
      data[offset + 3] = beam.range;
      beam.direction.toArray(data, offset + 4);
      data[offset + 7] = beam.outer;
      beam.energy.toArray(data, offset + 8);
      data[offset + 11] = beam.inner;
      data[offset + 12] = beam.gobo;
    }
    if (!count) return;
    const uniforms = this.material.uniforms;
    uniforms.beams.value = this.beamTexture;
    uniforms.beamCount.value = count;
    this.beamTexture.needsUpdate = true;
    uniforms.beamPass.value = true;
    renderer.render(this.scene, this.camera);
  }

  render(renderer: WebGLRenderer) {
    let changed = this.dirty;
    for (const [beam, revision] of this.beams) {
      if (beam.revision !== revision) {
        changed = true;
        break;
      }
    }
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
      this.material.uniforms.beamPass.value = false;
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
      this.renderBeams(renderer);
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
    this.beamTexture.dispose();
    this.bands.clear();
    this.beams.clear();
    this.hazers.clear();
    this.dirty = true;
  }
}
