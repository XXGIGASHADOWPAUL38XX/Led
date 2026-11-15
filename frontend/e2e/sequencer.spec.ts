import { checkTimelineEditing } from "./timeline-editing-check";
import { BACKEND_PORT } from "../playwright.config";
import { expect, test } from "./fixtures";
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
  await page.goto("/player");
  await expect(page).toHaveURL(/\/player#default$/);
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await page.getByRole("button", { name: "Import music", exact: true }).click();
  await expect(page.getByLabel("Template lane for music one", { exact: true })).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "Node templates", exact: true }).click();
  await page.getByRole("combobox", { name: "Room for loading / initialization" }).click();
  await page.getByRole("option", { name: "Default room", exact: true }).click();
  await page.getByRole("button", { name: "legacy", exact: true }).click();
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
  await library.getByRole("button", { name: "Assign Green wash", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const clip = page.getByRole("form", { name: "Template clip", exact: true });
  await clip.getByLabel("End (seconds)").fill("10");
  await clip.getByRole("button", { name: "Save clip", exact: true }).click();
  await expect(page.getByRole("button", { name: "Green wash on music one", exact: true })).toBeVisible();
  await checkTimelineEditing(page);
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
  await page.screenshot({ path: info.outputPath("room-player.png") });
  expect(errors).toEqual([]);
});
