import { MqttClient } from "mqtt";
import { exec } from "child_process";
import { log } from "./utils";
import "./sun"

const lights = ["standing_lamp", "shelf_lamp", "window_lamp"];

export const OFF_END_HOUR = 7;
export const OFF_START_HOUR = 1;

export const SUNSET_LATITUDE = 59.9122;
export const SUNSET_LONGITUDE = 10.7313;


const ONE_SEC_MS = 1000;
const ONE_MIN_MS = ONE_SEC_MS * 60;

const NOT_HOME_WAIT_MILLIS = ONE_MIN_MS * 2;

const HOME_CHECK_HOSTNAME = "Roligheten-s-S24.lan";

export type Scene = {
    color: number;
    brightness: number;
    on: boolean;
}

declare global {
    interface Date {
        sunrise(latitude: number, longitude: number, zenith?: number): Date;
        sunset(latitude: number, longitude: number, zenith?: number): Date;
  
      /**
       * Internal helper used by sunrise/sunset.
       */
      sunriseSet(latitude: number, longitude: number, isSunrise: boolean, zenith?: number): Date | number | boolean;
    }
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

// Robert Penner's easeInExpo: barely moves for the first half of the
// transition, then accelerates sharply towards the end.
function easeInExpo(t: number): number {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(2, 10 * (t - 1));
}

export function getSceneForCron(now: Date): Scene {
    const hour = now.getHours();

    const isOffPeriod = hour >= OFF_START_HOUR && hour < OFF_END_HOUR;
    if (isOffPeriod) {
        return Scenes["OFF"];
    }

    // Just after midnight, "today's" sunset is still hours away, so the
    // relevant sunset to compare against is yesterday's.
    const sunsetReferenceDay = new Date(now);
    if (hour < OFF_START_HOUR) {
        sunsetReferenceDay.setDate(sunsetReferenceDay.getDate() - 1);
    }

    const dayAnchorTime = new Date(sunsetReferenceDay);
    dayAnchorTime.setHours(OFF_END_HOUR, 0, 0, 0);

    // sun.js derives its internal "midnight" reference from UTC date fields,
    // so a Date sitting at local midnight (which is still the previous day
    // in UTC for our timezone) makes it return the wrong day's sunset. Move
    // the reference to local noon, safely clear of that UTC day boundary,
    // before handing it to sun.js.
    sunsetReferenceDay.setHours(12, 0, 0, 0);
    const sunsetTime = sunsetReferenceDay.sunset(SUNSET_LATITUDE, SUNSET_LONGITUDE)
    const duskAnchorTime = new Date(sunsetTime.getTime() + 30 * 60 * 1000);

    const t = (now.getTime() - dayAnchorTime.getTime()) /
        (duskAnchorTime.getTime() - dayAnchorTime.getTime());
    const eased = easeInExpo(Math.max(0, Math.min(1, t)));

    return {
        brightness: Math.round(lerp(CRON_DAY_SCENE.brightness, CRON_DUSK_SCENE.brightness, eased)),
        color: Math.round(lerp(CRON_DAY_SCENE.color, CRON_DUSK_SCENE.color, eased)),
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
