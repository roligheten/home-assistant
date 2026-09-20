import { MqttClient } from "mqtt";
import { log } from "./utils";
import { publish_message } from "./zigbee";

const ONE_SEC_MS = 1000;

export type ThermostatSetting = {
    // Hour of the day (0-23) at which this setting becomes active.
    hour: number;
    // Target temperature in degrees Celsius sent as the
    // "occupied_heating_setpoint" of the thermostat.
    temperature: number;
    // Days of the week this setting applies to, where 0 = Sunday,
    // 1 = Monday, ..., 6 = Saturday. A setting is only applied when the
    // current day of week is in this list.
    weekdays: number[];
};

const BEDROOM_SCHEDULE: ThermostatSetting[] = [
    { hour: 22, temperature: 18, weekdays: [0, 1, 2, 3, 4, 5, 6] },
    { hour: 7, temperature: 0, weekdays: [0, 1, 2, 3, 4, 5, 6] },
];

const LIVINGROOM_SCHEDULE: ThermostatSetting[] = [
    { hour: 16, temperature: 19, weekdays: [1, 2, 3, 4, 5] },
    { hour: 22, temperature: 0, weekdays: [1, 2, 3, 4, 5] },
    { hour: 7, temperature: 19, weekdays: [0, 6] },
    { hour: 23, temperature: 0, weekdays: [0, 6] },
];

const DEFAULT_SCHEDULES: Record<string, ThermostatSetting[]> = {
    radiator_livingroom: LIVINGROOM_SCHEDULE,
    radiator_bedroom: BEDROOM_SCHEDULE,
};

// Returns the index into `schedule` of the setting active at the given
// hour and weekday. Only settings whose `weekdays` include `weekday` are
// considered; among those the one with the largest `hour <= hour` wins.
// If no applicable setting has an hour <= the current hour, the latest
// applicable setting of the day is used (daily wrap-around).
// Returns -1 if no setting applies to the given weekday.
function get_active_setting_index(
    schedule: ThermostatSetting[],
    hour: number,
    weekday: number,
): number {
    let latestSoFar = -1; // index with the largest hour <= current
    let latestHour = -1;
    let wrapCandidate = -1; // index with the largest hour overall (for wrap)
    let wrapHour = -1;

    for (let i = 0; i < schedule.length; i++) {
        const setting = schedule[i];
        if (!setting.weekdays.includes(weekday)) {
            continue;
        }
        if (setting.hour > wrapHour) {
            wrapHour = setting.hour;
            wrapCandidate = i;
        }
        if (setting.hour <= hour && setting.hour > latestHour) {
            latestHour = setting.hour;
            latestSoFar = i;
        }
    }

    if (latestSoFar !== -1) {
        return latestSoFar;
    }
    return wrapCandidate; // may be -1 if nothing applies today
}

export class RadiatorManager {
    private client: MqttClient;
    private schedules: Map<string, ThermostatSetting[]>;
    private thermostat_ids: string[];
    // Last applied schedule index per thermostat, so we only publish when
    // the active setting changes (i.e. when the hour crosses the mark).
    // This leaves manual overrides untouched within a setting's range.
    private last_applied_index: Map<string, number>;
    // When away mode is on, the schedule is overridden and all thermostats
    // are forced off (0C / system_mode "off") regardless of the time.
    private away_mode: boolean = false;
    // Whether the away "off" command has already been sent since away mode
    // was last enabled, so we don't keep re-publishing every tick.
    private away_applied: boolean = false;

    constructor(
        client: MqttClient,
        schedules: Record<string, ThermostatSetting[]> = DEFAULT_SCHEDULES,
    ) {
        this.client = client;
        this.thermostat_ids = Object.keys(schedules);
        this.schedules = new Map();
        for (const id of this.thermostat_ids) {
            // Sort a copy so index comparisons stay stable across ticks.
            this.schedules.set(
                id,
                [...schedules[id]].sort((a, b) => a.hour - b.hour),
            );
        }
        this.last_applied_index = new Map();
        for (const id of this.thermostat_ids) {
            this.last_applied_index.set(id, -1);
        }

        this.update();
        setInterval(() => this.update(), ONE_SEC_MS * 30);
    }

    set_away_mode(enabled: boolean) {
        if (this.away_mode === enabled) {
            return;
        }
        this.away_mode = enabled;
        // Reset so the away command is (re)sent on the next tick, and so the
        // normal schedule re-applies immediately once away mode is disabled.
        this.away_applied = false;
        for (const id of this.thermostat_ids) {
            this.last_applied_index.set(id, -1);
        }
        this.update();
    }

    is_away_mode() {
        return this.away_mode;
    }

    private update() {
        const now = new Date();

        if (this.away_mode) {
            if (this.away_applied) {
                return;
            }
            for (const id of this.thermostat_ids) {
                publish_message(
                    this.client,
                    id,
                    JSON.stringify({
                        // The device does not accept 0 as a temperature
                        // value, so use a low accepted placeholder.
                        occupied_heating_setpoint: 10,
                        system_mode: "off",
                    }),
                );
                log(`Thermostat ${id} set to OFF (away mode)`);
            }
            this.away_applied = true;
            return;
        }

        const hour = now.getHours();
        const weekday = now.getDay();

        for (const id of this.thermostat_ids) {
            const schedule = this.schedules.get(id)!;
            const active_index = get_active_setting_index(
                schedule,
                hour,
                weekday,
            );

            // No setting applies to today's weekday: leave this thermostat
            // as-is (preserves manual overrides / previous state).
            if (active_index === -1) {
                continue;
            }
            if (this.last_applied_index.get(id) === active_index) {
                continue;
            }

            const setting = schedule[active_index];
            // The device does not accept 0 as a temperature value, so set it to some low accepted placeholder
            const device_temperature = setting.temperature === 0 ? 10 : setting.temperature
            const message = JSON.stringify({
                occupied_heating_setpoint: device_temperature,
                // 0C means "off": turn the thermostat off rather than
                // targeting a freezing setpoint. Any other target is a real
                // heating setpoint, so force the mode to "heat".
                system_mode: setting.temperature === 0 ? "off" : "heat",
            });
            publish_message(this.client, id, message);
            this.last_applied_index.set(id, active_index);
            log(
                `Thermostat ${id} set to ${setting.temperature}C ` +
                    `(schedule hour ${setting.hour})`,
            );
        }
    }
}
