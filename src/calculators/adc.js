'use strict';

function roundTo(val, digits = 4) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * Calculates STM32 SAR ADC conversion time, max sampling rate, LSB step, and voltage/code conversion.
 */
function calculateAdc({
  adc_clock_mhz = 12,
  sample_cycles = 55.5,
  resolution_bits = 12,
  vref_v = 3.3,
  input_voltage_v = null,
  raw_code = null,
}) {
  const clkMhz = Number(adc_clock_mhz);
  const sCycles = Number(sample_cycles);
  const resBits = Number(resolution_bits);
  const vref = Number(vref_v);

  if (!Number.isFinite(clkMhz) || clkMhz <= 0 || clkMhz > 80) {
    return { ok: false, error: 'adc_clock_mhz must be positive and <= 80 MHz (STM32F1 max is 14 MHz; STM32F4 max is 36 MHz).' };
  }
  if (!Number.isFinite(sCycles) || sCycles <= 0 || sCycles > 1000) {
    return { ok: false, error: 'sample_cycles must be a positive cycle count (e.g., 1.5, 7.5, 13.5, 28.5, 41.5, 55.5, 71.5, 239.5).' };
  }
  if (![6, 8, 10, 12].includes(resBits)) {
    return { ok: false, error: 'resolution_bits must be one of 6, 8, 10, or 12.' };
  }
  if (!Number.isFinite(vref) || vref <= 0 || vref > 5.5) {
    return { ok: false, error: 'vref_v must be positive and <= 5.5 V (typically 3.3 V).' };
  }

  const sarCycles = resBits + 0.5;
  const totalCycles = sCycles + sarCycles;
  const convTimeUs = totalCycles / clkMhz;
  const maxSampleRateHz = (clkMhz * 1e6) / totalCycles;
  const maxSampleRateKsps = maxSampleRateHz / 1000;
  const maxCode = (1 << resBits) - 1;
  const lsbMv = (vref / maxCode) * 1000;

  let convertedCode = null;
  let convertedVoltage = null;

  if (input_voltage_v !== null && input_voltage_v !== undefined && input_voltage_v !== '') {
    const vin = Number(input_voltage_v);
    if (!Number.isFinite(vin) || vin < 0 || vin > vref) {
      return { ok: false, error: `input_voltage_v must be between 0 and Vref (${vref} V).` };
    }
    convertedCode = Math.round((vin / vref) * maxCode);
    convertedVoltage = roundTo(vin, 4);
  } else if (raw_code !== null && raw_code !== undefined && raw_code !== '') {
    const codeVal = Number(raw_code);
    if (!Number.isFinite(codeVal) || codeVal < 0 || codeVal > maxCode) {
      return { ok: false, error: `raw_code must be between 0 and ${maxCode} for ${resBits}-bit ADC.` };
    }
    convertedCode = Math.round(codeVal);
    convertedVoltage = roundTo((convertedCode / maxCode) * vref, 4);
  }

  const notes = [];
  if (clkMhz > 14) {
    notes.push(`ADCCLK = ${clkMhz} MHz exceeds STM32F1's 14 MHz limit (use APB2 /6 = 12 MHz on F103; F4 allows up to 36 MHz).`);
  }
  notes.push(`Total conversion = ${sCycles} (sampling) + ${sarCycles} (${resBits}-bit SAR) = ${totalCycles} ADC clock cycles.`);

  const sampleTimeMacro =
    sCycles <= 1.5
      ? 'ADC_SAMPLETIME_1CYCLE_5'
      : sCycles <= 7.5
      ? 'ADC_SAMPLETIME_7CYCLES_5'
      : sCycles <= 13.5
      ? 'ADC_SAMPLETIME_13CYCLES_5'
      : sCycles <= 28.5
      ? 'ADC_SAMPLETIME_28CYCLES_5'
      : sCycles <= 41.5
      ? 'ADC_SAMPLETIME_41CYCLES_5'
      : sCycles <= 55.5
      ? 'ADC_SAMPLETIME_55CYCLES_5'
      : sCycles <= 71.5
      ? 'ADC_SAMPLETIME_71CYCLES_5'
      : 'ADC_SAMPLETIME_239CYCLES_5';

  const code = `/* Lab Hotline - STM32 ADC Configuration (ADC1)
 * ADCCLK: ${clkMhz} MHz | Sampling: ${sCycles} cycles | Resolution: ${resBits}-bit
 * Conversion Time: ${roundTo(convTimeUs, 3)} us | Max Rate: ${roundTo(maxSampleRateKsps, 2)} kSPS
 * Vref: ${vref} V | LSB: ${roundTo(lsbMv, 4)} mV/step
 */
ADC_HandleTypeDef hadc1;

void MX_ADC1_Init(void)
{
    ADC_ChannelConfTypeDef sConfig = {0};

    hadc1.Instance = ADC1;
    hadc1.Init.ScanConvMode = ADC_SCAN_DISABLE;
    hadc1.Init.ContinuousConvMode = DISABLE;
    hadc1.Init.DataAlign = ADC_DATAALIGN_RIGHT;
    hadc1.Init.NbrOfConversion = 1;
    if (HAL_ADC_Init(&hadc1) != HAL_OK) {
        Error_Handler();
    }

    sConfig.Channel = ADC_CHANNEL_0;
    sConfig.Rank = ADC_REGULAR_RANK_1;
    sConfig.SamplingTime = ${sampleTimeMacro};
    if (HAL_ADC_ConfigChannel(&hadc1, &sConfig) != HAL_OK) {
        Error_Handler();
    }
}

float Read_ADC1_Voltage(void)
{
    HAL_ADC_Start(&hadc1);
    HAL_ADC_PollForConversion(&hadc1, 10);
    uint32_t raw = HAL_ADC_GetValue(&hadc1);
    return ((float)raw / ${maxCode}.0f) * ${vref}f;
}`;

  const registers = {
    'ADC Clock': `${clkMhz} MHz`,
    'Total Cycles': `${totalCycles} (${sCycles} + ${sarCycles})`,
    'Conv Time': `${roundTo(convTimeUs, 3)} us`,
    'Max Rate': `${roundTo(maxSampleRateKsps, 2)} kSPS`,
    'LSB Step': `${roundTo(lsbMv, 4)} mV (Vref=${vref}V)`,
  };
  if (convertedCode !== null) {
    registers['Voltage <-> Code'] = `${convertedVoltage} V <-> ${convertedCode} (0x${convertedCode.toString(16).toUpperCase()})`;
  }

  return {
    ok: true,
    tool: 'calculate_stm32_adc',
    title: `STM32 ADC (${clkMhz} MHz, ${sCycles} cycles, ${resBits}-bit)`,
    summary: `Tconv=${roundTo(convTimeUs, 3)} us, max rate=${roundTo(maxSampleRateKsps, 2)} kSPS, LSB=${roundTo(lsbMv, 3)} mV${
      convertedCode !== null ? `, ${convertedVoltage}V <-> code ${convertedCode}` : ''
    }`,
    params: { adc_clock_mhz: clkMhz, sample_cycles: sCycles, resolution_bits: resBits, vref_v: vref, input_voltage_v, raw_code },
    result: {
      total_cycles: totalCycles,
      conversion_time_us: roundTo(convTimeUs, 4),
      max_sample_rate_hz: roundTo(maxSampleRateHz, 2),
      max_sample_rate_ksps: roundTo(maxSampleRateKsps, 3),
      max_code: maxCode,
      lsb_mv: roundTo(lsbMv, 4),
      converted_code: convertedCode,
      converted_voltage_v: convertedVoltage,
    },
    registers,
    notes,
    code,
  };
}

module.exports = { calculateAdc };
