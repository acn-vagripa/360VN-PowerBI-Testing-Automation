import { Given, Then } from "@cucumber/cucumber";
import fs from "fs";
import path from "path";
import type { CustomWorld } from "../support/world";

const growthEngineURL = "https://360vn.preprod.accenture.com/home/report/growth-engine-dashboard?Id=136"
const downloadsDir = path.resolve(process.cwd(), "downloads");


Given("I open the Growth Engine URL", async function (this: CustomWorld) {
    await this.page!.goto(growthEngineURL);
});


Then("I extract dashboard data to CSV",
    { timeout: 60 * 1000 },
    async function (this: CustomWorld) {

        // Wait for at least one iframe to be attached to the page before searching.
        await this.page!.waitForSelector("iframe", { state: "attached" });

        const iframeSrcs = await this.page!.$$eval("iframe", (frames) =>
            frames.map((f) => f.getAttribute("src") ?? ""),
        );
        console.log("Iframes found on page:", iframeSrcs);

        // Try to find a PowerBI-looking iframe by common URL fragments,
        // falling back to the first iframe on the page if none match.
        const powerBiSrcFragments = ["powerbi.com", "reportEmbed", "/report/"];
        let frameHandle = null;
        for (const fragment of powerBiSrcFragments) {
            frameHandle = await this.page!.$(`iframe[src*="${fragment}"]`);
            if (frameHandle) break;
        }
        if (!frameHandle) {
            frameHandle = await this.page!.$("iframe");
        }

        const frame = await frameHandle?.contentFrame();
        if (!frame) throw new Error("PowerBI iframe not found");

        // Wait for the "Power BI loading" spinner to disappear before snapshotting.
        // Its presence means the report visuals haven't rendered yet.
        const loadingImg = frame.locator('img[alt="Power BI loading"], img[title="Power BI loading"]');
        try {
            await loadingImg.waitFor({ state: "detached", timeout: 45 * 1000 });
        } catch {
            console.warn("Loading spinner did not disappear within timeout; snapshot may be incomplete.");
        }

        const snapshot = await frame.locator("body").ariaSnapshot();

        // ariaSnapshot() returns a YAML-like indented tree, e.g.:
        //   - table "Wins and Win Rates":
        //     - row "Small $13,442M (2.5%) 48.9% (263)bps"
        // Parse each non-empty line into a [indentLevel, text] row for CSV export.
        const lines = snapshot.split("\n").filter(line => line.trim().length > 0);
        const rows: string[][] = lines.map(line => {
            const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
            const text = line.trim().replace(/^- /, "");
            return [String(indent), text];
        });

        const csv = rows
            .map(r => r.map(v => `"${v.replace(/"/g, '""')}"`).join(","))
            .join("\n");

        fs.mkdirSync(downloadsDir, { recursive: true });
        const filePath = path.join(downloadsDir, "powerbi-export.csv");
        fs.writeFileSync(filePath, csv, "utf-8");
        console.log(`CSV exported to: ${filePath}`);
    },
);



