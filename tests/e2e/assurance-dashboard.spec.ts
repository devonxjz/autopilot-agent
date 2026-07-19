import { expect, test } from "@playwright/test";

test.beforeEach(async ({ request }) => {
  await request.post("/api/runs/demo", { data: { type: "reset" } });
});

test("@issue27 dashboard shows run state, evidence, and survives refresh", async ({ page }) => {
  await page.goto("/assurance");

  await expect(page.getByRole("heading", { name: "Assurance Run dashboard" })).toBeVisible();
  await expect(page.getByText("run_demo_checkout_assurance", { exact: true })).toBeVisible();
  await expect(page.getByText("Known checkout regression path")).toBeVisible();
  await expect(page.getByText("Criteria normalized from objective.")).toBeVisible();
  await expect(page.getByText("Checkout regression reproduced.")).toBeVisible();
  await expect(page.getByText("Run checkout regression")).toBeVisible();
  await expect(page.getByText("Checkout confirmation loses the SAVE10 coupon discount.")).toBeVisible();
  await expect(page.getByText("NOT_READY")).toBeVisible();
  await expect(page.getByText("Before Playwright log")).toBeVisible();
  await expect(page.getByText("Failing checkout screenshot")).toBeVisible();
  await expect(page.getByText("qwen-plus")).toBeVisible();

  await page.getByLabel("Objective").fill("Confirm the dashboard keeps the user supplied release objective.");
  await page.getByRole("button", { name: "Start Assurance Run" }).click();
  await expect(page.getByTestId("run-objective")).toHaveText(
    "Confirm the dashboard keeps the user supplied release objective.",
  );

  await page.reload();
  await expect(page.getByText("run_demo_checkout_assurance", { exact: true })).toBeVisible();
  await expect(page.getByTestId("run-objective")).toHaveText(
    "Confirm the dashboard keeps the user supplied release objective.",
  );
  await expect(page.getByText("polls:")).toBeVisible();

  await page.getByRole("button", { name: "Show FAILED" }).click();
  await expect(page.getByTestId("run-state")).toHaveText("FAILED");
  await page.getByRole("button", { name: "Show INCONCLUSIVE" }).click();
  await expect(page.getByTestId("run-state")).toHaveText("INCONCLUSIVE");
  await page.getByRole("button", { name: "Show CLEANUP_REQUIRED" }).click();
  await expect(page.getByTestId("run-state")).toHaveText("CLEANUP_REQUIRED");

  await page.getByLabel("Pull request URL").fill("not-a-pr");
  await expect(page.getByText("Use a GitHub pull request URL")).toBeVisible();
});

test("@issue27 dashboard is usable in the recorded mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assurance");
  await expect(page.getByRole("heading", { name: "Assurance Run dashboard" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve Draft PR" })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});

test("@issue28 reject path keeps publication local and prevents double submission", async ({ page }) => {
  await page.goto("/assurance");

  await page.getByRole("button", { name: "Reject Draft PR" }).click();
  await expect(page.getByTestId("approval-status")).toHaveText("REJECTED");
  await expect(page.getByTestId("publication-status")).toHaveText("REJECTED");
  await expect(page.getByText("Rejected. No branch or Draft PR was published.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reject Draft PR" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Approve Draft PR" })).toBeDisabled();
});

test("@issue28 approve path shows one canonical Draft PR link", async ({ page }) => {
  await page.goto("/assurance");

  await page.getByRole("button", { name: "Approve Draft PR" }).click();
  await expect(page.getByTestId("approval-status")).toHaveText("APPROVED");
  await expect(page.getByTestId("publication-status")).toHaveText("PUBLISHED");
  const link = page.getByRole("link", { name: /Canonical Draft PR/ });
  await expect(link).toHaveAttribute("href", "https://github.com/devonxjz/autopilot-agent/pull/demo-draft");
  await expect(link).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Approve Draft PR" })).toBeDisabled();
});

test("@issue28 proposal mutation invalidates approval", async ({ page }) => {
  await page.goto("/assurance");

  await page.getByRole("button", { name: "Simulate proposal change" }).click();
  await expect(page.getByText("Proposal changed after verification.")).toBeVisible();
  await expect(page.getByTestId("approval-status")).toHaveText("INVALIDATED");
  await expect(page.getByTestId("publication-status")).toHaveText("INVALIDATED");
  await expect(page.getByRole("button", { name: "Approve Draft PR" })).toBeDisabled();
});

test("@issue28 expiry path blocks publication without implying a fix was published", async ({ page }) => {
  await page.goto("/assurance");

  await page.getByRole("button", { name: "Simulate expiry" }).click();
  await expect(page.getByTestId("approval-status")).toHaveText("EXPIRED");
  await expect(page.getByTestId("publication-status")).toHaveText("REJECTED");
  await expect(page.getByText("Expired. No branch or Draft PR was published.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve Draft PR" })).toBeDisabled();
});

test("@issue29 rehearses the complete Level-B gate flow", async ({ page, request }) => {
  await page.goto("/assurance");

  await expect(page.getByText("NOT_READY")).toBeVisible();
  await expect(page.getByText("Checkout confirmation loses the SAVE10 coupon discount.")).toBeVisible();
  await expect(page.getByText("Before Playwright log")).toBeVisible();
  await expect(page.getByText("After Playwright log")).toBeVisible();
  await expect(page.getByText("SLS audit timeline")).toBeVisible();
  await expect(page.getByText("Use the coupon-adjusted total when confirming checkout.")).toBeVisible();
  await expect(page.getByTitle("VERIFIED")).toBeVisible();

  await page.getByRole("button", { name: "Reject Draft PR" }).click();
  await expect(page.getByTestId("approval-status")).toHaveText("REJECTED");
  await expect(page.getByTestId("publication-status")).toHaveText("REJECTED");
  await expect(page.getByText("Rejected. No branch or Draft PR was published.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Canonical Draft PR/ })).toHaveCount(0);

  await request.post("/api/runs/demo", { data: { type: "reset" } });
  await page.reload();
  await page.getByRole("button", { name: "Approve Draft PR" }).click();
  await expect(page.getByTestId("approval-status")).toHaveText("APPROVED");
  await expect(page.getByTestId("publication-status")).toHaveText("PUBLISHED");
  await request.post("/api/runs/demo", { data: { type: "approve" } });
  await page.reload();
  await expect(page.getByRole("link", { name: /Canonical Draft PR/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Canonical Draft PR/ })).toHaveAttribute(
    "href",
    "https://github.com/devonxjz/autopilot-agent/pull/demo-draft",
  );

  const gateComment = page.getByTestId("gate-comment");
  await expect(gateComment).toContainText("Phase 3 Level-B gate passed");
  await expect(gateComment).toContainText("run_demo_checkout_assurance");
  await expect(gateComment).toContainText("oss://autopilot-agent/runs/run_demo/evidence/before-summary.json");
  await expect(gateComment).toContainText("sls://ap-southeast-1/autopilot-agent/run_demo_checkout_assurance");
  await expect(gateComment).toContainText("https://github.com/devonxjz/autopilot-agent/pull/demo-draft");
});
