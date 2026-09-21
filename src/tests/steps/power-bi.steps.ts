import { Given, Then } from "@cucumber/cucumber";
import fs from "fs";
import path from "path";
import type { Frame, Page } from "@playwright/test";
import type { CustomWorld } from "../support/world";

const growthEngineURL = "https://360vn.preprod.accenture.com/home/report/growth-engine-dashboard?Id=136"
const downloadsDir = path.resolve(process.cwd(), "downloads");


Given("I open the Growth Engine URL", async function (this: CustomWorld) {
    await this.page!.goto(growthEngineURL);
});

/**
 * Locates the Power BI report iframe and waits for its internal loading
 * spinner to disappear, indicating the embedded report has finished
 * fetching/rendering its data. This is a stronger readiness signal than the
 * outer page's "load" event, since Power BI keeps persistent connections
 * open for live data and renders its content asynchronously inside the
 * iframe after the outer page has already loaded.
 *
 * Fails loudly (throws) if the spinner never disappears, instead of
 * silently continuing - a silent continue previously caused downstream
 * steps (e.g. CSV export) to capture the loading spinner itself as "data"
 * without any indication of failure. A screenshot is saved for diagnostics
 * whenever the wait times out.
 */
async function waitForDashboardReportReady(page: Page, timeoutMs = 120 * 1000) {
    // Wait for at least one iframe to be attached to the page before searching.
    await page.waitForSelector("iframe", { state: "attached" });

    // Try to find a PowerBI-looking iframe by common URL fragments,
    // falling back to the first iframe on the page if none match.
    const powerBiSrcFragments = ["powerbi.com", "reportEmbed", "/report/"];
    let frameHandle = null;
    for (const fragment of powerBiSrcFragments) {
        frameHandle = await page.$(`iframe[src*="${fragment}"]`);
        if (frameHandle) break;
    }
    if (!frameHandle) {
        frameHandle = await page.$("iframe");
    }

    const frame = await frameHandle?.contentFrame();
    if (!frame) throw new Error("PowerBI iframe not found");

    // Wait for the "Power BI loading" spinner to disappear before proceeding.
    // Its presence means the report visuals haven't rendered yet.
    const loadingImg = frame.locator('img[alt="Power BI loading"], img[title="Power BI loading"]');
    try {
        await loadingImg.waitFor({ state: "detached", timeout: timeoutMs });
    } catch (error) {
        fs.mkdirSync(downloadsDir, { recursive: true });
        const screenshotPath = path.join(downloadsDir, `powerbi-load-timeout-${Date.now()}.png`);
        try {
            await page.screenshot({ path: screenshotPath, fullPage: true });
        } catch {
            // Best-effort diagnostic only; ignore screenshot failures.
        }
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
            `Power BI report loading spinner did not disappear within ${timeoutMs}ms (frame url: ${frame.url()}). ` +
            `Report data likely never rendered. Diagnostic screenshot saved to: ${screenshotPath}. Original error: ${reason}`,
        );
    }

    return frame;
}

/**
 * Exports the underlying data of the first visual in a Power BI report
 * frame to a CSV file, using Power BI's native "Export data" context-menu
 * feature (right-click a visual -> Export data -> Export).
 *
 * This is required because Power BI chart visuals are typically rendered
 * via canvas/SVG with no accessible data tree - scraping the accessibility
 * tree (ariaSnapshot) previously returned zero rows for such visuals.
 * Only Power BI's own export feature can recover the underlying numeric
 * data reliably.
 *
 * Visual container class/attribute names vary across Power BI versions, so
 * a broad set of known selectors is tried (including child frames, since
 * some embeds nest an additional iframe per visual). If none match, a
 * screenshot and a summary of the frame's DOM are captured to aid
 * diagnosis instead of failing with no context.
 *
 * Security note: exported data is written to the local `downloads`
 * directory only; no data leaves the test machine via this helper.
 */
