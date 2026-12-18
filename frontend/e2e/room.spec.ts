import { PNG } from "pngjs";
import { PerspectiveCamera, Vector3 } from "three";
import { BandLighting } from "../src/features/room/scene/band-lighting";
import { BACKEND_PORT } from "../playwright.config";
import { expect, test } from "./fixtures";

// Deterministic software WebGL for CI and headless Chromium.
test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

test("room is directly addressable and returns to the node workspace", async ({ workspace, page }) => {
  await page.goto("/room");
  await expect(page.getByRole("heading", { name: "Festival room", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Festival room preview" }).locator("canvas")).toBeVisible();
  await expect(page.getByText("Default room · no LED fixtures placed")).toBeVisible();
  await expect(workspace.nodes()).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Festival room", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Back to workspace" }).click();
  await expect(page).toHaveURL("/");
  await expect(workspace.nodes()).toHaveCount(2);
});

test("the workspace keeps 3D rendering lazy until the room is opened", async ({ workspace, page }) => {
  const roomAssets: string[] = [];
  page.on("request", (request) => {
    if (/\/assets\/(three|room-page)-/.test(new URL(request.url()).pathname)) roomAssets.push(request.url());
  });
  await page.reload();
  await expect(workspace.nodes()).toHaveCount(2);
  expect(roomAssets).toEqual([]);
  await page.getByRole("link", { name: "Room preview", exact: true }).click();
  await expect(page).toHaveURL("/room#default");
  await expect(page.getByRole("region", { name: "Festival room preview" }).locator("canvas")).toBeVisible();
  expect(roomAssets.length).toBeGreaterThan(0);
});

test("large_neons includes its 180-LED room band", async ({ workspace, page }) => {
  await page.getByLabel("Open node template").setInputFiles("../backend/templates/node_templates/large_neons.led");
  await expect(page.getByRole("status").filter({ hasText: "Loaded large_neons.led" })).toBeVisible();
  await expect(workspace.node("LEDs")).toBeVisible();
  await page.getByRole("link", { name: "Room preview", exact: true }).click();
  await expect(page).toHaveURL("/room#default");
  await expect(page.getByRole("list", { name: "Room elements" }).getByRole("heading", { level: 3 })).toHaveText([
    "LEDs · 180 LEDs",
  ]);
});

test("LED nodes create live horizontal bands, resize, and unsubscribe on removal", async ({ page }, testInfo) => {
  const { decode } = await import("@msgpack/msgpack");
  const removed: { nodeId: string; element: string }[] = [];
  const sizes = new Map<string, number>();
  page.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      if (typeof payload === "string") return;
      const message = decode(payload) as { type: string; payload: { remove?: typeof removed } };
      if (message.type === "streams.update") removed.push(...(message.payload.remove ?? []));
    });
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload === "string") return;
      const message = decode(payload) as {
        type: string;
        payload: { values?: { nodeId: string; element: string; value: { shape: number[] } }[] };
      };
      if (message.type === "frame")
        for (const item of message.payload.values ?? [])
          sizes.set(`${item.nodeId}.${item.element}`, item.value.shape[0]);
    });
  });
  const api = `http://127.0.0.1:${BACKEND_PORT}/api/v1`;
  const parameters = (count: number, color: number[]) => ({
    number_points: count,
    data: new Array(count).fill(1),
    brushes: Array.from({ length: count }, () => color),
  });
  const loaded = await page.request.put(`${api}/graph`, {
    data: {
      graph: {
        nodes: [
          { id: "legacy-strip", type: "BarGraphChart", parameters: parameters(12, [255, 30, 100, 255]) },
          { id: "stage-strip", type: "LedsNode", parameters: parameters(4, [0, 100, 255, 255]) },
        ],
        connections: [],
      },
    },
  });
  expect(loaded.ok(), await loaded.text()).toBe(true);
  await page.goto("/room#default");
  const bands = page.getByRole("list", { name: "Room elements" });
  await expect(bands.getByRole("heading", { level: 3 })).toHaveText(["legacy-strip · 12 LEDs", "stage-strip · 4 LEDs"]);
  await expect.poll(() => sizes.get("legacy-strip.brushes")).toBe(12);
  const graph = (await (await page.request.get(`${api}/graph`)).json()).graph;
  expect(graph.nodes.every((node: { type: string }) => node.type === "LedsNode")).toBe(true);
  const resized = await page.request.put(`${api}/nodes/legacy-strip/parameters`, {
    data: { parameters: parameters(6, [0, 255, 100, 255]) },
  });
  expect(resized.ok(), await resized.text()).toBe(true);
  await expect(bands.getByRole("heading", { level: 3 })).toHaveText(["legacy-strip · 6 LEDs", "stage-strip · 4 LEDs"]);
  await expect.poll(() => sizes.get("legacy-strip.brushes")).toBe(6);
  await page.screenshot({ path: testInfo.outputPath("default-room-led-bands.png") });
  expect((await page.request.delete(`${api}/nodes/stage-strip`)).ok()).toBe(true);
  await expect(bands.getByRole("heading", { level: 3 })).toHaveText(["legacy-strip · 6 LEDs"]);
  await expect
    .poll(() =>
      removed
        .filter((item) => item.nodeId === "stage-strip")
        .map((item) => item.element)
        .sort(),
    )
    .toEqual(["brushes", "data"]);
});

