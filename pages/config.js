import {log} from "@zos/utils";
import hmUI from "@zos/ui";
import {replace} from "@zos/router";
import {setScrollLock} from '@zos/page';
import { getDeviceInfo } from "@zos/device";
import {
    getConfig,
    setStartingTime,
    setFirstTimeGap,
    setSecondTimeGap,
    setLapCount,
    setFirstGapEnabled,
    setFirstGapStoredValue,
    setParcFermeTime,
} from "../config/appConfig";

const {width: DEVICE_WIDTH, height: DEVICE_HEIGHT} = getDeviceInfo();

const globalData = getApp()._options.globalData;

Page({
    state: {
        startingHour: '00',
        startingMinute: '00',
        firstTimeGap: '00:30:00',
        secondTimeGap: '00:45:00',
        lapCount: 5,
        firstGapEnabled: true,
        firstGapStoredValue: '00:30:00',
        parcFermeTime: '00:00:00',
    },

    build() {
        setScrollLock({ lock: false });

        const cfg = getConfig(globalData.localStorage);
        if (cfg) {
            // Parse startingTime "HH:MM:SS" into hour/minute
            if (cfg.startingTime) {
                const parts = String(cfg.startingTime).split(':');
                this.state.startingHour = String(parts[0] || '00').padStart(2, '0');
                this.state.startingMinute = String(parts[1] || '00').padStart(2, '0');
            }
            this.state.firstTimeGap = cfg.firstTimeGap || this.state.firstTimeGap;
            this.state.secondTimeGap = cfg.secondTimeGap || this.state.secondTimeGap;
            this.state.lapCount = cfg.lapCount || this.state.lapCount;
            this.state.firstGapEnabled = cfg.firstGapEnabled !== undefined ? cfg.firstGapEnabled : this.state.firstGapEnabled;
            this.state.firstGapStoredValue = cfg.firstGapStoredValue || this.state.firstGapStoredValue;
            this.state.parcFermeTime = cfg.parcFermeTime || this.state.parcFermeTime;
        }

        // Title
        hmUI.createWidget(hmUI.widget.TEXT, {
            x: 20,
            y: 14,
            w: DEVICE_WIDTH - 40,
            h: 48,
            text_size: 36,
            color: 0xffffff,
            text: 'Configuration',
            align_h: hmUI.align.CENTER_H,
        });

        // Parc Ferme Time button (above Start)
        const btnW = 182;
        const btnH = 56;
        const labelW = 160;
        const labelMargin = 10;
        const totalW = labelW + labelMargin + btnW;
        const startX = Math.max(20, Math.floor((DEVICE_WIDTH - totalW) / 2));
        const labelX = startX;
        const btnX = startX + labelW + labelMargin;

        // Parc Ferme label
        hmUI.createWidget(hmUI.widget.TEXT, {
            x: labelX,
            y: 80,
            w: labelW,
            h: btnH,
            text_size: 28,
            color: 0xcccccc,
            text: 'Parc Ferme',
            align_h: hmUI.align.LEFT,
            align_v: hmUI.align.CENTER_V,
        });

        let parcFermeBtn = null;
        const renderParcFermeBtn = () => {
            if (parcFermeBtn) hmUI.deleteWidget(parcFermeBtn);
            parcFermeBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: btnX,
                y: 80,
                w: btnW,
                h: btnH,
                text: (this.state.parcFermeTime || '00:00:00').slice(0,5),
                text_size: 28,
                press_color: 0x1976d2,
                normal_color: 0x333333,
                radius: 8,
                click_func: () => {
                    const vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, { x: 0, y: 0, w: DEVICE_WIDTH, h: DEVICE_HEIGHT, scroll_enable: 0 });
                    const parts = (this.state.parcFermeTime || '00:00:00').split(':');
                    let sh = parseInt(parts[0], 10);
                    let sm = parseInt(parts[1], 10);
                    if (isNaN(sh)) sh = 0;
                    if (isNaN(sm)) sm = 0;
                    vc.createWidget(hmUI.widget.WIDGET_PICKER, {
                        title: 'Parc Ferme Time',
                        nb_of_columns: 2,
                        data_config: [
                            { data_array: new Array(24).fill(0).map((d, i) => `${i}h`), init_val_index: sh, unit: 'Hour', support_loop: true },
                            { data_array: new Array(60).fill(0).map((d, i) => `${i}m`), init_val_index: sm, unit: 'Min' },
                        ],
                        picker_cb: (picker, event_type, column, value_index) => {
                            if (event_type === 1) {
                                if (column === 0) sh = value_index;
                                if (column === 1) sm = value_index;
                            } else if (event_type === 2) {
                                this.state.parcFermeTime = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}:00`;
                                hmUI.deleteWidget(vc);
                                renderParcFermeBtn();
                                // autosave parc ferme time
                                setParcFermeTime(globalData.localStorage, this.state.parcFermeTime);
                            }
                        }
                    });
                }
            });
        };

        renderParcFermeBtn();

        // Compute positions for Starting label and button
        const btnY = 150;

        // Starting label placed to the left of the button (both centered as a group)
        hmUI.createWidget(hmUI.widget.TEXT, {
            x: labelX,
            y: btnY,
            w: labelW,
            h: btnH,
            text_size: 28,
            color: 0xcccccc,
            text: 'Start',
            align_h: hmUI.align.CENTER_H,
            align_v: hmUI.align.CENTER_V,
        });

        // Starting Time button (opens 2-column picker)
        let startingBtn = null;
        const renderStartingBtn = () => {
            if (startingBtn) hmUI.deleteWidget(startingBtn);
            startingBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: btnX,
                y: btnY,
                w: btnW,
                h: btnH,
                text: `${this.state.startingHour}:${this.state.startingMinute}`,
                text_size: 28,
                press_color: 0x1976d2,
                normal_color: 0x333333,
                radius: 8,
                click_func: () => {
                    const vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, { x: 0, y: 0, w: DEVICE_WIDTH, h: DEVICE_HEIGHT, scroll_enable: 0 });
                    let selH = parseInt(this.state.startingHour, 10);
                    let selM = parseInt(this.state.startingMinute, 10);
                    vc.createWidget(hmUI.widget.WIDGET_PICKER, {
                        title: 'Starting Time',
                        nb_of_columns: 2,
                        data_config: [
                            { data_array: new Array(24).fill(0).map((d, i) => `${i}h`), init_val_index: selH, unit: 'Hour', support_loop: true },
                            { data_array: new Array(60).fill(0).map((d, i) => `${i}m`), init_val_index: selM, unit: 'Min' },
                        ],
                        picker_cb: (picker, event_type, column, value_index) => {
                            if (event_type === 1) {
                                if (column === 0) selH = value_index;
                                if (column === 1) selM = value_index;
                            } else if (event_type === 2) {
                                        this.state.startingHour = String(selH).padStart(2, '0');
                                        this.state.startingMinute = String(selM).padStart(2, '0');
                                        hmUI.deleteWidget(vc);
                                        renderStartingBtn();
                                        // autosave starting time
                                        setStartingTime(globalData.localStorage, `${this.state.startingHour}:${this.state.startingMinute}:00`);
                                    }
                        }
                    });
                }
            });
        };

        renderStartingBtn();

        // Gap pickers side-by-side
        const gapY = 250;
        const gapBtnWidth = (DEVICE_WIDTH - 60) / 2;

        // Slide switch for Timer Gap 1
        const slideSwitch = hmUI.createWidget(hmUI.widget.SLIDE_SWITCH, {
            x: 20,
            y: gapY - 56,
            w: 24,
            h: 12,
            checked: this.state.firstGapEnabled,
            checked_change_func: (slideSwitch, checked) => {
                this.state.firstGapEnabled = checked;
                if (!checked) {
                    // Store current value and set to 0
                    this.state.firstGapStoredValue = this.state.firstTimeGap;
                    setFirstGapStoredValue(globalData.localStorage, this.state.firstGapStoredValue);
                    this.state.firstTimeGap = '00:00:00';
                    setFirstTimeGap(globalData.localStorage, this.state.firstTimeGap);
                } else {
                    // Restore stored value
                    this.state.firstTimeGap = this.state.firstGapStoredValue;
                    setFirstTimeGap(globalData.localStorage, this.state.firstTimeGap);
                }
                setFirstGapEnabled(globalData.localStorage, checked);
                renderFirstGapBtn();
            }
        });

        // Header text for Timer Gap 1
        hmUI.createWidget(hmUI.widget.TEXT, {
            x: 95,
            y: gapY - 30,
            w: gapBtnWidth - 70,
            h: 30,
            text_size: 20,
            color: 0xcccccc,
            text: 'Time Check',
            align_h: hmUI.align.CENTER_H,
        });

        // Header text for Timer Gap 2
        hmUI.createWidget(hmUI.widget.TEXT, {
            x: 40 + gapBtnWidth,
            y: gapY - 30,
            w: gapBtnWidth,
            h: 30,
            text_size: 20,
            color: 0xcccccc,
            text: 'Meta',
            align_h: hmUI.align.CENTER_H,
        });

        let firstGapBtn = null;
        let secondGapBtn = null;

        const renderFirstGapBtn = () => {
            if (firstGapBtn) hmUI.deleteWidget(firstGapBtn);
            firstGapBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: 20,
                y: gapY,
                w: gapBtnWidth,
                h: 56,
                text: (this.state.firstTimeGap || '00:30:00').slice(0,5),
                text_size: 28,
                press_color: this.state.firstGapEnabled ? 0x1976d2 : 0x555555,
                normal_color: this.state.firstGapEnabled ? 0x333333 : 0x222222,
                radius: 8,
                click_func: () => {
                    if (!this.state.firstGapEnabled) return;
                    const vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, { x: 0, y: 0, w: DEVICE_WIDTH, h: DEVICE_HEIGHT, scroll_enable: 0 });
                    const parts = (this.state.firstTimeGap || '00:30:00').split(':');
                    let sh = parseInt(parts[0], 10);
                    let sm = parseInt(parts[1], 10);
                    if (isNaN(sh)) sh = 0;
                    if (isNaN(sm)) sm = 30;
                    vc.createWidget(hmUI.widget.WIDGET_PICKER, {
                        title: 'First Gap',
                        nb_of_columns: 2,
                        data_config: [
                            { data_array: new Array(24).fill(0).map((d, i) => `${i}h`), init_val_index: sh, unit: 'Hour', support_loop: true },
                            { data_array: new Array(60).fill(0).map((d, i) => `${i}m`), init_val_index: sm, unit: 'Min' },
                        ],
                        picker_cb: (picker, event_type, column, value_index) => {
                            if (event_type === 1) {
                                if (column === 0) sh = value_index;
                                if (column === 1) sm = value_index;
                            } else if (event_type === 2) {
                                this.state.firstTimeGap = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}:00`;
                                hmUI.deleteWidget(vc);
                                renderFirstGapBtn();
                                // autosave first gap
                                setFirstTimeGap(globalData.localStorage, this.state.firstTimeGap);
                            }
                        }
                    });
                }
            });
        };

        const renderSecondGapBtn = () => {
            if (secondGapBtn) hmUI.deleteWidget(secondGapBtn);
            secondGapBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: 40 + gapBtnWidth,
                y: gapY,
                w: gapBtnWidth,
                h: 56,
                text: (this.state.secondTimeGap || '00:45:00').slice(0,5),
                text_size: 28,
                press_color: 0x1976d2,
                normal_color: 0x333333,
                radius: 8,
                click_func: () => {
                    const vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, { x: 0, y: 0, w: DEVICE_WIDTH, h: DEVICE_HEIGHT, scroll_enable: 0 });
                    const parts = (this.state.secondTimeGap || '00:45:00').split(':');
                    let sh = parseInt(parts[0], 10);
                    let sm = parseInt(parts[1], 10);
                    if (isNaN(sh)) sh = 0;
                    if (isNaN(sm)) sm = 45;
                    vc.createWidget(hmUI.widget.WIDGET_PICKER, {
                        title: 'Second Gap',
                        nb_of_columns: 2,
                        data_config: [
                            { data_array: new Array(24).fill(0).map((d, i) => `${i}h`), init_val_index: sh, unit: 'Hour', support_loop: true },
                            { data_array: new Array(60).fill(0).map((d, i) => `${i}m`), init_val_index: sm, unit: 'Min' },
                        ],
                        picker_cb: (picker, event_type, column, value_index) => {
                            if (event_type === 1) {
                                if (column === 0) sh = value_index;
                                if (column === 1) sm = value_index;
                            } else if (event_type === 2) {
                                this.state.secondTimeGap = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}:00`;
                                hmUI.deleteWidget(vc);
                                renderSecondGapBtn();
                                // autosave second gap
                                setSecondTimeGap(globalData.localStorage, this.state.secondTimeGap);
                            }
                        }
                    });
                }
            });
        };

        renderFirstGapBtn();
        renderSecondGapBtn();

        // Lap count picker under gaps
        const lapY = gapY + 65;
        let lapBtn = null;
        const renderLapBtn = () => {
            if (lapBtn) hmUI.deleteWidget(lapBtn);
            lapBtn = hmUI.createWidget(hmUI.widget.BUTTON, {
                x: (DEVICE_WIDTH - 180) / 2,
                y: lapY,
                w: 180,
                h: 56,
                text: `${this.state.lapCount} laps`,
                text_size: 28,
                press_color: 0x1976d2,
                normal_color: 0x333333,
                radius: 8,
                click_func: () => {
                    const vc = hmUI.createWidget(hmUI.widget.VIEW_CONTAINER, { x: 0, y: 0, w: DEVICE_WIDTH, h: DEVICE_HEIGHT, scroll_enable: 0 });
                    let sel = parseInt(this.state.lapCount, 10) || 1;
                    if (sel < 1) sel = 1;
                    if (sel > 8) sel = 8;
                    vc.createWidget(hmUI.widget.WIDGET_PICKER, {
                        title: 'Laps',
                        nb_of_columns: 1,
                        data_config: [
                            { data_array: new Array(8).fill(0).map((d, i) => `${i+1}`), init_val_index: sel-1, unit: 'Laps', support_loop: false },
                        ],
                        picker_cb: (picker, event_type, column, value_index) => {
                            if (event_type === 1) {
                                sel = value_index;
                            } else if (event_type === 2) {
                                this.state.lapCount = sel;
                                hmUI.deleteWidget(vc);
                                renderLapBtn();
                                // autosave lap count
                                setLapCount(globalData.localStorage, this.state.lapCount);
                            }
                        }
                    });
                }
            });
        };

        renderLapBtn();

        // Back Button
        hmUI.createWidget(hmUI.widget.BUTTON, {
            x: (DEVICE_WIDTH - 150) / 2,
            y: DEVICE_WIDTH - 100,
            w: 150,
            h: 80,
            text: 'BACK',
            text_size: 32,
            press_color: 0xff5252,
            normal_color: 0x333333,
            radius: 16,
            click_func: () => {
                replace({ url: 'pages/enduro', params: 'skip' });
            },
        });

        // Scrollbar
        hmUI.createWidget(hmUI.widget.PAGE_SCROLLBAR, {});
    },

    validateTimeStr(timeStr) {
        if (!timeStr || typeof timeStr !== 'string') return false;
        const parts = timeStr.split(':');
        if (parts.length < 2) return false;
        const h = parseInt(parts[0]);
        const m = parseInt(parts[1]);
        return !isNaN(h) && !isNaN(m) && h >= 0 && m >= 0;
    },

    onDestroy() {
        log.log("configuration page on destroy invoke");
    },
});


