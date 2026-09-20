import { MqttClient } from "mqtt";

export function log(message: string) {
    if (true) {
        console.log(message);
    }
}

export const mockMqttClient = {
    publish: () => {},
} as unknown as MqttClient;
