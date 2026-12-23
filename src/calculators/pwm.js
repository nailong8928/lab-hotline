'use strict';

function roundTo(val, digits = 6) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * Calculates STM32 PWM PSC, ARR, and CCR for a target frequency and duty cycle.
 * Maximizes duty-cycle resolution (prefers larger ARR with exact frequency).
 */
function calculatePwm({
  clock_mhz,
  pwm_freq_hz,
  duty_cycle_percent = 50,
  bit_width = 16,
  timer_name = 'TIM2',
  channel = 'TIM_CHANNEL_1',
}) {
  const clkMhz = Number(clock_mhz);
  const freqHz = Number(pwm_freq_hz);
  const duty = Number(duty_cycle_percent);
  const bits = Number(bit_width) === 32 ? 32 : 16;
  const maxPsc = 65535;
  const maxArr = bits === 32 ? 4294967295 : 65535;

  if (!Number.isFinite(clkMhz) || clkMhz <= 0 || clkMhz > 600) {
    return { ok: false, error: 'clock_mhz must be a positive number up to 600 MHz.' };
  }
  if (!Number.isFinite(freqHz) || freqHz <= 0) {
    return { ok: false, error: 'pwm_freq_hz must be a positive number.' };
  }
  if (!Number.isFinite(duty) || duty < 0 || duty > 100) {
    return { ok: false, error: 'duty_cycle_percent must be between 0 and 100.' };
  }

  const clkHz = clkMhz * 1e6;
  const totalTicks = clkHz / freqHz;
  if (totalTicks < 2) {
    return { ok: false, error: `PWM frequency ${freqHz} Hz is too high for ${clkMhz} MHz clock.` };
  }
  if (totalTicks > (maxPsc + 1) * (maxArr + 1)) {
    return { ok: false, error: `PWM frequency ${freqHz} Hz is too low for a ${bits}-bit timer at ${clkMhz} MHz.` };
  }

  // Prefer smallest PSC (largest ARR -> highest PWM duty resolution) with minimal frequency error
  const minPscPlus1 = Math.max(1, Math.ceil(totalTicks / (maxArr + 1)));
  const searchUpper = Math.min(maxPsc + 1, minPscPlus1 + 2000);

  let best = null;
  for (let pscPlus1 = minPscPlus1; pscPlus1 <= searchUpper; pscPlus1++) {
    const arrPlus1 = Math.round(totalTicks / pscPlus1);
    if (arrPlus1 < 2 || arrPlus1 > maxArr + 1) continue;
    const actualFreq = clkHz / (pscPlus1 * arrPlus1);
    const freqErrPct = Math.abs((actualFreq - freqHz) / freqHz) * 100;
    const ccr = Math.min(arrPlus1, Math.max(0, Math.round((arrPlus1 * duty) / 100)));
    const actualDuty = (ccr / arrPlus1) * 100;
    const dutyErrPct = Math.abs(actualDuty - duty);

    const score = freqErrPct * 100 + dutyErrPct * 10 - Math.log2(arrPlus1) * 0.01;
    if (!best || score < best.score) {
      best = {
        psc: pscPlus1 - 1,
        arr: arrPlus1 - 1,
        ccr,
        actualFreq,
        freqErrPct,
        actualDuty,
        dutyErrPct,
        resolutionBits: Math.log2(arrPlus1),
        score,
      };
      // Early exit if exact frequency & exact duty with >= 1000 steps
      if (freqErrPct < 1e-9 && dutyErrPct < 1e-9 && arrPlus1 >= 1000) break;
    }
  }

  if (!best) {
    return { ok: false, error: 'Unable to find valid PWM register settings for the given parameters.' };
  }

  const tim = String(timer_name || 'TIM2').toUpperCase().replace(/[^A-Z0-9_]/g, '') || 'TIM2';
  const ch = /^TIM_CHANNEL_[1-4]$/.test(String(channel || '').toUpperCase())
    ? String(channel).toUpperCase()
    : 'TIM_CHANNEL_1';

  const code = `/* Lab Hotline - STM32 PWM Configuration (${tim} ${ch})
 * Timer Clock: ${clkMhz} MHz | Target: ${freqHz} Hz @ ${duty}% duty
 * Actual: ${roundTo(best.actualFreq, 4)} Hz @ ${roundTo(best.actualDuty, 3)}% duty
 * Resolution: ${roundTo(best.resolutionBits, 2)} bits (${best.arr + 1} steps)
 */
TIM_HandleTypeDef htim_pwm;

void MX_${tim}_PWM_Init(void)
{
    TIM_OC_InitTypeDef sConfigOC = {0};

    htim_pwm.Instance = ${tim};
    htim_pwm.Init.Prescaler = ${best.psc};
    htim_pwm.Init.CounterMode = TIM_COUNTERMODE_UP;
    htim_pwm.Init.Period = ${best.arr};
    htim_pwm.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
    htim_pwm.Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_ENABLE;
    if (HAL_TIM_PWM_Init(&htim_pwm) != HAL_OK) {
        Error_Handler();
    }

    sConfigOC.OCMode = TIM_OCMODE_PWM1;
    sConfigOC.Pulse = ${best.ccr}; // CCR = ${best.ccr} -> ${roundTo(best.actualDuty, 2)}% duty
    sConfigOC.OCPolarity = TIM_OCPOLARITY_HIGH;
    sConfigOC.OCFastMode = TIM_OCFAST_DISABLE;
    if (HAL_TIM_PWM_ConfigChannel(&htim_pwm, &sConfigOC, ${ch}) != HAL_OK) {
        Error_Handler();
    }

    HAL_TIM_PWM_Start(&htim_pwm, ${ch});
}`;

  const notes = [
    `PWM resolution is ${roundTo(best.resolutionBits, 2)} bits (${best.arr + 1} discrete duty steps).`,
    'Update duty cycle at runtime with __HAL_TIM_SET_COMPARE(&htim_pwm, ' + ch + ', new_ccr).',
  ];

  return {
    ok: true,
    tool: 'calculate_stm32_pwm',
    title: `STM32 ${tim} PWM (${roundTo(best.actualFreq, 2)} Hz, ${roundTo(best.actualDuty, 2)}%)`,
    summary: `PSC=${best.psc}, ARR=${best.arr}, CCR=${best.ccr} (actual ${roundTo(best.actualFreq, 2)} Hz, ${roundTo(best.actualDuty, 2)}% duty, ${roundTo(best.resolutionBits, 1)}-bit res)`,
    params: { clock_mhz: clkMhz, pwm_freq_hz: freqHz, duty_cycle_percent: duty, bit_width: bits, timer_name: tim, channel: ch },
    result: {
      psc: best.psc,
      arr: best.arr,
      ccr: best.ccr,
      actual_freq_hz: roundTo(best.actualFreq, 4),
      freq_error_percent: roundTo(best.freqErrPct, 4),
      actual_duty_percent: roundTo(best.actualDuty, 4),
      duty_error_percent: roundTo(best.dutyErrPct, 4),
      resolution_bits: roundTo(best.resolutionBits, 2),
    },
    registers: {
      TIM: `${tim} (${ch})`,
      PSC: `${best.psc}`,
      ARR: `${best.arr}`,
      CCR: `${best.ccr}`,
      'Actual Freq': `${roundTo(best.actualFreq, 3)} Hz (err ${roundTo(best.freqErrPct, 3)}%)`,
      'Actual Duty': `${roundTo(best.actualDuty, 3)}% (${roundTo(best.resolutionBits, 2)}-bit)`,
    },
    notes,
    code,
  };
}

module.exports = { calculatePwm };
