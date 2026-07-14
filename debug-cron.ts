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

// Parses "DD-MM-YY" or "DD-MM-YYYY" (e.g. "24-01-94" -> 1994-01-24).
// Two-digit years pivot at 69: 00-68 -> 2000-2068, 69-99 -> 1969-1999.
function parseDateArg(arg: string): Date {
    const match = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(arg);
    if (!match) {
        throw new Error(`Invalid date "${arg}", expected DD-MM-YY, e.g. 24-01-94`);
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = Number(match[3]);
    if (match[3].length === 2) {
        year += year <= 68 ? 2000 : 1900;
    }

    const date = new Date(year, month - 1, day);
    const isValid =
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day;
    if (!isValid) {
        throw new Error(`Invalid date "${arg}"`);
    }

    return date;
}

function main() {
    const dateArg = process.argv[2];
    let baseDate: Date;
    try {
        baseDate = dateArg ? parseDateArg(dateArg) : new Date();
    } catch (error) {
        console.error((error as Error).message);
        process.exit(1);
    }

    const scenesByHour: Scene[] = [];
    for (let hour = 0; hour < 24; hour++) {
        const at = new Date(baseDate);
        at.setHours(hour, 0, 0, 0);
        scenesByHour.push(getSceneForCron(at));
    }

    console.log(baseDate.toDateString());
    console.log(hourHeaderLine());
    console.log(colorLine(scenesByHour));
    console.log(brightnessLine(scenesByHour));
}

main();
