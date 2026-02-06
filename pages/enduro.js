import {log} from "@zos/utils";
import hmUI from "@zos/ui";
import {replace} from "@zos/router";
import { getDeviceInfo } from "@zos/device";
import { Time, Vibrator, VIBRATOR_SCENE_TIMER, Buzzer } from "@zos/sensor";
import * as alarmMgr from "@zos/alarm";
import { setWakeUpRelaunch, pauseDropWristScreenOff } from "@zos/display";
import { SCROLL_MODE_FREE, setScrollMode } from "@zos/page";
import {getConfig, setPenaltyMinutes, timeStrToMinutes} from "../config/appConfig";

const {width: DEVICE_WIDTH, height: DEVICE_HEIGHT} = getDeviceInfo();
const timeSensor = new Time();

const globalData = getApp()._options.globalData;

const vibrator = new Vibrator();
let buzzer = null;

// Try to create buzzer, but don't fail if not available (e.g., in simulator)
try {
    buzzer = new Buzzer();
} catch(e) {
    log.log('Buzzer not available: ' + e);
}

setWakeUpRelaunch({ relaunch: true });
pauseDropWristScreenOff({ duration: 0 });

function formatMinutes(totalMinutes) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = Math.floor(totalMinutes % 60);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function normalizeMinutes(totalMinutes) {
    const dayMinutes = 24 * 60;
    return ((totalMinutes % dayMinutes) + dayMinutes) % dayMinutes;
}

function pad2(value) {
    return String(value).padStart(2, '0');
}

function parseHourMinuteToSeconds(timeStr) {
    const parts = String(timeStr || '').split(':');
    if (parts.length < 2) return 0;
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    return h * 3600 + m * 60;
}

