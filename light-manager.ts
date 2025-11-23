import { MqttClient } from "mqtt";
import { exec } from "child_process";
import { log } from "./utils";

const lights = ["standing_lamp", "shelf_lamp", "window_lamp"];

const DAY_HOUR = 6;
const DUSK_HOUR = 18;
const NIGHT_HOUR = 22;
const OFF_HOUR = 1;


const ONE_SEC_MS = 1000;
const ONE_MIN_MS = ONE_SEC_MS * 60;

const NOT_HOME_WAIT_MILLIS = ONE_MIN_MS * 2;

const HOME_CHECK_HOSTNAME = "Roligheten-s-S24.lan";

const Scenes = {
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

    private get_scene_by_time() {
        const hour = new Date().getHours();

        let new_active_scene: SceneId = "OFF";
        if (hour >= DAY_HOUR && hour < DUSK_HOUR) {
            new_active_scene = "DAY";
        }
        if (hour >= DUSK_HOUR && hour < NIGHT_HOUR) {
            new_active_scene = "DUSK";
        }
        if (hour >= NIGHT_HOUR || hour < OFF_HOUR) {
            new_active_scene = "NIGHT";
        }

        return new_active_scene;
    }

    private cron_update_scene() {
        let actual_scene_id: SceneId = this.active_scene_id;
        if (this.is_off_because_not_home()) {
            actual_scene_id = "OFF";
        } else if (this.active_scene_id == "CRON") {
            actual_scene_id = this.get_scene_by_time();
        }
        log(
            "CRON result: Set state is " +
                this.active_scene_id +
                " actual state is " +
                actual_scene_id,
        );
        this.update_lights(actual_scene_id);
    }

    private update_lights(new_scene_id: SceneId) {
        const scene = Scenes[new_scene_id];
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
