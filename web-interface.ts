import { LightManager, SceneId, sceneIds } from "./light-manager";
import { RadiatorManager } from "./radiator-manager";
import { createServer } from "http";
import { log } from "./utils";

const SERVER_PORT = 8086;
const CUSTOM_ROOT = "/assistant"

export class WebInterface {
    lightManager: LightManager;
    radiatorManager: RadiatorManager;
    constructor(lightManager: LightManager, radiatorManager: RadiatorManager) {
        this.lightManager = lightManager;
        this.radiatorManager = radiatorManager;

        createServer((req, res) => {
            let body = "";
            req.on("readable", () => {
                const data = req.read();
                if (data) {
                    body += data;
                }
            });
            req.on("end", () => {
                if (req.method === "POST") {
                    const newMode = /mode=(\w+)/.exec(body)?.[1];
                    if (
                        typeof newMode === "string" &&
                        sceneIds.includes(newMode)
                    ) {
                        log("Manual override mode to " + newMode);
                        lightManager.set_mode(newMode as SceneId);
                        res.statusCode = 303;
                        res.setHeader('Location', CUSTOM_ROOT);
                        res.end();
                        return;
                    }

                    const awayValue = /away=(\w+)/.exec(body)?.[1];
                    if (awayValue === "on" || awayValue === "off") {
                        const enabled = awayValue === "on";
                        log("Away mode set to " + (enabled ? "on" : "off"));
                        radiatorManager.set_away_mode(enabled);
                        res.statusCode = 303;
                        res.setHeader('Location', CUSTOM_ROOT);
                        res.end();
                        return;
                    }
                } else {
                    res.writeHead(200, { "Content-Type": "text/html" });
                    res.write(this.getHtml());
                    res.end();
                }
            });
        }).listen(SERVER_PORT, () => {
            console.log(`Server running on port ${SERVER_PORT}`);
        });
    }

    private getSceneBtnStyle(sceneId: SceneId) {
        return this.lightManager.get_mode() === sceneId
            ? "background-color: #B8D576;"
            : "background-color: #FFD95F;";
    }

    private getAwayBtn() {
        const away = this.radiatorManager.is_away_mode();
        // The button flips the current state: when off it turns on, and vice
        // versa, so a single button acts as a toggle.
        const value = away ? "off" : "on";
        const label = away ? "Away: On" : "Away: Off";
        const style = away
            ? "background-color: #B8D576;"
            : "background-color: #FFD95F;";
        return `<form method="post" style="display: flex; flex-direction: column; flex: 1; max-width: 200px; gap: 12px">
            <button name="away" type="submit" value="${value}" style="height: 40px; ${style}">${label}</button>
        </form>`;
    }

    private getHtml() {
        return `
            <html style="background-color: #FFEFC8">
                <head>
                    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                </head>
                <body>
                    <div style="display: flex; justify-content: center">
                            <form method="post" style="display: flex; flex-direction: column; flex: 1; max-width: 200px; gap: 12px">

                                <button name="mode" type="submit" value="CRON" style="height: 40px; ${this.getSceneBtnStyle("CRON")}">Automatic</button>
                                <button name="mode" type="submit" value="DAY" style="height: 40px; ${this.getSceneBtnStyle("DAY")}">Day</button>
                                <button name="mode" type="submit" value="DUSK" style="height: 40px; ${this.getSceneBtnStyle("DUSK")}">Dusk</button>
                                <button name="mode" type="submit" value="DUSK_DIMMED" style="height: 40px; ${this.getSceneBtnStyle("DUSK_DIMMED")}">Dusk (Dimmed)</button>
                                <button name="mode" type="submit" value="OFF" style="height: 40px; ${this.getSceneBtnStyle("OFF")}">Off</button>
                            </form>
                    </div>
                    <div style="display: flex; justify-content: center; margin-top: 24px">
                        ${this.getAwayBtn()}
                    </div>
                </body>
            </html>
        `;
    }
}
