import { PNG } from "pngjs";
import { BACKEND_PORT } from "../playwright.config";
import { expect, test } from "./fixtures";

test.use({
  launchOptions: {
    args:
      process.env.ROOM_TEST_GPU === "metal"
        ? ["--use-angle=metal", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  },
});

test("180 independent lights move spill within one former quarter and clear on removal", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const api = `http://127.0.0.1:${BACKEND_PORT}/api/v1`;
  const brushes = (start: number) =>
    Array.from({ length: 180 }, (_, index) => [0, 255, 0, index >= start && index < start + 18 ? 255 : 0]);
  const loaded = await page.request.put(`${api}/graph`, {
    data: {
      graph: {
        nodes: [
          {
            id: "lights",
            type: "LedsNode",
            parameters: { number_points: 180, data: new Array(180).fill(4), brushes: brushes(0) },
          },
        ],
        connections: [],
      },
    },
  });
  expect(loaded.ok(), await loaded.text()).toBe(true);
  const start = Date.now();
  await page.goto("/room#default");
  const canvas = page.getByRole("region", { name: "Festival room preview" }).locator("canvas");
  await expect(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  // Only sample the floor, excluding the LED lenses, sidebar, and stage.
  const floor = async () => {
    expect(errors).toEqual([]);
    const { data, width } = PNG.sync.read(await page.screenshot());
    let energy = 0,
      weightedX = 0;
    for (let y = Math.ceil(bounds.y + bounds.height * 0.55); y < bounds.y + bounds.height - 5; y++)
      for (let x = Math.ceil(bounds.x); x < bounds.x + bounds.width - 5; x++) {
        const at = (y * width + x) * 4;
        if (data[at + 1] > 12 && data[at + 1] > data[at] * 1.5 && data[at + 1] > data[at + 2] * 1.5) {
          energy += data[at + 1];
          weightedX += x * data[at + 1];
        }
      }
    return { energy, x: energy ? weightedX / energy : 0 };
  };
  await expect.poll(async () => (await floor()).energy, { timeout: 10_000 }).toBeGreaterThan(1000);
  const firstFrameMs = Date.now() - start;
  const left = await floor();
  const moved = await page.request.put(`${api}/nodes/lights/parameters`, {
    data: { parameters: { brushes: brushes(27) } },
  });
  expect(moved.ok(), await moved.text()).toBe(true);
  await expect.poll(async () => (await floor()).x, { timeout: 10_000 }).toBeGreaterThan(left.x + 5);
  await page.screenshot({ path: testInfo.outputPath("180-independent-lighting.png") });
  // Benchmark the expensive case: every texel emits, rather than only the moving test segment.
  const full = await page.request.put(`${api}/nodes/lights/parameters`, {
    data: { parameters: { brushes: Array.from({ length: 180 }, () => [0, 255, 0, 255]) } },
  });
  expect(full.ok(), await full.text()).toBe(true);
  const timing = await page.evaluate(async (url) => {
    const canvas = document.querySelector("canvas")!;
    const gl = canvas.getContext("webgl2")!;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    let running = true,
      updates = 0;
    const animate = async () => {
      while (running) {
        const value = 0.5 + (updates % 5) / 8;
        const response = await fetch(`${url}/nodes/lights/parameters`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ parameters: { data: new Array(180).fill(value) } }),
        });
        if (!response.ok) throw Error(`Animation update failed: ${response.status}`);
        updates++;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    const pending = animate();
    const frames = await new Promise<{ count: number; elapsedMs: number; longestFrameMs: number }>((resolve) => {
      const started = performance.now();
      let previous = started,
        count = 0,
        longestFrameMs = 0;
      function sample(now: number) {
        count++;
        longestFrameMs = Math.max(longestFrameMs, now - previous);
        previous = now;
        if (now - started >= 2000) {
          running = false;
          resolve({ count, elapsedMs: now - started, longestFrameMs });
        } else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await pending;
    return { renderer, updates, ...frames, animationFrameRate: (frames.count * 1000) / frames.elapsedMs };
  }, api);
  expect(timing.updates).toBeGreaterThan(0);
  console.log("ROOM_LIGHTING_BENCHMARK", JSON.stringify({ firstFrameMs, ...timing }));
  await testInfo.attach("180-light-timing", {
    body: JSON.stringify({ firstFrameMs, ...timing }),
    contentType: "application/json",
  });
  expect((await page.request.delete(`${api}/nodes/lights`)).ok()).toBe(true);
  await expect.poll(async () => (await floor()).energy).toBe(0);
  expect(errors).toEqual([]);
});
