import { expect, test } from "@playwright/test";

test("coupon discount is preserved through checkout confirmation", async ({
  page,
}, testInfo) => {
  const consoleMessages: string[] = [];
  const failedRequests: string[] = [];

  page.on("console", (message) => {
    consoleMessages.push(`${message.type()}: ${message.text()}`.slice(0, 240));
  });
  page.on("requestfailed", (request) => {
    failedRequests.push(
      `${request.method()} ${request.url()} :: ${
        request.failure()?.errorText ?? "unknown failure"
      }`.slice(0, 240),
    );
  });

  try {
    await page.goto("/");

    await page.getByLabel("Coupon code").fill("SAVE10");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect(page.getByTestId("coupon-status")).toHaveText(
      "Coupon SAVE10 applied",
    );
    await expect(page.getByTestId("discount")).toHaveText("-27.000 ₫");
    await expect(page.getByTestId("cart-total")).toHaveText("243.000 ₫");

    await page.getByRole("button", { name: "Checkout" }).click();

    await expect(page.getByTestId("order-total")).toHaveText("243.000 ₫");
    const confirmationScreenshot = testInfo.outputPath("checkout-confirmation.png");
    await page.screenshot({ path: confirmationScreenshot, fullPage: true });
    await testInfo.attach("checkout-confirmation", {
      path: confirmationScreenshot,
      contentType: "image/png",
    });
  } catch (error) {
    await testInfo.attach("concise-console.log", {
      body: consoleMessages.slice(-20).join("\n") || "No console messages.",
      contentType: "text/plain",
    });
    await testInfo.attach("concise-network.log", {
      body: failedRequests.slice(-20).join("\n") || "No failed requests.",
      contentType: "text/plain",
    });
    throw error;
  }
});
