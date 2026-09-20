import mqtt, { MqttClient } from "mqtt";
import { exit } from 'process'
import { LightManager } from "./light-manager";
import { RadiatorManager } from "./radiator-manager";
import { WebInterface } from "./web-interface";
import { log } from "./utils";

const MQTT_HOST = "localhost"
const MQTT_PORT = "1883"

function connect_to_mqtt(): Promise<MqttClient> {
    const protocol = "mqtt";
    const clientId = `mqtt_${Math.random().toString(16).slice(3)}`;

    const connectUrl = `${protocol}://${MQTT_HOST}:${MQTT_PORT}`;

    const client = mqtt.connect(connectUrl, {
        clientId,
        clean: true,
        connectTimeout: 4000,
        reconnectPeriod: 1000,
    });

    client.on("error", (error) => {
        console.error("MQTT error: ", error);
        exit(-1)
    });

    return new Promise((resolve, error) => {
        client.on("connect", () => {
            resolve(client);
        });
    });
}

async function init() {
    const client = await connect_to_mqtt();
    log("Connected to topic");

    const lightManager = new LightManager(client);
    const radiatorManager = new RadiatorManager(client);
    new WebInterface(lightManager, radiatorManager);
}

init();