test("room LEDs follow upstream color, brightness, and alpha without remounting", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const api = `http://127.0.0.1:${BACKEND_PORT}/api/v1`;
  const connection = (source: string, element: string, target: string, input: string) => ({
    id: `${source}-${target}-${input}`,
    source: { nodeId: source, element },
    target: { nodeId: target, element: input },
  });
  const loaded = await page.request.put(`${api}/graph`, {
    data: {
      graph: {
        nodes: [
          { id: "level", type: "ConstantArray", parameters: { length: 180, input_value: 1 } },
          { id: "alpha", type: "ConstantArray", parameters: { length: 180, input_value: 1 } },
          { id: "color", type: "SingleColor", parameters: { number_points: 180, color: [255, 0, 0] } },
          { id: "rgba", type: "RGBAPipeline", parameters: { number_points: 180 } },
          { id: "lights", type: "LedsNode", parameters: { number_points: 180 } },
        ],
        connections: [
          connection("color", "data", "rgba", "rgb"),
          connection("alpha", "data", "rgba", "alpha"),
          connection("level", "data", "lights", "data"),
          connection("rgba", "rgba", "lights", "brushes"),
        ],
      },
    },
  });
  expect(loaded.ok(), await loaded.text()).toBe(true);
  await page.goto("/room#default");
  await expect(page.getByRole("region", { name: "Festival room preview" }).locator("canvas")).toBeVisible();
  // Inspect actual rendered pixels, rather than merely checking that WebSocket frames arrived.
  const output = async () => {
    const { data: pixels, width, height } = PNG.sync.read(await page.screenshot());
    let red = 0,
      green = 0,
      minX = width,
      maxX = 0,
      minY = height,
      maxY = 0;
    for (let at = 0; at < pixels.length; at += 4) {
      if (pixels[at] > 30 && pixels[at] > pixels[at + 1] * 2) red++;
      if (pixels[at + 1] > 30 && pixels[at + 1] > pixels[at] * 2) green++;
      if (
        (pixels[at] > 250 && pixels[at] > pixels[at + 1] * 2) ||
        (pixels[at + 1] > 250 && pixels[at + 1] > pixels[at] * 2)
      ) {
        const index = at / 4,
          x = index % width,
          y = Math.floor(index / width);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    return { red, green, width: maxX - minX, height: maxY - minY };
  };
  const update = async (id: string, parameters: Record<string, unknown>) => {
    const response = await page.request.put(`${api}/nodes/${id}/parameters`, { data: { parameters } });
    expect(response.ok(), await response.text()).toBe(true);
  };
  // Lit surfaces cover far more pixels than the small LED lenses and their bloom.
  await expect.poll(async () => (await output()).red).toBeGreaterThan(1000);
  await page.screenshot({ path: testInfo.outputPath("room-illumination.png") });
  const panel = page.getByRole("complementary", { name: "Room elements" });
  const angle = panel.getByRole("textbox", { name: "Inclination (°)", exact: true });
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(panel.getByRole("textbox")).toHaveCount(1);
  await expect
    .poll(async () => {
      const image = await output();
      return image.width > image.height;
    })
    .toBe(true);
  await angle.fill("90");
  await expect
    .poll(async () => {
      const image = await output();
      return image.width > image.height;
    })
    .toBe(true);
  await angle.press("Escape");
  await expect(angle).toHaveValue("0");
  await angle.fill("-");
  await expect(angle).toHaveAttribute("aria-invalid", "true");
  await angle.press("Tab");
  await expect(angle).toHaveValue("0");
  await angle.fill("90");
  await angle.press("Enter");
  await update("color", { color: [0, 255, 0] });
  await expect.poll(async () => (await output()).green).toBeGreaterThan(1000);
  await update("level", { input_value: 0 });
  await expect.poll(async () => (await output()).green).toBe(0);
  await update("level", { input_value: 1 });
  await expect.poll(async () => (await output()).green).toBeGreaterThan(1000);
  await update("alpha", { input_value: 0 });
  await expect.poll(async () => (await output()).green).toBe(0);
  await page.getByRole("link", { name: "Back to workspace" }).click();
  await page.getByRole("link", { name: "Room preview", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Inclination (°)", exact: true })).toHaveValue("90");
});

test("shared illumination cannot make inactive LEDs appear lit", async ({ page }, testInfo) => {
  const api = `http://127.0.0.1:${BACKEND_PORT}/api/v1`;
  const count = 180;
  const loaded = await page.request.put(`${api}/graph`, {
    data: {
      graph: {
        nodes: [
          {
            id: "dark",
            type: "LedsNode",
            parameters: {
              number_points: count,
              data: new Array(count).fill(1),
              brushes: Array.from({ length: count }, () => [0, 255, 0, 0]),
            },
          },
          {
            id: "source",
            type: "LedsNode",
            parameters: {
              number_points: count,
              data: new Array(count).fill(1),
              brushes: Array.from({ length: count }, () => [0, 255, 0, 255]),
            },
          },
        ],
        connections: [],
      },
    },
  });
  expect(loaded.ok(), await loaded.text()).toBe(true);
  await page.goto("/room#default");
  const source = page.locator('[data-room-element="source"]');
  await source.getByRole("textbox", { name: "Inclination (°)" }).fill("90");
  await source.getByRole("textbox").press("Enter");
  const canvas = page.getByRole("region", { name: "Festival room preview" }).locator("canvas");
  const bounds = (await canvas.boundingBox())!;
  const camera = new PerspectiveCamera(50, bounds.width / bounds.height, 0.1, 80);
  camera.position.set(15, 9, 17);
  camera.lookAt(0, 1.5, -2);
  camera.updateMatrixWorld();
  const samples = new BandLighting(count, 10).positions.map(([x]) => {
    const projected = new Vector3(x, 1.6, -5).project(camera);
    return {
      x: Math.round(bounds.x + ((projected.x + 1) * bounds.width) / 2),
      y: Math.round(bounds.y + ((1 - projected.y) * bounds.height) / 2),
    };
  });
  const pixels = async () => {
    const image = PNG.sync.read(await page.screenshot());
    let lit = 0;
    for (let offset = 0; offset < image.data.length; offset += 4)
      if (image.data[offset + 1] > 80 && image.data[offset + 1] > image.data[offset] * 2) lit++;
    const samplesGreen = samples.map(({ x, y }) => {
      let green = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) green = Math.max(green, image.data[((y + dy) * image.width + x + dx) * 4 + 1]);
      return green;
    });
    return { samplesGreen, lit };
  };
  await expect.poll(async () => (await pixels()).lit).toBeGreaterThan(1000);
  // Every inactive LED must stay dark under another strip's active spill.
  await expect.poll(async () => Math.max(...(await pixels()).samplesGreen)).toBeLessThan(80);
  await page.screenshot({ path: testInfo.outputPath("inactive-leds-under-illumination.png") });
});
