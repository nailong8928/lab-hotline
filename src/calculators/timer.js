'use strict';

function roundTo(val, digits = 6) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * Calculates STM32 Timer PSC and ARR values for a target period (ms) or frequency (Hz).
 * Returns exact math, error %, and ready-to-use STM32 HAL C initialization code.
 */
function calculateTimer({
  clock_mhz,
  target_period_ms = null,
  target_freq_hz = null,
  bit_width = 16,
  timer_name = 'TIM2',
}) {
  const clkMhz = Number(clock_mhz);
  const bits = Number(bit_width) === 32 ? 32 : 16;
  const maxPsc = 65535;
  const maxArr = bits === 32 ? 4294967295 : 65535;

  if (!Number.isFinite(clkMhz) || clkMhz <= 0 || clkMhz > 600) {
    return {
      ok: false,
      error: 'clock_mhz must be a positive number up to 600 MHz (typical STM32: 8, 36, 48, 72, 84, 168, 480 MHz).',
    };
  }

  let freqHz = null;
  if (target_freq_hz !== null && target_freq_hz !== undefined && target_freq_hz !== '') {
    freqHz = Number(target_freq_hz);
  } else if (target_period_ms !== null && target_period_ms !== undefined && target_period_ms !== '') {
    const periodMs = Number(target_period_ms);
    if (!Number.isFinite(periodMs) || periodMs <= 0) {
      return { ok: false, error: 'target_period_ms must be a positive number.' };
    }
    freqHz = 1000 / periodMs;
  } else {
    return { ok: false, error: 'Please provide either target_period_ms or target_freq_hz.' };
  }

  if (!Number.isFinite(freqHz) || freqHz <= 0) {
    return { ok: false, error: 'Target frequency must be positive.' };
  }

  const clkHz = clkMhz * 1e6;
  const totalTicksExact = clkHz / freqHz;

  if (totalTicksExact < 2) {
    return {
      ok: false,
      error: `Target frequency (${freqHz} Hz) is too high for a ${clkMhz} MHz timer clock (requires at least 2 clock ticks per period).`,
    };
  }

  const maxTotalTicks = (maxPsc + 1) * (maxArr + 1);
  if (totalTicksExact > maxTotalTicks) {
    const maxPeriodSec = maxTotalTicks / clkHz;
    return {
      ok: false,
      error: `Target period exceeds the ${bits}-bit timer maximum (${roundTo(maxPeriodSec, 3)} s at ${clkMhz} MHz). Use a 32-bit timer (TIM2/TIM5 on F4) or cascade a software counter.`,
    };
  }

  let best = null;
  const targetTicksInt = Math.round(totalTicksExact);

  // 1. Try clean human-friendly timer tick rates first (1 MHz, 100 kHz, 10 kHz, 1 kHz, 500 Hz)
  const preferredTickRates = [1e6, 1e5, 1e4, 1e3, 500, 100];
  for (const tickHz of preferredTickRates) {
    const pscPlus1 = clkHz / tickHz;
    if (!Number.isInteger(pscPlus1) || pscPlus1 < 1 || pscPlus1 > maxPsc + 1) continue;
    const arrPlus1 = Math.round(tickHz / freqHz);
    if (arrPlus1 < 1 || arrPlus1 > maxArr + 1) continue;
    const actualFreq = clkHz / (pscPlus1 * arrPlus1);
    const errPct = Math.abs((actualFreq - freqHz) / freqHz) * 100;
    if (errPct < 1e-9) {
      best = { psc: pscPlus1 - 1, arr: arrPlus1 - 1, actualFreq, errPct: 0 };
      break;
    }
  }

  // 2. General search for exact or minimum-error (PSC, ARR)
  if (!best) {
    const minPscPlus1 = Math.max(1, Math.ceil(totalTicksExact / (maxArr + 1)));
    const maxPscPlus1 = Math.min(maxPsc + 1, Math.floor(totalTicksExact));

    for (let pscPlus1 = minPscPlus1; pscPlus1 <= maxPscPlus1; pscPlus1++) {
      const arrPlus1 = Math.round(totalTicksExact / pscPlus1);
      if (arrPlus1 < 1 || arrPlus1 > maxArr + 1) continue;
      const actualFreq = clkHz / (pscPlus1 * arrPlus1);
      const errPct = Math.abs((actualFreq - freqHz) / freqHz) * 100;

      if (
        !best ||
        errPct < best.errPct - 1e-12 ||
        (Math.abs(errPct - best.errPct) <= 1e-12 &&
          pscPlus1 % 10 === 0 &&
          (best.psc + 1) % 10 !== 0)
      ) {
        best = { psc: pscPlus1 - 1, arr: arrPlus1 - 1, actualFreq, errPct };
        if (errPct === 0 && pscPlus1 % 10 === 0 && arrPlus1 % 10 === 0) break;
      }
    }
  }

  if (!best) {
    return {
      ok: false,
      error: `Could not find a valid ${bits}-bit (PSC, ARR) pair for ${clkMhz} MHz and ${freqHz} Hz.`,
    };
  }

  const actualPeriodMs = 1000 / best.actualFreq;
  const counterClockHz = clkHz / (best.psc + 1);
  const tim = String(timer_name || 'TIM2').toUpperCase().replace(/[^A-Z0-9_]/g, '') || 'TIM2';

  const code = `/* Lab Hotline - STM32 Timer Configuration (${tim})
 * Timer Clock: ${clkMhz} MHz | Target: ${roundTo(freqHz, 4)} Hz (${roundTo(1000 / freqHz, 4)} ms)
 * Actual: ${roundTo(best.actualFreq, 6)} Hz (${roundTo(actualPeriodMs, 6)} ms) | Error: ${roundTo(best.errPct, 4)}%
 * Counter Tick Clock: ${roundTo(counterClockHz / 1000, 3)} kHz
 */
TIM_HandleTypeDef htim;

void MX_${tim}_Init(void)
{
    htim.Instance = ${tim};
    htim.Init.Prescaler = ${best.psc};               // PSC = ${best.psc} (divides by ${best.psc + 1})
    htim.Init.CounterMode = TIM_COUNTERMODE_UP;
    htim.Init.Period = ${best.arr};                  // ARR = ${best.arr} (${best.arr + 1} ticks)
    htim.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
    htim.Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_ENABLE;

    if (HAL_TIM_Base_Init(&htim) != HAL_OK) {
        Error_Handler();
    }
    HAL_TIM_Base_Start_IT(&htim); // Start timer with update interrupt
}`;

  const notes = [];
  if (best.errPct > 0.1) {
    notes.push(`Non-zero frequency error (${roundTo(best.errPct, 4)}%). Consider adjusting clock or using a 32-bit timer.`);
  }
  notes.push('Remember: STM32 APB timers run at 2x APBx clock when the APB prescaler is not 1.');

  return {
    ok: true,
    tool: 'calculate_stm32_timer',
    title: `STM32 ${tim} Timer (${clkMhz} MHz -> ${roundTo(actualPeriodMs, 3)} ms)`,
    summary: `PSC=${best.psc}, ARR=${best.arr} (actual ${roundTo(best.actualFreq, 4)} Hz / ${roundTo(actualPeriodMs, 4)} ms, error ${roundTo(best.errPct, 4)}%)`,
    params: { clock_mhz: clkMhz, target_period_ms: roundTo(1000 / freqHz, 6), target_freq_hz: roundTo(freqHz, 6), bit_width: bits, timer_name: tim },
    result: {
      psc: best.psc,
      arr: best.arr,
      counter_clock_hz: roundTo(counterClockHz, 3),
      actual_freq_hz: roundTo(best.actualFreq, 6),
      actual_period_ms: roundTo(actualPeriodMs, 6),
      error_percent: roundTo(best.errPct, 6),
      total_ticks_target: roundTo(totalTicksExact, 3),
      total_ticks_actual: (best.psc + 1) * (best.arr + 1),
      target_ticks_int: targetTicksInt,
    },
    registers: {
      TIM: tim,
      PSC: `${best.psc} (0x${best.psc.toString(16).toUpperCase()})`,
      ARR: `${best.arr} (0x${best.arr.toString(16).toUpperCase()})`,
      'Counter Clock': `${roundTo(counterClockHz / 1000, 3)} kHz`,
      'Actual Period': `${roundTo(actualPeriodMs, 4)} ms (${roundTo(best.actualFreq, 4)} Hz)`,
      Error: `${roundTo(best.errPct, 4)}%`,
    },
    notes,
    code,
  };
}

module.exports = { calculateTimer };
