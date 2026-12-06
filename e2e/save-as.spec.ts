import { expect, test, type Page } from "@playwright/test";
import { box } from "./helpers";

// Save As in a browser with no save picker (`?io=basic`, as Firefox and Safari have none): the
// file is a download, so its name is asked first with the app's own dialog
// (src/components/NameDialog.tsx), and nothing goes to the downloads under a name nobody chose.
// Ctrl+S on an untitled model still downloads Untitled.shz at once, and says where it went.
const requireKernel = !!process.env.REQUIRE_KERNEL;

async function ready(page: Page) {
  await page.goto("/?io=basic&autosave=0");
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

/** A menu item, by the start of its name (the keys come after it). */
async function menu(page: Page, top: string, item: string) {
  await page.getByRole("button", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

const saveAsDialog = (page: Page) => page.getByRole("dialog", { name: "Save As" });

test("Save As asks the file's name, and the download is that name with .shz", async ({ page }) => {
  await ready(page);
  await box(page);
  await menu(page, "File", "Save As…");
  const name = saveAsDialog(page).getByLabel("File name");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Untitled");
  await name.fill("kitchen");
  const [d] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect(d.suggestedFilename()).toBe("kitchen.shz");
  await expect(saveAsDialog(page)).toHaveCount(0);
  await expect(page).toHaveTitle("kitchen - Sawpeoko");
  await expect(page.locator("#hint")).toContainText("Saved kitchen.shz to your browser's downloads");

  // Save As again offers the name it has now.
  await menu(page, "File", "Save As…");
  await expect(saveAsDialog(page).getByLabel("File name")).toHaveValue("kitchen");
  await page.keyboard.press("Escape");
  await expect(saveAsDialog(page)).toHaveCount(0);
});

test("Escape in the question saves nothing: the model stays untitled, and Ctrl+S still downloads it at once", async ({ page }) => {
  await ready(page);
  await box(page);
  await menu(page, "File", "Save As…");
  await expect(saveAsDialog(page).getByLabel("File name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(saveAsDialog(page)).toHaveCount(0);
  await expect(page.locator("#hint")).not.toContainText("Saved");
  // Ctrl+S: the model goes to the downloads under its name, and the hint says so, and how to name it.
  const [d] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(d.suggestedFilename()).toBe("Untitled.shz");
  await expect(page).toHaveTitle("Untitled - Sawpeoko");
  await expect(page.locator("#hint")).toContainText("Saved Untitled.shz to your browser's downloads");
  await expect(page.locator("#hint")).toContainText("Save As names it.");
});
