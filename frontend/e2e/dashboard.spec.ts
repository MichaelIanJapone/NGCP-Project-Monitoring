import { expect, test, type Page } from "@playwright/test";

const password = process.env.DEMO_PASSWORD;
test.skip(!password, "Set DEMO_PASSWORD for the backend demo seed");

async function login(page: Page, account: string, secret = password!) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`demo.${account}@example.invalid`);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
test("protects routes, handles bad credentials, and invalidates logout", async ({
  page,
}) => {
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login$/);
  await login(page, "manager", "incorrect-password");
  await expect(page.getByRole("alert")).toHaveText(
    "The email or password is incorrect.",
  );
  await login(page, "manager");
  await expect(page).toHaveURL(/\/overview$/);
  await page.getByRole("button", { name: /fictional demo manager/i }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/v1/auth/me")).status()).toBe(401);
});
for (const [account, role, count] of [
  ["manager", "Manager", 3],
  ["head-a", "Senior Head", 3],
  ["engineer-c", "Engineer", 3],
] as const) {
  test(`${role} sees the shared readiness counts`, async ({ page }) => {
    await login(page, account);
    const indicators = page.getByRole("region", {
      name: "Readiness indicators",
    });
    await expect(
      indicators.getByRole("button", {
        name: new RegExp(`Monitored Plants ${count} `),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(role + "$") }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(
      account === "manager" ? 1 : 0,
    );
  });
}
test("opens details, filters readiness and navigates placeholders", async ({
  page,
}) => {
  await login(page, "manager");
  await expect(page.locator(".marker.cod").first()).toHaveAttribute(
    "aria-label",
    "DOE Target COD Feb 2030",
  );
  await page.getByRole("button", { name: /Mismatched 1/ }).click();
  await expect(
    page.getByRole("button", { name: "Fictional demo plant 1" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Fictional demo plant 2" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Fictional demo plant 1" })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Fictional demo late component" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close plant details" }).click();
  await expect(
    page.getByRole("button", { name: "Timeline range" }),
  ).toHaveCount(0);
  await expect(page.locator(".marker.cod")).toHaveCount(1);
  for (const name of ["Reports", "Settings"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Module under development" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.getByRole("link", { name: "Back to Overview" }).click();
  }
});
test("keeps the dashboard usable after API errors", async ({ page }) => {
  await page.route("**/api/v1/dashboard/summary", (route) =>
    route.fulfill({ status: 500 }),
  );
  await login(page, "manager");
  await expect(page.getByRole("alert")).toContainText(
    "Could not load readiness counts.",
  );
  await expect(
    page.getByRole("heading", {
      name: "Generation–Transmission Readiness Timeline",
    }),
  ).toBeVisible();
});
