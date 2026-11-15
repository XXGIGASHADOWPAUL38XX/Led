import { encode } from "@msgpack/msgpack";
import { decodeTemplate } from "../src/api/template";
import { defaultGraph, expect, test } from "./fixtures";

test("template tables show names and empty metadata, and load the initial graph", async ({ workspace, page }) => {
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const table = dialog.getByRole("table", { name: "Templates", exact: true });
  await expect(table.getByRole("columnheader")).toHaveText(["Name", "Genre", "Creator"]);
  const initial = table
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: "init_template", exact: true }) });
  await expect(initial.getByRole("cell")).toHaveText(["init_template", "—", "—"]);
  await expect(dialog.getByRole("table", { name: "Template description" })).toContainText("No description yet.");
  await dialog.getByRole("button", { name: "Load selected" }).click();
  await expect(dialog).toBeHidden();
  await expect(workspace.nodes()).toHaveCount(3);
  await expect(page.getByRole("status").filter({ hasText: "Loaded init_template.led" })).toBeVisible();
});

test("the save form persists metadata independently of the destination filename", async ({ workspace, page }) => {
  const metadata = { name: "Evening lights", genre: null, creator: null, description: null };
  const bytes = encode({ type: "template", payload: { version: 1, graph: defaultGraph, ui: {}, metadata } });
  await page
    .getByLabel("Open node template")
    .setInputFiles({ name: "evening.led", mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
  await expect(page.getByRole("status").filter({ hasText: "Loaded evening.led" })).toBeVisible();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await expect(page.getByRole("button", { name: "Evening lights", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        name: "saved-lights.led",
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => localStorage.setItem("saved-template", JSON.stringify(Array.from(bytes))),
          close: async () => {},
        }),
      }),
    });
  });
  await page.getByRole("button", { name: "Save template", exact: true }).click();
  const form = page.getByRole("form", { name: "Save template" });
  await expect(form.getByRole("textbox", { name: /^Name/ })).toHaveValue("Evening lights");
  await form.getByRole("textbox", { name: /^Name/ }).fill("  Evening breeze  ");
  await form.getByRole("textbox", { name: "Genre", exact: true }).fill(" Ambient ");
  await form.getByRole("textbox", { name: "Creator", exact: true }).fill(" Alex ");
  await form.getByRole("textbox", { name: "Description", exact: true }).fill(" Warm evening colors. ");
  await form.getByRole("button", { name: "Save .led file", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved saved-lights.led" })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("saved-template")!) as number[]);
  expect(decodeTemplate(Uint8Array.from(saved)).metadata).toEqual({
    name: "Evening breeze",
    genre: "Ambient",
    creator: "Alex",
    description: "Warm evening colors.",
  });
  await expect(page.getByRole("table", { name: "Template description" })).toContainText("Warm evening colors.");
  await expect(workspace.nodes()).toHaveCount(2);
});

test("blank names cannot be saved and cancelling the form leaves the workspace unchanged", async ({
  workspace,
  page,
}) => {
  let exports = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/v1/graph") exports++;
  });
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: "Save template", exact: true }).click();
  const form = page.getByRole("form", { name: "Save template" });
  const name = form.getByRole("textbox", { name: /^Name/ });
  await name.fill("   ");
  await form.getByRole("button", { name: "Save .led file", exact: true }).click();
  expect(await name.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(false);
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("table", { name: "Templates", exact: true })).toBeVisible();
  expect(exports).toBe(0);
  await expect(workspace.nodes()).toHaveCount(2);
});
