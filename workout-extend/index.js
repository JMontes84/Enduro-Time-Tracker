import { createWidget, widget, align, text_style, sport_data, edit_widget_group_type, deleteWidget, event } from '@zos/ui'
import { Time, Vibrator, VIBRATOR_SCENE_TIMER } from '@zos/sensor'
import { getConfig, timeStrToMinutes, getPenaltyMinutes, setPenaltyMinutes } from '../config/appConfig'
import { log } from '@zos/utils'
import * as hmUI from '@zos/ui'
import * as alarmMgr from '@zos/alarm'

const timeSensor = new Time()
const vibrator = new Vibrator()
const globalData = getApp()._options.globalData

function getCurrentTimeStr() {
  const h = String(timeSensor.getHours()).padStart(2, '0')
  const m = String(timeSensor.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

function formatMinutes(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
  const minutes = Math.floor(totalMinutes % 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function normalizeMinutes(totalMinutes) {
  const dayMinutes = 24 * 60
  return ((totalMinutes % dayMinutes) + dayMinutes) % dayMinutes
}

function parseHourMinuteToSeconds(timeStr) {
  const parts = String(timeStr || '').split(':')
  if (parts.length < 2) return 0
  const h = parseInt(parts[0], 10) || 0
  const m = parseInt(parts[1], 10) || 0
  return h * 3600 + m * 60
}

function generateTableData(config) {
  const startingMinutes = timeStrToMinutes(config.startingTime)
  const firstGapMinutes = timeStrToMinutes(config.firstTimeGap)
  const secondGapMinutes = timeStrToMinutes(config.secondTimeGap)
  const parcFermeMinutes = timeStrToMinutes(config.parcFermeTime)
  const penaltyMinutes = Number(config.penaltyMinutes || 0)

  const formatWithPenalty = (minutes) => formatMinutes(normalizeMinutes(minutes + penaltyMinutes))
  const formatNoPenalty = (minutes) => formatMinutes(normalizeMinutes(minutes))
  const tableData = []

  // First row: Parc Ferme (no penalty applied)
  tableData.push([formatNoPenalty(parcFermeMinutes)])

  const laps = (config.lapCount && Number.isInteger(config.lapCount)) ? config.lapCount : 5
  const rowsCount = laps + 1

  let firstCol = startingMinutes
  let secondCol = firstCol + firstGapMinutes
  if (config.firstGapEnabled !== false) {
    tableData.push([formatWithPenalty(firstCol), formatWithPenalty(secondCol)])
  } else {
    tableData.push([formatWithPenalty(firstCol)])
  }

  for (let row = 1; row < rowsCount; row++) {
    firstCol = secondCol + secondGapMinutes
    secondCol = firstCol + firstGapMinutes
    if (config.firstGapEnabled !== false) {
      tableData.push([formatWithPenalty(firstCol), formatWithPenalty(secondCol)])
    } else {
      tableData.push([formatWithPenalty(firstCol)])
    }
  }

  return tableData
}

function getVisibleRowStartIndex(tableData) {
  const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds()
  let nextRowIndex = 0
  let nextTime = null

  for (let i = 0; i < tableData.length; i++) {
    const row = tableData[i]
    for (let j = 0; j < row.length; j++) {
      let t = parseHourMinuteToSeconds(row[j])
      
      // Handle day wraparound: if time is much smaller than current time, assume it's tomorrow
      if (t < currentSeconds - 12 * 3600) {
        t += 24 * 3600
      }
      
      if (t >= currentSeconds) {
        if (nextTime === null || t < nextTime) {
          nextTime = t
          nextRowIndex = i
        }
      }
    }
  }

  if (nextTime === null) {
    return Math.max(0, tableData.length - 3)
  }

  return Math.max(0, nextRowIndex)
}

const triggeredAlarms = {}

function triggerAlarm(alarmType, nextTimeLabel, targetTime) {
  const alarmKey = `workout_alarm_${alarmType}_${targetTime}`
  
  if (triggeredAlarms[alarmKey]) {
    return
  }

  triggeredAlarms[alarmKey] = true

  let stopDuration = 0
  
  switch(alarmType) {
    case 10:
      stopDuration = 5000 // 5 seconds
      break
    case 5:
      stopDuration = 10000 // 10 seconds
      break
    case 1:
      stopDuration = 15000 // 15 seconds
      break
    case 0:
      stopDuration = 25000 // 25 seconds
      break
  }

  // Start vibration with VIBRATOR_SCENE_TIMER mode
  try {
    vibrator.start({ mode: VIBRATOR_SCENE_TIMER })
    
    // Stop after specified duration
    setTimeout(() => {
      try {
        vibrator.stop()
      } catch(e) {
        log.log('Vibration stop error: ' + e)
      }
    }, stopDuration)
  } catch(e) {
    log.log('Vibration error: ' + e)
  }
}

DataWidget({
  init() {
    this.config = getConfig(globalData.localStorage)
    this.config.penaltyMinutes = getPenaltyMinutes(globalData.localStorage)
    this.tableData = generateTableData(this.config)
    this.tableWidgets = []
    this.blinkActive = false
    this.blinkOn = false
    this.blinkTargetSeconds = null
    this.blinkEndAt = 0
    this.blinkLatchKey = null
    this.blinkIsZero = false
    this.lastNextTimeSeconds = null
    this.suppressNextGreenUntil = 0
    this.timeWidget = null
    this.lastTimeStr = null
    this.btnDecPenalty = null
    this.btnIncPenalty = null
    this.penaltyUpdateTimer = null

    this.buildUI()
    this.renderTable()
  },

  buildUI() {
    // Current time display (auto-updating sport data)
      this.timeWidget = createWidget(widget.TEXT, {
        x: 0,
        y: 15,
        w: 480,
        h: 60,
        color: 0xffffff,
        text_size: 72,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text_style: text_style.NONE,
        text: getCurrentTimeStr()
      })

    // Decrease penalty button
    this.btnDecPenalty = createWidget(widget.BUTTON, {
      x: 83,
      y: 365,
      w: 100,
      h: 70,
      text: '-',
      text_size: 32,
      normal_color: 0x1E1E1E,
      press_color: 0x555555,
      color: 0xFFFFFF,
      radius: 8,
      click_func: () => {
        const currentPenalty = getPenaltyMinutes(globalData.localStorage)
        const newPenalty = Math.max(-30, currentPenalty - 1)
        setPenaltyMinutes(globalData.localStorage, newPenalty)
        this.updatePenaltyDisplay(newPenalty)
      }
    })

    // Increase penalty button
    this.btnIncPenalty = createWidget(widget.BUTTON, {
      x: 298,
      y: 365,
      w: 100,
      h: 70,
      text: '+',
      text_size: 32,
      normal_color: 0x1E1E1E,
      press_color: 0x555555,
      color: 0xFFFFFF,
      radius: 8,
      click_func: () => {
        const currentPenalty = getPenaltyMinutes(globalData.localStorage)
        const newPenalty = Math.min(30, currentPenalty + 1)
        setPenaltyMinutes(globalData.localStorage, newPenalty)
        this.updatePenaltyDisplay(newPenalty)
      }
    })

    this.timerInterval = setInterval(() => {
      // Update time display only when minutes change
      const currentTimeStr = getCurrentTimeStr()
      if (currentTimeStr !== this.lastTimeStr) {
        try {
          if (this.timeWidget) {
            deleteWidget(this.timeWidget)
            this.timeWidget = null
          }
          this.timeWidget = createWidget(widget.TEXT, {
            x: 0,
            y: 15,
            w: 480,
            h: 60,
            color: 0xffffff,
            text_size: 72,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
            text_style: text_style.NONE,
            text: currentTimeStr
          })
          this.lastTimeStr = currentTimeStr
        } catch (e) {
          log.log('Time widget refresh error: ' + e)
        }
      }
      // Update penalty display if changed
      const currentPenalty = getPenaltyMinutes(globalData.localStorage)
      if (currentPenalty !== this.config.penaltyMinutes) {
        this.updatePenaltyDisplay(currentPenalty)
      }

      if (this.blinkActive) {
        this.blinkOn = !this.blinkOn
        if (Date.now() >= this.blinkEndAt) {
          this.blinkActive = false
          this.blinkTargetSeconds = null
          this.blinkIsZero = false
        }
      }
      
      // Check for exact time matches and blinking
      try {
        const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds()
        const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60
        const daySeconds = 24 * 3600

        const tableTimesWithInfo = []
        for (let i = 0; i < this.tableData.length; i++) {
          const row = this.tableData[i]
          for (let j = 0; j < row.length; j++) {
            if (row[j]) {
              const timeSeconds = parseHourMinuteToSeconds(row[j])
              const columnLabel = j === 0 ? 'Meta' : 'Time Check'
              tableTimesWithInfo.push({ timeSeconds, columnLabel, timeStr: row[j] })
            }
          }
        }
        tableTimesWithInfo.sort((a, b) => a.timeSeconds - b.timeSeconds)

        // Check for alarms
        if (tableTimesWithInfo.length) {
          let nextTimeInfo = tableTimesWithInfo.find((t) => t.timeSeconds >= currentSecondsIgnoringSeconds)
          if (nextTimeInfo === undefined) {
            nextTimeInfo = tableTimesWithInfo[0]
            nextTimeInfo.timeSeconds = nextTimeInfo.timeSeconds + daySeconds
          }

          const timeLeftSeconds = nextTimeInfo.timeSeconds - currentSeconds
          const minutesRemaining = Math.ceil(timeLeftSeconds / 60)

          // Check if alarms are enabled (secondTimeGap > 0)
          const secondGapMinutes = timeStrToMinutes(this.config.secondTimeGap)
          const alarmsEnabled = secondGapMinutes > 0

          if (alarmsEnabled) {
            if (minutesRemaining === 10) {
              triggerAlarm(10, nextTimeInfo.columnLabel, nextTimeInfo.timeStr)
            } else if (minutesRemaining === 5) {
              triggerAlarm(5, nextTimeInfo.columnLabel, nextTimeInfo.timeStr)
            } else if (minutesRemaining === 1) {
              triggerAlarm(1, nextTimeInfo.columnLabel, nextTimeInfo.timeStr)
            } else if (minutesRemaining <= 0) {
              triggerAlarm(0, nextTimeInfo.columnLabel, nextTimeInfo.timeStr)
            }
          }
        }

        // Check if any cell matches current time exactly (ignoring seconds) for blinking
        let hasExactMatch = false
        let exactMatchSeconds = null
        for (let i = 0; i < tableTimesWithInfo.length; i++) {
          if (tableTimesWithInfo[i].timeSeconds === currentSecondsIgnoringSeconds) {
            hasExactMatch = true
            exactMatchSeconds = currentSecondsIgnoringSeconds
            break
          }
        }

        if (hasExactMatch) {
          this.blinkActive = true
          this.blinkTargetSeconds = exactMatchSeconds
        } else {
          this.blinkActive = false
          this.blinkTargetSeconds = null
        }
      } catch (e) {
        log.log('Workout check error: ' + e)
      }

      this.renderTable()
    }, 500)
  },

  updatePenaltyDisplay(newPenalty) {
    this.config.penaltyMinutes = newPenalty
    if (this.penaltyUpdateTimer) {
      clearTimeout(this.penaltyUpdateTimer)
    }
    this.penaltyUpdateTimer = setTimeout(() => {
      this.tableData = generateTableData(this.config)
      this.penaltyUpdateTimer = null
    }, 1000)
  },

  renderTable() {
    // Clean up old widgets
    this.tableWidgets.forEach(w => {
      try {
        deleteWidget(w)
      } catch (e) {}
    })
    this.tableWidgets = []

    let startIndex = getVisibleRowStartIndex(this.tableData)
    // Show 1 previous row before the next time row
    startIndex = Math.max(0, startIndex - 1)
    const rowsToDisplay = Math.min(5, this.tableData.length - startIndex)
    const headerY = 80
    const baseY = 110
    const rowHeight = 42
    const lapWidth = 45
    const isFirstGapEnabled = this.config.firstGapEnabled !== false
    const columnCount = isFirstGapEnabled ? 2 : 1
    const columnWidth = 480 * 0.3  // 30% of screen width
    const tableWidth = lapWidth + (columnCount * columnWidth)
    const leftOffset = (480 - tableWidth) / 2

    // Headers
    if (isFirstGapEnabled) {
      const headerMeta = createWidget(widget.TEXT, {
        x: leftOffset + lapWidth,
        y: headerY,
        w: columnWidth,
        h: 25,
        color: 0xAAAAAA,
        text_size: 20,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: 'Meta'
      })
      this.tableWidgets.push(headerMeta)

      const headerLimitada = createWidget(widget.TEXT, {
        x: leftOffset + lapWidth + columnWidth,
        y: headerY,
        w: columnWidth,
        h: 25,
        color: 0xAAAAAA,
        text_size: 20,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: 'Time Check'
      })
      this.tableWidgets.push(headerLimitada)
    }

    const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds()
    // For green highlighting, only consider hours and minutes (ignore seconds)
    const currentSecondsIgnoringSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60

    // Find the next time cell across entire table
    let nextTimeSeconds = null
    for (let i = 0; i < this.tableData.length; i++) {
      const row = this.tableData[i]
      for (let colIndex = 0; colIndex < row.length; colIndex++) {
        const timeValue = row[colIndex]
        let cellSeconds = parseHourMinuteToSeconds(timeValue)
        
        // Handle day wraparound: if time is much smaller than current time, assume it's tomorrow
        if (cellSeconds < currentSecondsIgnoringSeconds - 12 * 3600) {
          cellSeconds += 24 * 3600
        }
        
        if (cellSeconds >= currentSecondsIgnoringSeconds) {
          if (nextTimeSeconds === null || cellSeconds < nextTimeSeconds) {
            nextTimeSeconds = cellSeconds
          }
        }
      }
    }

    for (let i = 0; i < rowsToDisplay; i++) {
      const rowIndex = startIndex + i
      const row = this.tableData[rowIndex]
      const y = baseY + i * rowHeight
      
      const isParcFermeRow = rowIndex === 0
      const lapCount = this.config.lapCount || 5
      const isLastRow = rowIndex >= lapCount + 1

      // For Parc Ferme row, show "PF" instead of lap number
      if (isParcFermeRow) {
        const pfLabel = createWidget(widget.TEXT, {
          x: leftOffset,
          y: y,
          w: lapWidth,
          h: rowHeight,
          color: 0xFFFFFF,
          text_size: 28,
          align_h: align.CENTER_H,
          align_v: align.CENTER_V,
          text: 'PF'
        })
        this.tableWidgets.push(pfLabel)
      } else if (!isLastRow) {
        // Lap number - only show if not the last row and not PF row
        const lapNum = createWidget(widget.TEXT, {
          x: leftOffset,
          y: y,
          w: lapWidth,
          h: rowHeight,
          color: 0xFFFFFF,
          text_size: 28,
          align_h: align.CENTER_H,
          align_v: align.CENTER_V,
          text: String(rowIndex)
        })
        this.tableWidgets.push(lapNum)
      }

      for (let colIndex = 0; colIndex < row.length; colIndex++) {
        // Skip Limitada column (colIndex 1) in last row (but not PF row)
        if (isLastRow && colIndex === 1) {
          continue
        }
        
        const timeValue = row[colIndex]
        let cellSeconds = parseHourMinuteToSeconds(timeValue)
        
        // Handle day wraparound
        if (cellSeconds < currentSecondsIgnoringSeconds - 12 * 3600) {
          cellSeconds += 24 * 3600
        }
        
        let isNextTime = (nextTimeSeconds !== null && cellSeconds === nextTimeSeconds)
        const isBlinkTarget = this.blinkActive && this.blinkTargetSeconds !== null && cellSeconds === this.blinkTargetSeconds

        // Use standard column width
        let cellWidth = columnWidth
        let x = leftOffset + lapWidth + colIndex * columnWidth
        if (isParcFermeRow && colIndex === 0) {
          // Span Meta and Time Check columns
          cellWidth = columnWidth * 2
        }
        
        // Background
        let bgColor = 0x0e1115
        let textColor = 0xFFFFFF
        if (isNextTime) {
          let timeLeftSeconds = cellSeconds - currentSeconds
          if (timeLeftSeconds < 0) timeLeftSeconds += 24 * 3600
          if (timeLeftSeconds <= 60 && timeLeftSeconds > 0) {
            bgColor = 0xFFA500 // orange
          } else if (timeLeftSeconds <= 300 && timeLeftSeconds > 60) {
            bgColor = 0xFFFF00 // yellow
          } else {
            bgColor = 0x00FF00
          }
          textColor = 0x000000
        }
        if (isBlinkTarget) {
          bgColor = this.blinkOn ? 0xFF0000 : 0xFFFF00
          textColor = this.blinkOn ? 0xFFFFFF : 0x000000
        }
        const bg = createWidget(widget.FILL_RECT, {
          x: x + 5,
          y: y,
          w: cellWidth - 10,
          h: rowHeight,
          color: bgColor,
          radius: 8
        })
        this.tableWidgets.push(bg)

        // Time text
        const txt = createWidget(widget.TEXT, {
          x: x,
          y: y,
          w: cellWidth,
          h: rowHeight,
          color: textColor,
          text_size: 28,
          align_h: align.CENTER_H,
          align_v: align.CENTER_V,
          text: timeValue
        })
        this.tableWidgets.push(txt)

        // For PF row, only render the first column (which spans both)
        if (isParcFermeRow) {
          break
        }
      }
    }

    // Remaining time display (recreated each render)
    let remainingText = '--'
    if (nextTimeSeconds !== null) {
      const currentSeconds = timeSensor.getHours() * 3600 + timeSensor.getMinutes() * 60 + timeSensor.getSeconds()
      // Handle day wraparound for nextTimeSeconds if needed
      let adjustedNextTime = nextTimeSeconds
      if (adjustedNextTime < currentSeconds - 12 * 3600) {
        adjustedNextTime += 24 * 3600
      }
      const diffSeconds = Math.max(0, adjustedNextTime - currentSeconds)
      const minutes = Math.floor(diffSeconds / 60)
      const seconds = Math.floor(diffSeconds % 60)
      remainingText = `${minutes} min ${String(seconds).padStart(2, '0')} s`
    }
    
    const remainingValue = createWidget(widget.TEXT, {
      x: 0,
      y: 330,
      w: 480,
      h: 30,
      color: 0xFFFFFF,
      text_size: 32,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: remainingText
    })
    this.tableWidgets.push(remainingValue)

    // Penalty display (recreated each render)
    const penaltyY = 385
    const penaltyMinutes = this.config.penaltyMinutes || 0
    
    const penaltyLabel = createWidget(widget.TEXT, {
      x: 140,
      y: penaltyY - 15,
      w: 200,
      h: 25,
      color: 0x999999,
      text_size: 18,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: 'Penalty'
    })
    this.tableWidgets.push(penaltyLabel)
    
    const penaltyValue = createWidget(widget.TEXT, {
      x: 140,
      y: penaltyY,
      w: 200,
      h: 50,
      color: 0xFFFFFF,
      text_size: 32,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: `${penaltyMinutes >= 0 ? '+' : ''}${penaltyMinutes} min`
    })
    this.tableWidgets.push(penaltyValue)
  },

  build() {
    this.init()
  },
  onInit() {},

  onDestroy() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval)
      this.timerInterval = null
    }
    if (this.penaltyUpdateTimer) {
      clearTimeout(this.penaltyUpdateTimer)
      this.penaltyUpdateTimer = null
    }
    this.tableWidgets.forEach(w => {
      try {
        deleteWidget(w)
      } catch (e) {}
    })
    this.tableWidgets = []
  }
})
