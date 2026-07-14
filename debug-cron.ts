import "./sun";
import { getSceneForCron, Scene } from "./light-manager";

// Approximate color_temp (mireds) -> terminal RGB using the standard
// blackbody-radiation approximation (Tanner Helland's algorithm).
function miredsToRgb(mireds: number): [number, number, number] {
    const kelvin = 1000000 / mireds;
    const temp = kelvin / 100;

    let r: number, g: number, b: number;

    if (temp <= 66) {
        r = 255;
    } else {
        r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    }

    if (temp <= 66) {
        g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    } else {
        g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    }

    if (temp >= 66) {
        b = 255;
    } else if (temp <= 19) {
        b = 0;
    } else {
        b = 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
    }

    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    return [clamp(r), clamp(g), clamp(b)];
}

function ansiBg(r: number, g: number, b: number): string {
    return `\x1b[48;2;${r};${g};${b}m`;
}

const RESET = "\x1b[0m";
const OFF_RGB: [number, number, number] = [20, 20, 20];

function hourHeaderLine(): string {
    return Array.from({ length: 24 }, (_, hour) => hour.toString().padStart(2, "0")).join("");
}

function colorLine(scenesByHour: Scene[]): string {
    return scenesByHour
        .map((scene) => {
            const [r, g, b] = scene.on ? miredsToRgb(scene.color) : OFF_RGB;
            return `${ansiBg(r, g, b)}  ${RESET}`;
        })
        .join("");
}

function brightnessLine(scenesByHour: Scene[]): string {
    return scenesByHour
        .map((scene) => {
            const level = scene.on ? Math.round((scene.brightness / 254) * 255) : 0;
            return `${ansiBg(level, level, level)}  ${RESET}`;
        })
        .join("");
}

function main() {
    const now = new Date();
    const scenesByHour: Scene[] = [];
    for (let hour = 0; hour < 24; hour++) {
        const at = new Date(now);
        at.setHours(hour, 0, 0, 0);
        scenesByHour.push(getSceneForCron(at));
    }

    console.log(hourHeaderLine());
    console.log(colorLine(scenesByHour));
    console.log(brightnessLine(scenesByHour));
}

main();
