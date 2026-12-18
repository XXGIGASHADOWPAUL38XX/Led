import { checkTimelineEditing } from "./timeline-editing-check";
import { BACKEND_PORT } from "../playwright.config";
import { expect, test, Workspace } from "./fixtures";
import { decodeEnvelope } from "../src/api/protocol";

const base = `http://127.0.0.1:${BACKEND_PORT}/api/v1`;
test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });
test("room-owned templates and isolated players share portable save/load controls", async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async (options: { suggestedName: string }) => ({
        name: options.suggestedName,
        createWritable: async () => ({
          write: async (bytes: Uint8Array) =>
            localStorage.setItem(`saved:${options.suggestedName}`, JSON.stringify(Array.from(bytes))),
          close: async () => {},
        }),
      }),
    });
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/player#default$/);
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await page.getByRole("button", { name: "Import music", exact: true }).click();
  await expect(page.getByLabel("Template lane for music one", { exact: true })).toBeVisible();
  await page.goto("/node");
  await page.getByRole("button", { name: "Node templates", exact: true }).click();
  await expect(page.getByRole("button", { name: "Load selected", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "legacy", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Room for loading / initialization" })).toContainText("Default room");
  await expect(page.getByRole("button", { name: "Load selected", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Load selected", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const graph = await (await page.request.get(`${base}/graph`)).json();
  expect(graph.roomId).toBe("default");
  expect(graph.graph.nodes.filter((node: { type: string }) => node.type === "SCPlaylistPlayer")).toHaveLength(0);
  expect(graph.graph.nodes.filter((node: { type: string }) => node.type === "RoomAudio")).toHaveLength(1);
  expect(
    graph.graph.connections.every(
      (edge: { source: { nodeId: string } }) => edge.source.nodeId === "room-audio:default",
    ),
  ).toBe(true);
  const source = page.locator('[data-docked-node="room-audio:default"]');
  const material = page.locator('[data-docked-node="strip"]');
  const edges = page.locator(".react-flow__edge-path");
  await expect(source.locator("article")).toBeVisible();
  await expect(material.locator("article")).toBeVisible();
  await expect
    .poll(async () => (await source.locator("article").boundingBox())!.width)
    .toBeLessThan((await material.locator("article").boundingBox())!.width);
  await expect(edges).toHaveCount(3);
  await page.getByRole("button", { name: "Collapse room sources" }).click();
  await expect(source.locator("article")).toBeHidden();
  const roomPlayback = page.getByRole("region", { name: "Room playback", exact: true });
  await expect(roomPlayback.getByRole("button", { name: "Play show", exact: true })).toBeVisible();
  await expect(source.getByRole("button", { name: /\.audio output · connected/ })).toBeVisible();
  await expect(material.locator("article")).toBeVisible();
  await page.getByRole("button", { name: "Collapse room materials" }).click();
  await expect(material.locator("article")).toBeHidden();
  const terminal = material.getByRole("button", { name: /^strip\.data input/ });
  await expect(terminal).toBeVisible();
  const beforeZoom = await terminal.boundingBox();
  const pane = (await page.locator(".react-flow__pane").boundingBox())!;
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 180);
  await page.keyboard.up("Control");
  await expect.poll(async () => Math.abs((await terminal.boundingBox())!.x - beforeZoom!.x)).toBeLessThan(1);
  await expect(edges).toHaveCount(3);
  const originalViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 900, height: 620 });
  await expect
    .poll(async () => Math.abs((await terminal.boundingBox())!.x - beforeZoom!.x + originalViewport.width - 900))
    .toBeLessThan(1);
  await expect(roomPlayback).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(originalViewport);
  await page.getByRole("button", { name: "Expand room sources" }).click();
  await page.getByRole("button", { name: "Expand room materials" }).click();
  await expect(source.locator("article")).toBeVisible();
  await expect(material.locator("article")).toBeVisible();
  const stream = page.locator('[data-docked-node="Audio"]');
  const editOffsets = stream.getByRole("button", { name: "0 offsets · Edit", exact: true });
  const dock = (await page.getByRole("complementary", { name: "Room sources" }).boundingBox())!;
  await page.mouse.move(dock.x + 20, dock.y + dock.height / 2);
  await page.mouse.wheel(0, 430);
  await expect(editOffsets).toBeInViewport();
  await editOffsets.click();
  const lookahead = stream.getByRole("textbox", { name: "Edit Lookahead (frames)", exact: true });
  await lookahead.fill("[0, 100]");
  await lookahead.press("Tab");
  await expect(stream.getByRole("button", { name: "Audio.lookahead_1 output", exact: true })).toBeVisible();
  await expect(stream.getByRole("button", { name: "Audio.lookahead_2 output", exact: true })).toBeVisible();
  const music = roomPlayback.getByRole("combobox", { name: "Music", exact: true });
  await expect(music).toContainText("music one");
  await music.press("Enter");
  await page.getByRole("option", { name: /music two/ }).click();
  await expect(music).toContainText("music two");
  await expect(roomPlayback.getByLabel("Music timecode")).toHaveText("0:00 / 0:45");
  await roomPlayback.getByRole("slider", { name: "Music position" }).press("End");
  await expect
    .poll(async () => (await (await page.request.get(`${base}/sequencer?roomId=default`)).json()).transport.positionMs)
    .toBe(74_999);
  await expect(music).toContainText("music two");
  await roomPlayback.getByRole("slider", { name: "Music position" }).press("Home");
  await roomPlayback.getByRole("button", { name: "Play show", exact: true }).press("Enter");
  await expect(roomPlayback.getByRole("button", { name: "Pause show", exact: true })).toBeEnabled();
  await expect
    .poll(async () => (await (await page.request.get(`${base}/sequencer?roomId=default`)).json()).transport.positionMs)
    .toBeGreaterThan(30_000);
  await roomPlayback.getByRole("button", { name: "Stop show", exact: true }).press("Enter");
  await expect(music).toContainText("music one");
  await page.getByRole("button", { name: "Node templates", exact: true }).click();
  await page.getByRole("button", { name: "Save nodes", exact: true }).click();
  const nodeForm = page.getByRole("form", { name: "Save nodes", exact: true });
  await expect(nodeForm.getByLabel("Author", { exact: true })).toHaveValue("Expert");
  await nodeForm.getByLabel("Name", { exact: true }).fill("Saved nodes");
  await nodeForm.getByLabel("Genre", { exact: true }).fill("Festival");
  await nodeForm.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const nodeBytes = await page.evaluate(() => JSON.parse(localStorage.getItem("saved:Saved nodes.led")!) as number[]);
  const savedNode = decodeEnvelope(Uint8Array.from(nodeBytes));
  expect(savedNode.payload.metadata).toMatchObject({ author: "Expert", genre: "Festival", roomId: "default" });
  expect(JSON.stringify(savedNode.payload.graph)).not.toContain("playlist_url");
  expect(savedNode.payload.graph).toMatchObject({
    nodes: expect.arrayContaining([
      expect.objectContaining({ id: "Audio", parameters: expect.objectContaining({ lookahead: [0, 100] }) }),
    ]),
  });
  await page.goto("/room#default");
  await page.getByRole("button", { name: "Room templates", exact: true }).click();
  await page.getByRole("button", { name: "Save rooms", exact: true }).click();
  const roomForm = page.getByRole("form", { name: "Save rooms", exact: true });
  await roomForm.getByLabel("Name", { exact: true }).fill("Main venue");
  await roomForm.getByLabel("Author", { exact: true }).fill("Designer");
  await roomForm.getByLabel("Genre", { exact: true }).fill("Festival");
  await roomForm.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const rooms = await (await page.request.get(`${base}/assets/rooms`)).json();
  expect(rooms[0].metadata).toMatchObject({ name: "Main venue", author: "Designer", genre: "Festival" });
  await page.goto("/player#default");
  const library = page.getByRole("complementary", { name: "Template library" });
  await expect(library.getByRole("button", { name: "Assign Other wash", exact: true })).toHaveCount(0);
  await library
    .getByRole("button", { name: "Open Green wash", exact: true })
    .dragTo(page.getByLabel("Template lane for music one", { exact: true }));
  await expect(page.getByRole("button", { name: "Green wash on music one", exact: true })).toBeVisible();
  const dropped = await (await page.request.get(`${base}/sequencer?roomId=default`)).json();
  expect(dropped.project.clips[0]).toMatchObject({ startMs: 0, endMs: 30_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo show edit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Green wash on music one", exact: true })).toHaveCount(0);
  await library.getByRole("button", { name: "Assign Green wash", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const clip = page.getByRole("form", { name: "Template clip", exact: true });
  await clip.getByLabel("End (seconds)").fill("10");
  await clip.getByRole("button", { name: "Save clip", exact: true }).click();
  await expect(page.getByRole("button", { name: "Green wash on music one", exact: true })).toBeVisible();
  await checkTimelineEditing(page);
  await page.getByRole("button", { name: "Green wash on music one", exact: true }).dblclick();
  await expect(page).toHaveURL(/\/node\/online#Green%20wash$/);
  await expect(page.getByRole("heading", { name: "Green wash", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Loading node template" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Green wash", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Node templates", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Open player", exact: true }).click();
  await expect(page).toHaveURL(/\/player#default$/);
  await page.getByRole("button", { name: "Play show", exact: true }).click();
  await expect
    .poll(async () => (await (await page.request.get(`${base}/sequencer?roomId=default`)).json()).transport.positionMs)
    .toBeGreaterThan(100);
  await page.getByRole("button", { name: "Pause show", exact: true }).click();
  await page.getByRole("button", { name: "Player templates", exact: true }).click();
  await page.getByRole("button", { name: "Save players", exact: true }).click();
  const playerForm = page.getByRole("form", { name: "Save players", exact: true });
  await expect(playerForm.getByLabel("Genre", { exact: true })).toHaveCount(0);
  await playerForm.getByLabel("Name", { exact: true }).fill("Main program");
  await playerForm.getByLabel("Author", { exact: true }).fill("DJ");
  await playerForm.getByRole("button", { name: "Save file", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const playerBytes = await page.evaluate(
    () => JSON.parse(localStorage.getItem("saved:Main program.ledplayer")!) as number[],
  );
  const savedPlayer = decodeEnvelope(Uint8Array.from(playerBytes));
  expect(savedPlayer.payload.metadata).toMatchObject({ name: "Main program", author: "DJ", roomId: "default" });
  const project = savedPlayer.payload.project as {
    roomId: string;
    rooms: { id: string; name: string }[];
    templates: { roomId: string }[];
  };
  expect(project.rooms).toHaveLength(1);
  expect(project.rooms[0]).toMatchObject({ id: "default", name: "Main venue" });
  expect(project.templates.every((template) => template.roomId === "default")).toBe(true);
  await page.getByRole("combobox", { name: "Room", exact: true }).click();
  await page.getByRole("option", { name: "Other room", exact: true }).click();
  await expect(page).toHaveURL(/\/player#other$/);
  await expect(library.getByRole("button", { name: "Assign Other wash", exact: true })).toBeVisible();
  await expect(library.getByRole("button", { name: "Assign Green wash", exact: true })).toHaveCount(0);
  expect((await page.request.get(`${base}/sequencer/templates/Green%20wash.led?roomId=other`)).status()).toBe(422);
  const other = await (await page.request.get(`${base}/sequencer?roomId=other`)).json();
  expect(other.project.tracks).toHaveLength(0);
  expect(
    (
      await page.request.put(`${base}/sequencer?roomId=other`, {
        data: { baseRevision: other.revision, project: { ...other.project, templates: project.templates } },
      })
    ).status(),
  ).toBe(422);
  await page.getByRole("combobox", { name: "Room", exact: true }).click();
  await page.getByRole("option", { name: "Main venue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Green wash on music one", exact: true })).toBeVisible();
  await page.getByLabel("Open players file", { exact: true }).setInputFiles({
    name: "program.ledplayer",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(playerBytes),
  });
  await expect(page.getByRole("status").filter({ hasText: "Loaded program.ledplayer" })).toBeVisible();
  await library.getByRole("button", { name: "Open Green wash", exact: true }).dblclick();
  await expect(page).toHaveURL(/\/node\/online#Green%20wash$/);
  await expect(page.getByRole("button", { name: "Node templates", exact: true })).toBeVisible();
  await page.goto("/node#Saved%20nodes");
  await expect(page.getByRole("heading", { name: "Saved nodes", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Node templates", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Audio.lookahead_2 output", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("room-player.png") });
  expect(errors).toEqual([]);
});

test("mapped terminals and keyboard insertion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/node#Mapped%20RMS");
  const mapper = page.getByRole("article", { name: "Map Subgraph node", exact: true });
  const rms = page.getByRole("article", { name: "RMS node", exact: true });
  await expect(rms).toBeVisible();
  await expect(page.locator(".react-flow")).toHaveCount(1);
  await expect(mapper.locator("canvas")).toHaveCount(0);
  await expect(page.locator(".react-flow__edge-path")).toHaveCount(8);
  await expect(mapper.getByLabel("Subgraph JSON")).toHaveCount(0);
  const group = mapper.getByRole("combobox", { name: "Preview group", exact: true });
  await expect(group).toHaveText("1");
  const before = await (await page.request.get(`${base}/graph`)).json();
  await group.click();
  await page.getByRole("option", { name: "2", exact: true }).click();
  await expect(group).toHaveText("2");
  await expect(rms.getByRole("img", { name: "RMS", exact: true })).toBeVisible();
  expect((await (await page.request.get(`${base}/graph`)).json()).graph).toEqual(before.graph);
  await mapper.getByRole("button", { name: "Collapse map group", exact: true }).click();
  await expect(rms).toHaveCount(0);
  await mapper.getByRole("button", { name: "Expand map group", exact: true }).click();
  await expect(rms).toBeVisible();
  const output = mapper.getByRole("button", { name: /\.slice_output input/ });
  await output.press("Delete");
  await expect(output).not.toHaveAttribute("data-linked", "true");
  const workspace = new Workspace(page);
  await workspace.settled();
  await workspace.drag(
    await workspace.center(rms.getByRole("button", { name: /\.data output/ }).locator(".react-flow__handle")),
    await workspace.center(output.locator(".react-flow__handle")),
  );
  await expect(output).toHaveAttribute("data-linked", "true");
  const input = rms.getByRole("button", { name: /\.buffer_data input/ });
  await input.press("Delete");
  await expect(input).not.toHaveAttribute("data-linked", "true");
  await workspace.drag(
    await workspace.center(mapper.getByRole("button", { name: /\.slice_input output/ }).locator(".react-flow__handle")),
    await workspace.center(input.locator(".react-flow__handle")),
  );
  await expect(input).toHaveAttribute("data-linked", "true");
  const initialWidth = (await mapper.boundingBox())!.width;
  await mapper.getByText("Map Subgraph", { exact: true }).click();
  await page.keyboard.press("Control+a");
  await page.getByRole("textbox", { name: "Search nodes", exact: true }).fill("Clip");
  await page.getByRole("button", { name: "Clip", exact: true }).click();
  await page.getByRole("button", { name: "Create node", exact: true }).click();
  await expect(page.getByRole("article", { name: "Clip node", exact: true })).toBeVisible();
  await expect.poll(async () => (await mapper.boundingBox())!.width).toBeGreaterThan(initialWidth);
  await mapper.getByRole("button", { name: "Collapse map group", exact: true }).click();
  await mapper.getByRole("button", { name: "Expand map group", exact: true }).press("Control+a");
  await expect(page.getByRole("dialog", { name: "Add node", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rms).toBeVisible();
  const loaded = await page.request.put(`${base}/graph`, {
    data: {
      roomId: "default",
      graph: {
        ...before.graph,
        nodes: [...before.graph.nodes, { id: "Cluster", type: "Clustering", position: [1780, 0], parameters: {} }],
      },
    },
  });
  expect(loaded.ok()).toBe(true);
  const cluster = page.getByRole("article", { name: "Clustering node", exact: true });
  await expect(cluster).toBeVisible();
  await workspace.settled();
  await workspace.drag(
    await workspace.center(workspace.handle("Group RMS", "data", "output")),
    await workspace.center(workspace.handle("Cluster", "add_element", "input")),
  );
  await expect(workspace.terminal("Cluster", "input_0", "input")).toHaveAttribute("data-linked", "true");
  const state = await (await page.request.get(`${base}/graph`)).json();
  const descriptor = state.nodes.find((node: { id: string }) => node.id === "Cluster");
  expect(descriptor.ports).toEqual(expect.arrayContaining([expect.objectContaining({ name: "data", shape: [10, 2] })]));
  await expect(cluster.getByRole("img", { name: "Clustering", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
