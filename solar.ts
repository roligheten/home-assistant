// Solar position (elevation angle) using NOAA's simplified solar
// position algorithm. Everything here works in UTC, so unlike sun.js
// there is no local/UTC calendar-day ambiguity near midnight.

const RADIANS_PER_DEGREE = Math.PI / 180;
const DEGREES_PER_RADIAN = 180 / Math.PI;
const MINUTES_PER_DAY = 24 * 60;

function dayOfYearUtc(date: Date): number {
    const startOfYearUtc = Date.UTC(date.getUTCFullYear(), 0, 1);
    const millisPerDay = 24 * 60 * 60 * 1000;
    return Math.floor((date.getTime() - startOfYearUtc) / millisPerDay) + 1;
}

function normalizeMinutesOfDay(minutes: number): number {
    return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

// Fractional year angle (radians), equation of time (minutes) and solar
// declination (radians), per the NOAA General Solar Position Calculations.
function solarTimeComponents(date: Date) {
    const dayOfYear = dayOfYearUtc(date);
    const utcMinutes =
        date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;

    const fractionalYear =
        ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcMinutes / 60 - 12) / 24);

    const equationOfTimeMinutes =
        229.18 *
        (0.000075 +
            0.001868 * Math.cos(fractionalYear) -
            0.032077 * Math.sin(fractionalYear) -
            0.014615 * Math.cos(2 * fractionalYear) -
            0.040849 * Math.sin(2 * fractionalYear));

    const declinationRadians =
        0.006918 -
        0.399912 * Math.cos(fractionalYear) +
        0.070257 * Math.sin(fractionalYear) -
        0.006758 * Math.cos(2 * fractionalYear) +
        0.000907 * Math.sin(2 * fractionalYear) -
        0.002697 * Math.cos(3 * fractionalYear) +
        0.00148 * Math.sin(3 * fractionalYear);

    return { utcMinutes, equationOfTimeMinutes, declinationRadians };
}

export type SolarPosition = {
    elevationDegrees: number;
    // Whether the sun has passed local solar noon (i.e. is descending
    // towards sunset) rather than still rising towards it.
    isDescending: boolean;
};

export function getSolarPosition(
    date: Date,
    latitude: number,
    longitude: number,
): SolarPosition {
    const { utcMinutes, equationOfTimeMinutes, declinationRadians } =
        solarTimeComponents(date);

    const trueSolarTimeMinutes = utcMinutes + equationOfTimeMinutes + 4 * longitude;
    const solarTimeOfDayMinutes = normalizeMinutesOfDay(trueSolarTimeMinutes);

    const hourAngleDegrees = solarTimeOfDayMinutes / 4 - 180;
    const hourAngleRadians = hourAngleDegrees * RADIANS_PER_DEGREE;
    const latitudeRadians = latitude * RADIANS_PER_DEGREE;

    const sinElevation =
        Math.sin(latitudeRadians) * Math.sin(declinationRadians) +
        Math.cos(latitudeRadians) * Math.cos(declinationRadians) * Math.cos(hourAngleRadians);

    return {
        elevationDegrees: Math.asin(sinElevation) * DEGREES_PER_RADIAN,
        isDescending: solarTimeOfDayMinutes > 720,
    };
}
