import { expect, type Page } from "@playwright/test";
import { BACKEND_PORT } from "../playwright.config";
import type { ShowSnapshot } from "../src/api/sequencer";

const api = `http://127.0.0.1:${BACKEND_PORT}/api/v1/sequencer?roomId=default`;
export async function checkTimelineEditing(page: Page) {
  const state = async () => (await (await page.request.get(api)).json()) as ShowSnapshot;
  const initial = await state();
  const id = initial.project.clips[0].id;
  const root = (id: string) => page.locator(`[data-template-clip="${id}"]`);
  const body = (id: string) => root(id).locator("[data-clip-body]");
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await body(id).click();
  await expect(body(id)).toBeFocused();
  const zoom = page.locator("[data-timeline-zoom]");
  const box = (await zoom.boundingBox())!;
  await zoom.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  const pixelsPerSecond = (await root(id).boundingBox())!.width / 10;
  const start = (await body(id).boundingBox())!;
  const x = start.x + start.width / 2,
    y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pixelsPerSecond * 4, y, { steps: 10 });
  await expect(page.getByLabel("Clip placement", { exact: true })).toContainText("0:04.000");
  expect((await state()).project.clips[0].startMs).toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await state()).project.clips[0].startMs).toBe(4000);
  await expect(body(id)).toBeFocused();
  await page.keyboard.press(`${modifier}+z`);
  await expect.poll(async () => (await state()).project.clips[0].startMs).toBe(0);
  const cancelStart = (await body(id).boundingBox())!;
  await page.mouse.move(cancelStart.x + cancelStart.width / 2, cancelStart.y + cancelStart.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    cancelStart.x + cancelStart.width / 2 + pixelsPerSecond * 3,
    cancelStart.y + cancelStart.height / 2,
  );
  await expect(page.getByLabel("Clip placement", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await state()).project.clips[0].startMs).toBe(0);
  await expect(page.getByLabel("Clip placement", { exact: true })).toHaveCount(0);
  const copyStart = (await body(id).boundingBox())!;
  await page.mouse.move(copyStart.x + copyStart.width / 2, copyStart.y + copyStart.height / 2);
  await page.keyboard.down(modifier);
  await page.mouse.down();
  await page.mouse.move(copyStart.x + copyStart.width / 2 + pixelsPerSecond * 10, copyStart.y + copyStart.height / 2, {
    steps: 12,
  });
  await expect(page.getByLabel("Clip placement", { exact: true })).toContainText("Copy");
  expect((await state()).project.clips).toHaveLength(1);
  await page.mouse.up();
  await page.keyboard.up(modifier);
  await expect.poll(async () => (await state()).project.clips.length).toBe(2);
  const copied = (await state()).project.clips.find((clip) => clip.id !== id)!;
  expect(copied.startMs).toBe(10_000);
  await body(copied.id).focus();
  await page.keyboard.press(`${modifier}+c`);
  await page.keyboard.press(`${modifier}+v`);
  await expect.poll(async () => (await state()).project.clips.length).toBe(3);
  const pasted = (await state()).project.clips.find((clip) => clip.id !== id && clip.id !== copied.id)!;
  expect(pasted.startMs).toBe(20_000);
  await expect(body(pasted.id)).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await state()).project.clips.length).toBe(2);
  await expect(page.getByLabel("Timeline editing area", { exact: true })).toBeFocused();
  await page.keyboard.press(`${modifier}+z`);
  await expect.poll(async () => (await state()).project.clips.length).toBe(3);
  const first = (await body(id).boundingBox())!;
  const nextLane = (await page.getByLabel("Template lane for music two", { exact: true }).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2 + pixelsPerSecond * 30, nextLane.y + 36, { steps: 18 });
  await expect(page.getByLabel("Clip placement", { exact: true })).toContainText("music two · 0:00.000");
  await page.mouse.up();
  await expect
    .poll(async () => (await state()).project.clips.find((clip) => clip.id === id)?.occurrenceId)
    .toBe(initial.project.tracks[1].id);
  await expect(body(id)).toBeFocused();
  await page.keyboard.press(`${modifier}+z`);
  await expect
    .poll(async () => (await state()).project.clips.find((clip) => clip.id === id)?.occurrenceId)
    .toBe(initial.project.tracks[0].id);
  let snapshot = await state();
  const long = {
    ...initial.project,
    tracks: initial.project.tracks.map((track) => ({ ...track, durationMs: 3_600_000 })),
  };
  expect((await page.request.put(api, { data: { baseRevision: snapshot.revision, project: long } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  const zoomThumb = page.getByRole("slider", { name: "Timeline zoom", exact: true });
  await expect.poll(async () => Number.parseFloat((await zoomThumb.getAttribute("aria-valuetext"))!)).toBeLessThan(1);
  const before = Number(await zoomThumb.getAttribute("aria-valuenow"));
  const viewport = page.locator("[data-timeline-scroll]");
  const bounds = (await viewport.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + 60);
  await page.mouse.wheel(0, 150);
  await expect.poll(async () => Number(await zoomThumb.getAttribute("aria-valuenow"))).toBeLessThan(before);
  const pinched = Number(await zoomThumb.getAttribute("aria-valuenow"));
  await viewport.dispatchEvent("wheel", {
    ctrlKey: true,
    deltaY: -100,
    clientX: bounds.x + bounds.width * 0.7,
    clientY: bounds.y + 60,
  });
  await expect.poll(async () => Number(await zoomThumb.getAttribute("aria-valuenow"))).toBeGreaterThan(pinched);
  snapshot = await state();
  expect(
    (await page.request.put(api, { data: { baseRevision: snapshot.revision, project: initial.project } })).ok(),
  ).toBe(true);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(body(id)).toBeVisible();
}