async function exportVisualDataToCsv(frame: Frame, page: Page, destinationPath: string) {
    const visualSelectors = [
        '[data-testid="visual-container"]',
        ".visualContainer",
        ".visualContainerModern",
        ".visual-container-component",
        ".visualContainerHost",
        "visual-container-repeat",
        '[role="figure"]',
        '[role="group"][aria-label]',
    ].join(", ");

    // Search the given frame first, then any nested child frames (some
    // Power BI embeds render each visual inside its own sub-iframe).
    const candidateFrames = [frame, ...frame.childFrames()];
    let visual = null;
    let visualFrame: Frame = frame;
    for (const candidateFrame of candidateFrames) {
        const candidate = candidateFrame.locator(visualSelectors).first();
        if ((await candidate.count().catch(() => 0)) > 0) {
            visual = candidate;
            visualFrame = candidateFrame;
            break;
        }
    }

    if (!visual) {
        // Capture diagnostics before failing: screenshot + a raw HTML dump.
        // Note: frame.evaluate() runs in the page's main JS world, which
        // app.powerbi.com blocks via a strict CSP (no unsafe-eval) - it would
        // throw here. frame.content() runs in Playwright's isolated utility
        // world instead, which Chromium exempts from page CSP, so it works
        // reliably for diagnostics even on CSP-hardened pages like this one.
        fs.mkdirSync(downloadsDir, { recursive: true });
        const timestamp = Date.now();
        const screenshotPath = path.join(downloadsDir, `powerbi-no-visual-${timestamp}.png`);
        const htmlDumpPath = path.join(downloadsDir, `powerbi-frame-dump-${timestamp}.html`);

        try {
            await page.screenshot({ path: screenshotPath, fullPage: true });
        } catch {
            // Best-effort diagnostic only; ignore screenshot failures.
        }

        let diagnosticCounts: Record<string, number> | null = null;
        const html = await frame.content().catch(() => null);
        if (html) {
            fs.writeFileSync(htmlDumpPath, html, "utf-8");
            const countMatches = (pattern: RegExp) => (html.match(pattern) ?? []).length;
            diagnosticCounts = {
                canvas: countMatches(/<canvas[\s>]/gi),
                svg: countMatches(/<svg[\s>]/gi),
                iframe: countMatches(/<iframe[\s>]/gi),
                "class*=visual": countMatches(/class="[^"]*visual[^"]*"/gi),
                "role=figure": countMatches(/role="figure"/gi),
                "role=group": countMatches(/role="group"/gi),
                "data-testid": countMatches(/data-testid="[^"]*"/gi),
            };
        }

        throw new Error(
            "No exportable Power BI visual found in the report frame. " +
            `Diagnostic screenshot: ${screenshotPath}. ` +
            (html ? `Full HTML dump: ${htmlDumpPath}. ` : "HTML dump also failed to capture. ") +
            `Frame URL: ${frame.url()}. ` +
            `Element counts: ${JSON.stringify(diagnosticCounts)}.`,
        );
    }

    await visual.scrollIntoViewIfNeeded();
    // Right-click opens Power BI's built-in visual context menu, which
    // includes "Export data" when the report/visual allows exporting.
    await visual.click({ button: "right" });

    const exportMenuItem = visualFrame.getByText("Export data", { exact: false });
    try {
        await exportMenuItem.waitFor({ state: "visible", timeout: 10 * 1000 });
    } catch {
        throw new Error(
            "\"Export data\" option was not found in the visual's context menu. " +
            "This report/visual may have export disabled by the tenant or report author.",
        );
    }
    await exportMenuItem.click();

    // The export dialog may offer "Underlying data" vs "Summarized data".
    // Prefer underlying (raw) data when available for a more complete export.
    const underlyingDataOption = visualFrame.getByText("Underlying data", { exact: false });
    if ((await underlyingDataOption.count()) > 0) {
        await underlyingDataOption.click();
    }

    const exportButton = visualFrame.getByRole("button", { name: /export/i });
    const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 30 * 1000 }),
        exportButton.click(),
    ]);

    await download.saveAs(destinationPath);
}

// Generated by GitHub Copilot - Sep-21-2026
Then("I wait for the dashboard report to finish loading",
    { timeout: 150 * 1000 },
    async function (this: CustomWorld) {
        await waitForDashboardReportReady(this.page!);
    },
);

Then("I extract dashboard data to CSV",
    { timeout: 150 * 1000 },
    async function (this: CustomWorld) {
        const frame = await waitForDashboardReportReady(this.page!);
        const filePath = path.join(downloadsDir, "powerbi-export.csv");
        fs.mkdirSync(downloadsDir, { recursive: true });

        await exportVisualDataToCsv(frame, this.page!, filePath);
        console.log(`CSV exported to: ${filePath}`);
    },
);



