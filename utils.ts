import { MqttClient } from "mqtt";

export function log(message: string) {
    if (false) {
        console.log(message);
    }
}

export const mockMqttClient = {
    publish: () => {},
} as unknown as MqttClient;
