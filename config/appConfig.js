/**
 * Configuration management for Enduro app
 * Handles storing and retrieving app settings like starting time and time gaps
 */

const CONFIG_KEYS = {
    STARTING_TIME: 'config_starting_time',
    FIRST_TIME_GAP: 'config_first_time_gap',
    SECOND_TIME_GAP: 'config_second_time_gap',
    LAP_COUNT: 'config_lap_count',
    FIRST_GAP_ENABLED: 'config_first_gap_enabled',
    FIRST_GAP_STORED_VALUE: 'config_first_gap_stored_value',
    PENALTY_MINUTES: 'config_penalty_minutes',
    PARC_FERME_TIME: 'config_parc_ferme_time',
};

const DEFAULT_CONFIG = {
    startingTime: '06:00:00',
    firstTimeGap: '00:30:00',
    secondTimeGap: '00:45:00',
    lapCount: 5,
    firstGapEnabled: true,
    firstGapStoredValue: '00:30:00',
    penaltyMinutes: 0,
    parcFermeTime: '00:00:00',
};

export function getConfig(localStorage) {
    return {
        startingTime: localStorage.getItem(CONFIG_KEYS.STARTING_TIME) || DEFAULT_CONFIG.startingTime,
        firstTimeGap: localStorage.getItem(CONFIG_KEYS.FIRST_TIME_GAP) || DEFAULT_CONFIG.firstTimeGap,
        secondTimeGap: localStorage.getItem(CONFIG_KEYS.SECOND_TIME_GAP) || DEFAULT_CONFIG.secondTimeGap,
        lapCount: parseInt(localStorage.getItem(CONFIG_KEYS.LAP_COUNT), 10) || DEFAULT_CONFIG.lapCount,
        firstGapEnabled: localStorage.getItem(CONFIG_KEYS.FIRST_GAP_ENABLED) === 'true',
        firstGapStoredValue: localStorage.getItem(CONFIG_KEYS.FIRST_GAP_STORED_VALUE) || DEFAULT_CONFIG.firstGapStoredValue,
        penaltyMinutes: parseInt(localStorage.getItem(CONFIG_KEYS.PENALTY_MINUTES), 10) || DEFAULT_CONFIG.penaltyMinutes,
        parcFermeTime: localStorage.getItem(CONFIG_KEYS.PARC_FERME_TIME) || DEFAULT_CONFIG.parcFermeTime,
    };
}

export function setStartingTime(localStorage, timeStr) {
    localStorage.setItem(CONFIG_KEYS.STARTING_TIME, timeStr);
}

export function setFirstTimeGap(localStorage, timeStr) {
    localStorage.setItem(CONFIG_KEYS.FIRST_TIME_GAP, timeStr);
}

export function setSecondTimeGap(localStorage, timeStr) {
    localStorage.setItem(CONFIG_KEYS.SECOND_TIME_GAP, timeStr);
}

export function setLapCount(localStorage, count) {
    localStorage.setItem(CONFIG_KEYS.LAP_COUNT, String(count));
}

export function setFirstGapEnabled(localStorage, enabled) {
    localStorage.setItem(CONFIG_KEYS.FIRST_GAP_ENABLED, String(enabled));
}

export function setFirstGapStoredValue(localStorage, timeStr) {
    localStorage.setItem(CONFIG_KEYS.FIRST_GAP_STORED_VALUE, timeStr);
}

export function setPenaltyMinutes(localStorage, minutes) {
    localStorage.setItem(CONFIG_KEYS.PENALTY_MINUTES, String(minutes));
}

export function getPenaltyMinutes(localStorage) {
    return parseInt(localStorage.getItem(CONFIG_KEYS.PENALTY_MINUTES), 10) || DEFAULT_CONFIG.penaltyMinutes;
}

export function setParcFermeTime(localStorage, timeStr) {
    localStorage.setItem(CONFIG_KEYS.PARC_FERME_TIME, timeStr);
}

// Parse time string "HH:MM:SS" to minutes
export function timeStrToMinutes(timeStr) {
    const parts = timeStr.split(':');
    if (parts.length !== 3) return 0;
    const hours = parseInt(parts[0]) || 0;
    const minutes = parseInt(parts[1]) || 0;
    const seconds = parseInt(parts[2]) || 0;
    return hours * 60 + minutes + seconds / 60;
}