function formatDurationMMSS(seconds) {
    const totalSeconds = Math.max(0, Math.ceil(seconds));
    const totalMinutes = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${totalMinutes} min ${pad2(secs)} s`;
}

Page({
    state: {
        tableData: [],
        config: {},
        infoTimer: null,
        alarmTimer: null,
        infoWidgets: {},
        triggeredAlarms: {},
        tableCells: [],
        currentNextTimeStr: null,
        penalty: 0,
        penaltyWidget: null,
        penaltyLabelWidget: null,
        penaltyMinusBtn: null,
        penaltyPlusBtn: null,
        blinkActive: false,
        blinkOn: false,
        blinkTargetSeconds: null,
        blinkEndAt: 0,
        blinkLatchKey: null,
        blinkIsZero: false,
        lastNextTimeSeconds: null,
        suppressNextGreenUntil: 0,
        timeWidget: null,
        lastTimeStr: null,
        blinkInterval: null,
        parcFermeTime: '00:00:00',
        showParcFermeRow: true,
        tableStartY: 105,
        cellHeight: 51,
        metaHeaderWidget: null,
        limitadaHeaderWidget: null,
        configButton: null,
        testAlarmButton: null,
        penaltyUpdateTimer: null,
    },

    onInit() {},

    build() {
        try {
            log.log('Build started');
            setScrollMode({ mode: SCROLL_MODE_FREE });
            log.log('Scroll mode set');

            const config = getConfig(globalData.localStorage);
            log.log('Config loaded: ' + JSON.stringify(config));
            this.state.config = config;
            if (typeof config.penaltyMinutes === 'number') {
                this.state.penalty = config.penaltyMinutes;
            }

            // Generate table data based on config
            this.generateTableData(config);
            log.log('Table data generated');

            // Layout measurements
            const tableStartY = 105;
            const cellHeight = 51;
            
            // Store for later use when redrawing
            this.state.tableStartY = tableStartY;
            this.state.cellHeight = cellHeight;

            // Draw table and controls directly without view container
            this.drawTable({ tableStartY, cellHeight });
            log.log('Table drawn');

        } catch(e) {
            log.log('Build error: ' + e);
            // Show error on screen
            hmUI.createWidget(hmUI.widget.TEXT, {
                x: 0,
                y: 100,
                w: DEVICE_WIDTH,
                h: 200,
                text_size: 20,
                align_h: hmUI.align.CENTER_H,
                color: 0xff0000,
                text: 'Error: ' + e.toString(),
            });
        }
    },

    triggerAlarm(alarmType, targetTime) {
        const alarmKey = `enduro_alarm_${alarmType}_${targetTime}`;

        if (this.state.triggeredAlarms[alarmKey]) {
            return;
        }

        this.state.triggeredAlarms[alarmKey] = true;

        let stopDuration = 0;
        let useBuzzer = false;

        switch(alarmType) {
            case 10:
                stopDuration = 5000; // 5 seconds
                break;
            case 5:
                stopDuration = 10000; // 10 seconds
                break;
            case 1:
                stopDuration = 15000; // 15 seconds
                break;
            case 0:
                stopDuration = 25000; // 25 seconds
                useBuzzer = true;
                break;
        }

        try {
            vibrator.start({ mode: VIBRATOR_SCENE_TIMER });
            setTimeout(() => {
                try {
                    vibrator.stop();
                } catch(e) {
                    log.log('Vibration stop error: ' + e);
                }
            }, stopDuration);
        } catch(e) {
            log.log('Vibration error: ' + e);
        }

        if (useBuzzer && buzzer) {
            try {
                buzzer.start(0);
                setTimeout(() => {
                    try {
                        buzzer.stop();
                    } catch(e) {
                        log.log('Buzzer stop error: ' + e);
                    }
                }, stopDuration);
            } catch(e) {
                log.log('Buzzer error: ' + e);
            }
        }
    },

    generateTableData(config) {
   
        const startingMinutes = timeStrToMinutes(config.startingTime);
        const firstGapMinutes = timeStrToMinutes(config.firstTimeGap);
        const secondGapMinutes = timeStrToMinutes(config.secondTimeGap);
        const parcFermeMinutes = timeStrToMinutes(config.parcFermeTime);

        const penaltyMinutes = Number(this.state.penalty) || 0;
        const formatWithPenalty = (minutes) => formatMinutes(normalizeMinutes(minutes + penaltyMinutes));
        const formatNoPenalty = (minutes) => formatMinutes(normalizeMinutes(minutes));

        const tableData = [];

        // First row: Parc Ferme (no penalty applied)
        tableData.push([formatNoPenalty(parcFermeMinutes)]);

        const laps = (config.lapCount && Number.isInteger(config.lapCount)) ? config.lapCount : 5;
        const rowsCount = laps + 1;

        // Row 0
        let firstCol = startingMinutes;
        let secondCol = firstCol + firstGapMinutes;
        if (config.firstGapEnabled !== false) {
            tableData.push([formatWithPenalty(firstCol), formatWithPenalty(secondCol)]);
        } else {
            tableData.push([formatWithPenalty(firstCol)]);
        }

        // Subsequent rows: col0 = previous row's col1 + secondGap, col1 = col0 + firstGap
        for (let row = 1; row < rowsCount; row++) {
            firstCol = secondCol + secondGapMinutes;
            secondCol = firstCol + firstGapMinutes;
            if (config.firstGapEnabled !== false) {
                tableData.push([formatWithPenalty(firstCol), formatWithPenalty(secondCol)]);
            } else {
                tableData.push([formatWithPenalty(firstCol)]);
            }
        }

        this.state.tableData = tableData;
    },

    drawTable(opts = {}) {
        // Clean up old widgets before redrawing
        if (this.state.timeWidget) hmUI.deleteWidget(this.state.timeWidget);
        for (let i = 0; i < this.state.tableCells.length; i++) {
            const cell = this.state.tableCells[i];
            try {
                hmUI.deleteWidget(cell.bgWidget);
                hmUI.deleteWidget(cell.borderWidget);
                hmUI.deleteWidget(cell.textWidget);
            } catch(e) {
                log.log('Error deleting old cell: ' + e);
            }
        }
        if (this.state.infoWidgets.remainingValue) hmUI.deleteWidget(this.state.infoWidgets.remainingValue);
        if (this.state.penaltyWidget) hmUI.deleteWidget(this.state.penaltyWidget);
        if (this.state.penaltyLabelWidget) hmUI.deleteWidget(this.state.penaltyLabelWidget);
        if (this.state.penaltyMinusBtn) hmUI.deleteWidget(this.state.penaltyMinusBtn);
        if (this.state.penaltyPlusBtn) hmUI.deleteWidget(this.state.penaltyPlusBtn);
        if (this.state.metaHeaderWidget) hmUI.deleteWidget(this.state.metaHeaderWidget);
        if (this.state.limitadaHeaderWidget) hmUI.deleteWidget(this.state.limitadaHeaderWidget);
        if (this.state.configButton) hmUI.deleteWidget(this.state.configButton);
        
        const tableStartY = opts.tableStartY || 120;
        const lapColWidth = 56;
        const metaColWidth = DEVICE_WIDTH * 0.3;
        const innerPadding = 20;
        const showLimitada = this.state.config.firstGapEnabled !== false;
        const remainingWidth = DEVICE_WIDTH - innerPadding - lapColWidth - metaColWidth;
        const limitadaColWidth = showLimitada ? DEVICE_WIDTH * 0.3 : 0;
        const totalTableWidth = lapColWidth + metaColWidth + (showLimitada ? limitadaColWidth : 0);
        const tableStartX = Math.floor((DEVICE_WIDTH - totalTableWidth) / 2);
        const cellHeight = opts.cellHeight || 60;
        const borderColor = 0x666666;
        const textColor = 0xffffff;
        const bgColor = 0x222222;
        const nextBgColor = 0x00FF00;

        const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds();
        const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
        const daySeconds = 24 * 3600;
        const tableTimes = [];
        for (let i = 0; i < this.state.tableData.length; i++) {
            const row = this.state.tableData[i];
            for (let j = 0; j < row.length; j++) {
                if (row[j]) tableTimes.push(parseHourMinuteToSeconds(row[j]));
            }
        }
        tableTimes.sort((a, b) => a - b);
        let nextSeconds = null;
        if (tableTimes.length) {
            const nextCandidate = tableTimes.find((t) => t >= currentSecondsIgnoringSeconds);
            nextSeconds = nextCandidate !== undefined ? nextCandidate : tableTimes[0] + daySeconds;
        }
        const nextTimeStr = nextSeconds !== null ? formatMinutes((nextSeconds % daySeconds) / 60) : null;
        const warningBgColor = 0xFFFF00; // yellow
        const criticalBgColor = 0xFFA500; // orange
        const getTimeLeftSeconds = (cellSeconds) => {
            let t = cellSeconds;
            if (t < currentSeconds - 12 * 3600) {
                t += daySeconds;
            }
            let diff = t - currentSeconds;
            if (diff < 0) diff += daySeconds;
            return diff;
        };

        // Current time display
        this.state.timeWidget = hmUI.createWidget(hmUI.widget.TEXT, {
            x: 0,
            y: 14,
            w: DEVICE_WIDTH,
            h: 60,
            text_size: 72,
            align_h: hmUI.align.CENTER_H,
            align_v: hmUI.align.CENTER_V,
            color: 0xffffff,
            text: `${pad2(timeSensor.getHours())}:${pad2(timeSensor.getMinutes())}`,
        });
        this.state.lastTimeStr = `${pad2(timeSensor.getHours())}:${pad2(timeSensor.getMinutes())}`;

        // Draw column headers (no header text for lap number column)
        this.state.metaHeaderWidget = hmUI.createWidget(hmUI.widget.TEXT, {
            x: tableStartX + lapColWidth,
            y: 65,
            w: metaColWidth,
            h: 50,
            text_size: 24,
            align_h: hmUI.align.CENTER_H,
            align_v: hmUI.align.CENTER_V,
            color: 0xffffff,
            text: 'Meta',
        });
        // Only show Limitada header if enabled
        if (showLimitada) {
            this.state.limitadaHeaderWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                x: tableStartX + lapColWidth + metaColWidth,
                y: 65,
                w: limitadaColWidth,
                h: 50,
                text_size: 24,
                align_h: hmUI.align.CENTER_H,
                align_v: hmUI.align.CENTER_V,
                color: 0xffffff,
                text: 'Time Check',
            });
        }

        // Draw table cells
        const rows = this.state.tableData.length;
        const totalCols = showLimitada ? 3 : 2;
        this.state.tableCells = [];
        this.state.currentNextTimeStr = nextTimeStr;
        
        // Check if we should hide the PF row (when current time > start time)
        const startingTimeSeconds = parseHourMinuteToSeconds(this.state.config.startingTime);
        this.state.showParcFermeRow = currentSecondsIgnoringSeconds <= startingTimeSeconds;
        
        // Adjust table start Y if PF row is hidden
        const adjustedTableStartY = this.state.showParcFermeRow ? tableStartY : (tableStartY - cellHeight);
        
        for (let row = 0; row < rows; row++) {
            const isParcFermeRow = row === 0;
            
            // Skip rendering the Parc Ferme row if current time is past start time
            if (isParcFermeRow && !this.state.showParcFermeRow) {
                continue;
            }
            
            for (let col = 0; col < totalCols; col++) {
                // Skip second data column (Limitada) for the last row when showing 3 columns
                if (showLimitada && row === rows - 1 && col === 2) continue;
                
                let x, w;
                if (col === 0) {
                    x = tableStartX;
                    w = lapColWidth;
                } else if (col === 1) {
                    x = tableStartX + lapColWidth;
                    w = metaColWidth;
                } else {
                    x = tableStartX + lapColWidth + metaColWidth;
                    w = limitadaColWidth;
                }
                
                const y = adjustedTableStartY + row * cellHeight;

                // Handle Parc Ferme row specially
                if (isParcFermeRow) {
                    if (col === 0) {
                        // Lap column shows 'PF'
                        hmUI.createWidget(hmUI.widget.TEXT, {
                            x: x + 2,
                            y: y + 10,
                            w: w - 4,
                            h: cellHeight - 20,
                            text_size: 24,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: textColor,
                            text: 'PF',
                        });
                    } else if (col === 1) {
                        // Span Meta and Time Check columns for Parc Ferme time
                        const parcFermeSpanWidth = metaColWidth + (showLimitada ? limitadaColWidth : 0);
                        const parcFermeSpanX = tableStartX + lapColWidth;
                        
                        const parcFermeText = this.state.tableData[0][0];
                        const parcFermeSeconds = parseHourMinuteToSeconds(parcFermeText);
                        const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
                        const isParcFermeMatch = parcFermeSeconds === currentSecondsIgnoringSeconds;
                        const isParcFermeNext = nextTimeStr && parcFermeText === nextTimeStr;
                        
                        let parcFermeBgColor = bgColor;
                        let parcFermeTextColor = textColor;
                        if (isParcFermeMatch) {
                            parcFermeBgColor = this.state.blinkOn ? 0xFF0000 : 0xFFFF00;
                            parcFermeTextColor = this.state.blinkOn ? 0xffffff : 0x000000;
                        } else if (isParcFermeNext) {
                            const timeLeftSeconds = getTimeLeftSeconds(parcFermeSeconds);
                            if (timeLeftSeconds <= 60 && timeLeftSeconds > 0) {
                                parcFermeBgColor = criticalBgColor;
                            } else if (timeLeftSeconds <= 300 && timeLeftSeconds > 60) {
                                parcFermeBgColor = warningBgColor;
                            } else {
                                parcFermeBgColor = nextBgColor;
                            }
                            parcFermeTextColor = 0x000000;
                        }

                        const parcFermeBg = hmUI.createWidget(hmUI.widget.FILL_RECT, {
                            x: parcFermeSpanX,
                            y: y,
                            w: parcFermeSpanWidth,
                            h: cellHeight,
                            color: parcFermeBgColor,
                            radius: 4,
                        });
                        
                        const parcFermeBorder = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
                            x: parcFermeSpanX,
                            y: y,
                            w: parcFermeSpanWidth,
                            h: cellHeight,
                            line_width: 1,
                            color: borderColor,
                            radius: 4,
                        });
                        
                        const parcFermeTextWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                            x: parcFermeSpanX + 2,
                            y: y + 10,
                            w: parcFermeSpanWidth - 4,
                            h: cellHeight - 20,
                            text_size: 28,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: parcFermeTextColor,
                            text: parcFermeText,
                        });
                        
                        this.state.tableCells.push({
                            bgWidget: parcFermeBg,
                            borderWidget: parcFermeBorder,
                            textWidget: parcFermeTextWidget,
                            cellText: parcFermeText,
                            text: parcFermeText,
                            row,
                            col: 1,
                            x: parcFermeSpanX,
                            y,
                            w: parcFermeSpanWidth,
                            cellHeight,
                            isParcFerme: true,
                        });
                    }
                } else {
                    // Regular rows: draw cell background and border
                    const isLapLastRow = (col === 0 && row === rows - 1);
                    if (!isLapLastRow) {
                        const cellText = (col === 0) ? '' : this.state.tableData[row][col - 1];
                        const isNextTime = col > 0 && nextTimeStr && cellText === nextTimeStr;
                        let cellBgColor = bgColor;
                        let cellTextColor = textColor;
                        if (isNextTime) {
                            const cellSeconds = parseHourMinuteToSeconds(cellText);
                            const timeLeftSeconds = getTimeLeftSeconds(cellSeconds);
                            if (timeLeftSeconds <= 60 && timeLeftSeconds > 0) {
                                cellBgColor = criticalBgColor;
                            } else if (timeLeftSeconds <= 300 && timeLeftSeconds > 60) {
                                cellBgColor = warningBgColor;
                            } else {
                                cellBgColor = nextBgColor;
                            }
                            cellTextColor = 0x000000;
                        }
                        const bgWidget = hmUI.createWidget(hmUI.widget.FILL_RECT, {
                            x,
                            y,
                            w: w,
                            h: cellHeight,
                            color: cellBgColor,
                            radius: 4,
                        });
                        
                        const borderWidget = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
                            x,
                            y,
                            w: w,
                            h: cellHeight,
                            line_width: 1,
                            color: borderColor,
                            radius: 4,
                        });
                        
                        const text = (col === 0) ? (row === 0 ? 'PF' : String(row)) : this.state.tableData[row][col - 1];
                        const textWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                            x: x + 2,
                            y: y + 10,
                            w: w - 4,
                            h: cellHeight - 20,
                            text_size: col > 0 ? 28 : 24,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: cellTextColor,
                            text,
                        });
                        
                        this.state.tableCells.push({
                            bgWidget,
                            borderWidget,
                            textWidget,
                            cellText,
                            text,
                            row,
                            col,
                            x, y, w,
                            cellHeight,
                            isParcFerme: false,
                        });
                    } else {
                        // For lap column last row, just draw text
                        const text = (col === 0) ? ((row === rows - 1) ? '' : String(row)) : this.state.tableData[row][col - 1];
                        if (text) {
                            hmUI.createWidget(hmUI.widget.TEXT, {
                                x: x + 2,
                                y: y + 15,
                                w: w - 4,
                                h: cellHeight - 30,
                                text_size: col > 0 ? 28 : 24,
                                align_h: hmUI.align.CENTER_H,
                                align_v: hmUI.align.CENTER_V,
                                color: textColor,
                                text,
                            });
                        }
                    }
                }
            }
        }

        // Current time and remaining time to next table entry
        const tableEndY = adjustedTableStartY + rows * cellHeight;
        const infoStartY = tableEndY - 3;
        const infoLineH = 45;
        const gap = 12;
        const valueW = Math.floor((DEVICE_WIDTH - gap * 3) / 2);
        const leftX = Math.floor((DEVICE_WIDTH - (valueW * 2 + gap)) / 2);
        const rightX = leftX + valueW + gap;

        const getNextTimeStr = () => {
            const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
            const daySeconds = 24 * 3600;
            const tableTimes = [];
            for (let i = 0; i < this.state.tableData.length; i++) {
                const row = this.state.tableData[i];
                for (let j = 0; j < row.length; j++) {
                    if (row[j]) tableTimes.push(parseHourMinuteToSeconds(row[j]));
                }
            }
            tableTimes.sort((a, b) => a - b);
            if (!tableTimes.length) return null;
            const nextCandidate = tableTimes.find((t) => t >= currentSeconds);
            const nextSeconds = nextCandidate !== undefined ? nextCandidate : tableTimes[0] + daySeconds;
            return formatMinutes((nextSeconds % daySeconds) / 60);
        };

        const updateTableHighlight = (newNextTimeStr, forceRedraw = false) => {
            if (!forceRedraw && this.state.currentNextTimeStr === newNextTimeStr) return;
            this.state.currentNextTimeStr = newNextTimeStr;
            
            const bgColor = 0x222222;
            const nextBgColor = 0x00FF00;
            const warningBgColor = 0xFFFF00; // yellow
            const criticalBgColor = 0xFFA500; // orange
            const matchBgColor = 0xFF0000;  // Red for exact time match
            const borderColor = 0x666666;
            const textColor = 0xffffff;
            const daySeconds = 24 * 3600;
            const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
            const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds();
            
            for (let i = 0; i < this.state.tableCells.length; i++) {
                const cell = this.state.tableCells[i];
                if (cell.col > 0) {
                    const rawCellSeconds = parseHourMinuteToSeconds(cell.cellText);
                    let cellSeconds = rawCellSeconds;
                    if (cellSeconds < currentSeconds - 12 * 3600) {
                        cellSeconds += daySeconds;
                    }
                    const isNextTime = newNextTimeStr && cell.cellText === newNextTimeStr;
                    const isExactTimeMatch = rawCellSeconds === currentSecondsIgnoringSeconds;
                    
                    try {
                        hmUI.deleteWidget(cell.bgWidget);
                        hmUI.deleteWidget(cell.borderWidget);
                        hmUI.deleteWidget(cell.textWidget);
                        
                        let bgColorToUse = bgColor;
                        let textColorToUse = textColor;
                        
                        // Determine the background color
                        if (isExactTimeMatch) {
                            // Blinking state: use red or yellow based on blink state
                            bgColorToUse = this.state.blinkOn ? matchBgColor : 0xFFFF00;
                            textColorToUse = this.state.blinkOn ? 0xffffff : 0x000000;  // White on red, black on yellow
                        } else if (isNextTime) {
                            let timeLeftSeconds = cellSeconds - currentSeconds;
                            if (timeLeftSeconds < 0) timeLeftSeconds += daySeconds;
                            if (timeLeftSeconds <= 60 && timeLeftSeconds > 0) {
                                bgColorToUse = criticalBgColor;
                            } else if (timeLeftSeconds <= 300 && timeLeftSeconds > 60) {
                                bgColorToUse = warningBgColor;
                            } else {
                                bgColorToUse = nextBgColor;
                            }
                            textColorToUse = 0x000000;  // Dark text on colored background
                        }
                        
                        cell.bgWidget = hmUI.createWidget(hmUI.widget.FILL_RECT, {
                            x: cell.x,
                            y: cell.y,
                            w: cell.w,
                            h: cell.cellHeight,
                            color: bgColorToUse,
                            radius: 4,
                        });
                        
                        cell.borderWidget = hmUI.createWidget(hmUI.widget.STROKE_RECT, {
                            x: cell.x,
                            y: cell.y,
                            w: cell.w,
                            h: cell.cellHeight,
                            line_width: 1,
                            color: borderColor,
                            radius: 4,
                        });
                        
                        cell.textWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                            x: cell.x + 2,
                            y: cell.y + 10,
                            w: cell.w - 4,
                            h: cell.cellHeight - 20,
                            text_size: 28,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: textColorToUse,
                            text: cell.text,
                        });
                    } catch(e) {
                        log.log('Error updating cell background: ' + e);
                    }
                }
            }
        };

        // Update blinking interval to handle Parc Ferme row
        if (this.state.blinkInterval) clearInterval(this.state.blinkInterval);
        this.state.blinkInterval = setInterval(() => {
            this.state.blinkOn = !this.state.blinkOn;
            const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
            
            // Check if any cell matches current time exactly
            let hasExactMatch = false;
            for (let i = 0; i < this.state.tableCells.length; i++) {
                const cell = this.state.tableCells[i];
                if (cell.col > 0) {
                    const cellSeconds = parseHourMinuteToSeconds(cell.cellText);
                    if (cellSeconds === currentSecondsIgnoringSeconds) {
                        hasExactMatch = true;
                        break;
                    }
                }
            }
            
            // Only update if there's an exact time match
            if (hasExactMatch) {
                const newNextTimeStr = this.state.currentNextTimeStr;
                updateTableHighlight(newNextTimeStr, true);
            }
        }, 500);

        const refreshTableCells = () => {
            this.generateTableData(this.state.config);
            const rows = this.state.tableData.length;
            for (let i = 0; i < this.state.tableCells.length; i++) {
                const cell = this.state.tableCells[i];
                if (cell.col > 0) {
                    const newText = this.state.tableData[cell.row][cell.col - 1] || '';
                    cell.cellText = newText;
                    cell.text = newText;
                    try {
                        hmUI.deleteWidget(cell.textWidget);
                        cell.textWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                            x: cell.x + 2,
                            y: cell.y + 10,
                            w: cell.w - 4,
                            h: cell.cellHeight - 20,
                            text_size: 28,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: 0xffffff,
                            text: newText,
                        });
                    } catch (e) {
                        log.log('Error updating cell text: ' + e);
                    }
                }
            }
            const newNextTimeStr = getNextTimeStr();
            updateTableHighlight(newNextTimeStr);
        };

        const scheduleTableRefresh = () => {
            if (this.state.penaltyUpdateTimer) {
                clearTimeout(this.state.penaltyUpdateTimer);
            }
            this.state.penaltyUpdateTimer = setTimeout(() => {
                refreshTableCells();
                this.startAlarmService();
                this.state.penaltyUpdateTimer = null;
            }, 1000);
        };
        
        const renderInfoValues = () => {
            if (this.state.infoWidgets.currentValue) hmUI.deleteWidget(this.state.infoWidgets.currentValue);
            if (this.state.infoWidgets.remainingValue) hmUI.deleteWidget(this.state.infoWidgets.remainingValue);

            const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds();
            const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
            const daySeconds = 24 * 3600;

            const tableTimesWithInfo = [];
            for (let i = 0; i < this.state.tableData.length; i++) {
                const row = this.state.tableData[i];
                for (let j = 0; j < row.length; j++) {
                    if (row[j]) {
                        const timeSeconds = parseHourMinuteToSeconds(row[j]);
                        const columnLabel = j === 0 ? 'Meta' : 'Time Check';
                        tableTimesWithInfo.push({ timeSeconds, columnLabel, timeStr: row[j] });
                    }
                }
            }
            tableTimesWithInfo.sort((a, b) => a.timeSeconds - b.timeSeconds);

            let remainingStr = '--:--';
            let timeLeftSeconds = 0;
            let nextColumnLabel = 'Meta';
            if (tableTimesWithInfo.length) {
                let nextTimeInfo = tableTimesWithInfo.find((t) => t.timeSeconds >= currentSecondsIgnoringSeconds);
                if (nextTimeInfo === undefined) {
                    nextTimeInfo = tableTimesWithInfo[0];
                    nextTimeInfo.timeSeconds = nextTimeInfo.timeSeconds + daySeconds;
                }
                nextColumnLabel = nextTimeInfo.columnLabel;
                timeLeftSeconds = nextTimeInfo.timeSeconds - currentSeconds;
                remainingStr = formatDurationMMSS(timeLeftSeconds);
                
                const newNextTimeStr = formatMinutes((nextTimeInfo.timeSeconds % daySeconds) / 60);
                updateTableHighlight(newNextTimeStr);
            }

            this.state.infoWidgets.remainingValue = hmUI.createWidget(hmUI.widget.TEXT, {
                x: 0,
                y: infoStartY,
                w: DEVICE_WIDTH,
                h: infoLineH,
                text_size: 32,
                align_h: hmUI.align.CENTER_H,
                color: 0xffffff,
                text: remainingStr,
            });
        };

        renderInfoValues();
        if (this.state.infoTimer) clearInterval(this.state.infoTimer);
        this.state.infoTimer = setInterval(renderInfoValues, 1000);

        // Start blinking interval for exact time matches
        if (this.state.blinkInterval) clearInterval(this.state.blinkInterval);
        this.state.blinkInterval = setInterval(() => {
            this.state.blinkOn = !this.state.blinkOn;
            const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
            
            // Check if any cell matches current time exactly
            let hasExactMatch = false;
            for (let i = 0; i < this.state.tableCells.length; i++) {
                const cell = this.state.tableCells[i];
                if (cell.col > 0) {
                    const cellSeconds = parseHourMinuteToSeconds(cell.cellText);
                    if (cellSeconds === currentSecondsIgnoringSeconds) {
                        hasExactMatch = true;
                        break;
                    }
                }
            }
            
            // Only update if there's an exact time match
            if (hasExactMatch) {
                const newNextTimeStr = this.state.currentNextTimeStr;
                updateTableHighlight(newNextTimeStr, true);
            }
        }, 500);

        // Start alarm checking timer
        const checkAlarms = () => {
            try {
                // Check if PF row visibility has changed
                const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60;
                const startingTimeSeconds = parseHourMinuteToSeconds(this.state.config.startingTime);
                const newShowParcFermeRow = currentSecondsIgnoringSeconds <= startingTimeSeconds;
                
                if (newShowParcFermeRow !== this.state.showParcFermeRow) {
                    this.state.showParcFermeRow = newShowParcFermeRow;
                    // Redraw the entire table and controls
                    this.drawTable({ tableStartY: this.state.tableStartY, cellHeight: this.state.cellHeight });
                    return;
                }
                
                // Update time display only when minutes change
                const currentTimeStr = `${pad2(timeSensor.getHours())}:${pad2(timeSensor.getMinutes())}`;
                if (currentTimeStr !== this.state.lastTimeStr) {
                    try {
                        if (this.state.timeWidget) {
                            hmUI.deleteWidget(this.state.timeWidget);
                        }
                        this.state.timeWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                            x: 0,
                            y: 14,
                            w: DEVICE_WIDTH,
                            h: 60,
                            text_size: 72,
                            align_h: hmUI.align.CENTER_H,
                            align_v: hmUI.align.CENTER_V,
                            color: 0xffffff,
                            text: currentTimeStr,
                        });
                        this.state.lastTimeStr = currentTimeStr;
                    } catch (e) {
                        log.log('Time widget refresh error: ' + e);
                    }
                }

                const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds();
                const daySeconds = 24 * 3600;

                const tableTimesWithInfo = [];
                for (let i = 0; i < this.state.tableData.length; i++) {
                    const row = this.state.tableData[i];
                    for (let j = 0; j < row.length; j++) {
                        if (row[j]) {
                            const timeSeconds = parseHourMinuteToSeconds(row[j]);
                            const columnLabel = j === 0 ? 'Meta' : 'Time Check';
                            tableTimesWithInfo.push({ timeSeconds, columnLabel, timeStr: row[j] });
                        }
                    }
                }
                tableTimesWithInfo.sort((a, b) => a.timeSeconds - b.timeSeconds);

                if (tableTimesWithInfo.length) {
                    let nextTimeInfo = tableTimesWithInfo.find((t) => t.timeSeconds >= currentSecondsIgnoringSeconds);
                    if (nextTimeInfo === undefined) {
                        nextTimeInfo = tableTimesWithInfo[0];
                        nextTimeInfo.timeSeconds = nextTimeInfo.timeSeconds + daySeconds;
                    }

                    const timeLeftSeconds = nextTimeInfo.timeSeconds - currentSeconds;
                    const minutesRemaining = Math.ceil(timeLeftSeconds / 60);

                    // Check if alarms are enabled (secondTimeGap > 0)
                    const secondGapMinutes = timeStrToMinutes(this.state.config.secondTimeGap);
                    const alarmsEnabled = secondGapMinutes > 0;

                    if (alarmsEnabled) {
                        if (minutesRemaining === 10) {
                            this.triggerAlarm(10, nextTimeInfo.timeStr);
                        } else if (minutesRemaining === 5) {
                            this.triggerAlarm(5, nextTimeInfo.timeStr);
                        } else if (minutesRemaining === 1) {
                            this.triggerAlarm(1, nextTimeInfo.timeStr);
                        } else if (minutesRemaining <= 0) {
                            this.triggerAlarm(0, nextTimeInfo.timeStr);
                        }
                    }

                    // Trigger highlight update to redraw with blink state
                    const newNextTimeStr = formatMinutes((nextTimeInfo.timeSeconds % daySeconds) / 60);
                    updateTableHighlight(newNextTimeStr, true);
                }
            } catch (e) {
                log.log('Alarm check error: ' + e);
            }
        };

        if (this.state.alarmTimer) clearInterval(this.state.alarmTimer);
        this.state.alarmTimer = setInterval(checkAlarms, 1000);

        // Penalty controls
        const penaltyY = infoStartY + infoLineH + 16;
        const penaltyLabelY = penaltyY - 20;
        
        const renderPenaltyControls = () => {
            if (this.state.penaltyWidget) hmUI.deleteWidget(this.state.penaltyWidget);
            if (this.state.penaltyLabelWidget) hmUI.deleteWidget(this.state.penaltyLabelWidget);
            if (this.state.penaltyMinusBtn) hmUI.deleteWidget(this.state.penaltyMinusBtn);
            if (this.state.penaltyPlusBtn) hmUI.deleteWidget(this.state.penaltyPlusBtn);

            const penaltyMinutes = this.state.penalty || 0;

            // Penalty Label
            this.state.penaltyLabelWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                x: 0,
                y: penaltyLabelY,
                w: DEVICE_WIDTH,
                h: 25,
                text_size: 18,
                align_h: hmUI.align.CENTER_H,
                align_v: hmUI.align.CENTER_V,
                color: 0x999999,
                text: 'Penalty',
            });

            // Penalty Value
            this.state.penaltyWidget = hmUI.createWidget(hmUI.widget.TEXT, {
                x: 0,
                y: penaltyY,
                w: DEVICE_WIDTH,
                h: 50,
                text_size: 32,
                align_h: hmUI.align.CENTER_H,
                align_v: hmUI.align.CENTER_V,
                color: 0xffffff,
                text: `${penaltyMinutes >= 0 ? '+' : ''}${penaltyMinutes} min`,
            });

            // Minus Button
            this.state.penaltyMinusBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: 80,
                y: penaltyY - 20,
                w: 100,
                h: 70,
                text: '-',
                text_size: 32,
                normal_color: 0x1E1E1E,
                press_color: 0x555555,
                color: 0xFFFFFF,
                radius: 8,
                click_func: () => {
                    if (this.state.penalty > -30) {
                        this.state.penalty--;
                        setPenaltyMinutes(globalData.localStorage, this.state.penalty);
                        scheduleTableRefresh();
                        renderPenaltyControls();
                    }
                }
            });

            // Plus Button
            this.state.penaltyPlusBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: 300,
                y: penaltyY - 20,
                w: 100,
                h: 70,
                text: '+',
                text_size: 32,
                normal_color: 0x1E1E1E,
                press_color: 0x555555,
                color: 0xFFFFFF,
                radius: 8,
                click_func: () => {
                    if (this.state.penalty < 30) {
                        this.state.penalty++;
                        setPenaltyMinutes(globalData.localStorage, this.state.penalty);
                        scheduleTableRefresh();
                        renderPenaltyControls();
                    }
                }
            });
        };

        renderPenaltyControls();

        // Configuration Button
        const btnW = 150;
        const btnH = 80;
        const penaltyEndY = penaltyY + 50;
        const configY = penaltyEndY + 16;
        this.state.configButton = hmUI.createWidget(hmUI.widget.BUTTON, {
            x: (DEVICE_WIDTH - btnW) / 2,
            y: configY,
            w: btnW,
            h: btnH,
            text: 'CONFIG',
            text_size: 32,
            press_color: 0x1976d2,
            normal_color: 0x333333,
            radius: 8,
            click_func: () => {
                replace({
                    url: 'pages/config',
                    params: 'skip',
                });
            },
        });
    },

    onDestroy() {
        if (this.state.infoTimer) {
            clearInterval(this.state.infoTimer);
            this.state.infoTimer = null;
        }
        if (this.state.alarmTimer) {
            clearInterval(this.state.alarmTimer);
            this.state.alarmTimer = null;
        }
        if (this.state.blinkInterval) {
            clearInterval(this.state.blinkInterval);
            this.state.blinkInterval = null;
        }
        if (this.state.penaltyUpdateTimer) {
            clearTimeout(this.state.penaltyUpdateTimer);
            this.state.penaltyUpdateTimer = null;
        }
        log.log("enduro display page on destroy invoke");
    },
});

