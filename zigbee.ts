import { MqttClient } from "mqtt";

export function publish_message(
    client: MqttClient,
    topic: string,
    message: string,
) {
    client.publish(
        `zigbee2mqtt/${topic}/set`,
        message,
        { qos: 0, retain: false },
        (error) => {
            if (error) {
                console.error("Failed to send message", error);
            }
        },
    );
}
