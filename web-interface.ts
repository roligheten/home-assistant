import { LightManager, SceneId, sceneIds } from "./light-manager";
import { createServer } from "http";
import { log } from "./utils";

const SERVER_PORT = 8086;
const CUSTOM_ROOT = "/assistant"

export class WebInterface {
    lightManager: LightManager;
    constructor(lightManager: LightManager) {
        this.lightManager = lightManager;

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
                </body>
            </html>
        `;
    }
}
