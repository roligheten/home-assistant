import { MqttClient } from "mqtt";
import { exec } from "child_process";
import { log } from "./utils";
import { getSolarPosition } from "./solar";

const lights = ["standing_lamp", "shelf_lamp", "window_lamp"];

export const OFF_END_HOUR = 7;
export const OFF_START_HOUR = 1;

export const SUNSET_LATITUDE = 59.9122;
export const SUNSET_LONGITUDE = 10.7313;

// Bounds of the solar elevation angle (degrees) across which the DAY->DUSK
// scene transition runs: roughly golden-hour start down to civil twilight
// end. Only consulted once the sun has passed solar noon and is descending,
// so darkness before sunrise (e.g. winter mornings) never triggers it.
export const DUSK_TRANSITION_START_ELEVATION_DEG = 12;
export const DUSK_TRANSITION_END_ELEVATION_DEG = -12;

const ONE_SEC_MS = 1000;
const ONE_MIN_MS = ONE_SEC_MS * 60;

const NOT_HOME_WAIT_MILLIS = ONE_MIN_MS * 2;

const HOME_CHECK_HOSTNAME = "Roligheten-s-S24.lan";

export type Scene = {
    color: number;
    brightness: number;
    on: boolean;
}

const Scenes: Record<string, Scene> = {
    DAY: {
        color: 360,
        brightness: 240,
        on: true,
    },
    DUSK: {
        color: 380,
        brightness: 200,
        on: true,
    },
    NIGHT: {
        color: 454,
        brightness: 120,
        on: true,
    },
    OFF: {
        color: 0,
        brightness: 0,
        on: false,
    },
} as const;

export type SceneId = keyof typeof Scenes | "CRON";

export const sceneIds: string[] = ["DAY", "DUSK", "NIGHT", "CRON", "OFF"];

function get_light_update_message(
    on: boolean,
    brightness: number,
    color: number,
) {
    // Do not set lighting settings if turning off to avoid color change before light fade
    if (!on) {
        return JSON.stringify({
            state: "OFF",
        });
    }

    return JSON.stringify({
        brightness: brightness,
        color_temp: color,
        state: "ON",
    });
}

function publish_message(client: MqttClient, topic: string, message: string) {
    client.publish(
        `zigbee2mqtt/${topic}/set`,
        message,
        { qos: 0, retain: false },
        (error) => {
            if (error) {
                console.error("Failed to send message", error);
            }340
        },
    );
}

function hash_light_state(on: boolean, brightness: number, color: number) {
    return `${on}/${brightness}/${color}`;
}

// The DAY/DUSK scene anchors used by the cron transition. Deliberately
// distinct from `Scenes.DAY`/`Scenes.DUSK` (the manual-override values).
const CRON_DAY_SCENE: Scene = { brightness: 240, color: 240, on: true };
const CRON_DUSK_SCENE: Scene = { brightness: 140, color: 454, on: true };

function lerp(from: number, to: number, t: number): number {
    return from + (to - from) * t;
}

export function getSceneForCron(now: Date): Scene {
    const hour = now.getHours();

    const isOffPeriod = hour >= OFF_START_HOUR && hour < OFF_END_HOUR;
    if (isOffPeriod) {
        return Scenes["OFF"];
    }

    const { elevationDegrees, isDescending } = getSolarPosition(now, SUNSET_LATITUDE, SUNSET_LONGITUDE);

    // Only the sun's descent towards sunset drives the DAY->DUSK transition.
    // Ignoring elevation while the sun is still rising means a dark winter
    // morning (before sunrise) still gets full DAY brightness at OFF_END_HOUR.
    let t = 0;
    if (isDescending) {
        t = (DUSK_TRANSITION_START_ELEVATION_DEG - elevationDegrees) /
            (DUSK_TRANSITION_START_ELEVATION_DEG - DUSK_TRANSITION_END_ELEVATION_DEG);
        t = Math.max(0, Math.min(1, t));
    }

    return {
        brightness: Math.round(lerp(CRON_DAY_SCENE.brightness, CRON_DUSK_SCENE.brightness, t)),
        color: Math.round(lerp(CRON_DAY_SCENE.color, CRON_DUSK_SCENE.color, t)),
        on: true,
    };
}

export class LightManager {
    private client: MqttClient;
    private last_home_timestamp: number = Date.now();
    private active_scene_id: SceneId = "CRON";
    private last_state: string = "";

    set_mode(mode: SceneId) {
        this.active_scene_id = mode;
        this.cron_update_scene()
    }

    get_mode() {
        return this.active_scene_id
    }

    private cron_home_check() {
        exec(`ping -c 3 -W 1 ${HOME_CHECK_HOSTNAME}`, (error) => {
            if (!error) {
                this.last_home_timestamp = Date.now();
                log("Home check result: IS home");
            } else {
                log("Home check result: NOT home");
            }
        });
    }

    private is_off_because_not_home() {
        return Date.now() > this.last_home_timestamp + NOT_HOME_WAIT_MILLIS;
    }

    private get_scene_for_cron() {
        return getSceneForCron(new Date());
    }

    private cron_update_scene() {
        let actual_scene_id: SceneId = this.active_scene_id;

        let scene: Scene
        if (this.is_off_because_not_home()) {
            actual_scene_id = "OFF";
            scene = Scenes["OFF"];
        } else if (this.active_scene_id == "CRON") {
            scene = this.get_scene_for_cron();
        } else {
            scene = Scenes[actual_scene_id];
        }

        log(
            "CRON result: Set state is " +
                this.active_scene_id +
                " actual state is " +
                actual_scene_id,
        );
        this.update_lights(scene);
    }

    private update_lights(scene: Scene) {
        const new_light_state_hash = hash_light_state(
            scene.on,
            scene.brightness,
            scene.color,
        );
        if (this.last_state === new_light_state_hash) {
            log("Skipping light update: No state change");
            return;
        }

        lights.forEach((id) => {
            const message = get_light_update_message(
                scene.on,
                scene.brightness,
                scene.color,
            );
            publish_message(this.client, id, message);
        });

        this.last_state = new_light_state_hash;
        log("Light update sent");
    }

    constructor(client: MqttClient) {
        this.client = client;
        this.cron_update_scene();
        setInterval(() => this.cron_home_check(), ONE_SEC_MS*30);
        setTimeout(() => {
            setInterval(() => this.cron_update_scene(), ONE_SEC_MS*30);
        }, ONE_SEC_MS*5)
    }
}
