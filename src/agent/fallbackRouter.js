'use strict';

const { executeTool } = require('../calculators');
const { detectLanguage } = require('./prompts');

function normalizeChineseNumbers(str) {
  return String(str)
    .replace(/一秒/g, '1秒')
    .replace(/两秒|二秒/g, '2秒')
    .replace(/半秒/g, '0.5秒')
    .replace(/十毫秒/g, '10毫秒')
    .replace(/一百毫秒/g, '100毫秒')
    .replace(/一毫秒/g, '1毫秒')
    .replace(/一千赫兹/g, '1000Hz')
    .replace(/十千赫兹/g, '10kHz')
    .replace(/二十千赫兹/g, '20kHz')
    .replace(/百分之五十/g, '50%')
    .replace(/百分之二十五/g, '25%')
    .replace(/百分之十/g, '10%');
}

function extractClockMhz(text, defaultMhz = null) {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:mhz|兆赫兹|兆赫|兆|m\b)/i);
  if (m) return Number(m[1]);
  return defaultMhz;
}

function extractFreqHz(text) {
  const k = text.match(/(\d+(?:\.\d+)?)\s*(?:khz|千赫兹|千赫|k\s*hz)/i);
  if (k) return Number(k[1]) * 1000;
  const h = text.match(/(\d+(?:\.\d+)?)\s*(?:hz|赫兹)/i);
  if (h) return Number(h[1]);
  return null;
}

function extractPeriodMs(text) {
  const ms = text.match(/(\d+(?:\.\d+)?)\s*(?:ms|毫秒)/i);
  if (ms) return Number(ms[1]);
  const us = text.match(/(\d+(?:\.\d+)?)\s*(?:us|µs|微秒)/i);
  if (us) return Number(us[1]) / 1000;
  const sec = text.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s\b|秒)/i);
  if (sec) return Number(sec[1]) * 1000;
  return null;
}

function extractDuty(text) {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|占空比)/i) || text.match(/(?:占空比|duty(?:\s*cycle)?)\s*(?:为|是|=|:)?\s*(\d+(?:\.\d+)?)/i);
  if (m) return Number(m[1]);
  return 50;
}

function extractBaud(text) {
  const m = text.match(/(?:baud(?:\s*rate)?|波特率)[^\d]{0,12}(\d{3,7})/i) || text.match(/\b(9600|19200|38400|57600|115200|230400|460800|921600|1000000|2000000)\b/);
  if (m) return Number(m[1]);
  return null;
}

function extractSampleCycles(text) {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:cycles?|周期|采样周期)/i);
  if (m) return Number(m[1]);
  return 55.5;
}

function extractVoltage(text) {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:v\b|伏|volt)/i);
  if (m) {
    const val = Number(m[1]);
    if (val > 0 && val <= 3.3 && Math.abs(val - 3.3) > 0.001) return val;
  }
  return null;
}

function extractRawCode(text) {
  const m = text.match(/(?:code|raw|读数|采样值|数值)[^\d]{0,8}(\d{1,4})/i);
  if (m) return Number(m[1]);
  return null;
}

/**
 * Deterministic local STM32 intent router + calculator runner.
 * Used when LLM_API_KEY is unset or when an LLM API call fails transiently,
 * ensuring the 4 STM32 calculators always work with zero hallucination.
 */
function runFallbackTurn(rawUserText) {
  const lang = detectLanguage(rawUserText);
  const isZh = lang === 'zh-CN';
  const text = normalizeChineseNumbers(rawUserText);
  const lower = text.toLowerCase();

  // 1. UART / Baud rate
  if (/uart|usart|baud|串口|波特率/.test(lower)) {
    const baud = extractBaud(text) || 115200;
    const pclk = extractClockMhz(text, /8\s*m|hsi/i.test(lower) ? 8 : /36\s*m|apb1|usart2|usart3/i.test(lower) ? 36 : 72);
    const over = /over8|8倍|8x/i.test(lower) ? 8 : 16;
    const res = executeTool('calculate_stm32_uart_baud', { pclk_mhz: pclk, target_baud: baud, oversampling: over });
    if (!res.ok) {
      return {
        lang,
        calculations: [],
        reply: isZh ? `串口参数无法计算：${res.error}` : `I cannot compute that UART setup: ${res.error}`,
      };
    }
    const r = res.result;
    const reply = isZh
      ? `按 PCLK ${pclk} 兆赫兹、目标波特率 ${baud} 计算，BRR 设为 ${r.brrHex}，实际波特率 ${r.actualBaud}，误差 ${r.errorPct}%。如果现场误差偏大，优先检查 USART1 在 APB2 而 USART2 在 APB1 的时钟分频，以及是否误用了内部 HSI 晶振导致漂移。完整 HAL 初始化代码链接已发送给你。`
      : `At ${pclk} MHz PCLK for ${baud} baud, set BRR to ${r.brrHex} for an actual baud of ${r.actualBaud} bps with ${r.errorPct} percent error. If you still see framing errors, check APB1 versus APB2 clock mismatch and switch from internal HSI to an external HSE crystal. I have sent the full C code link.`;
    return { lang, calculations: [res], reply };
  }

  // 2. PWM
  if (/pwm|占空比|duty|舵机|servo/.test(lower)) {
    const clock = extractClockMhz(text, 72);
    const freq = extractFreqHz(text) || (/舵机|servo/i.test(lower) ? 50 : 1000);
    const duty = extractDuty(text);
    const res = executeTool('calculate_stm32_pwm', {
      clock_mhz: clock,
      pwm_freq_hz: freq,
      duty_cycle_percent: duty,
    });
    if (!res.ok) {
      return {
        lang,
        calculations: [],
        reply: isZh ? `PWM 参数超出范围：${res.error}` : `That PWM configuration is out of range: ${res.error}`,
      };
    }
    const r = res.result;
    const reply = isZh
      ? `${clock} 兆主频输出 ${freq} 赫兹、${duty}% 占空比的 PWM，建议设置 PSC 为 ${r.psc}，ARR 为 ${r.arr}，CCR 为 ${r.ccr}。实际频率 ${r.actual_freq_hz} 赫兹，实际占空比 ${r.actual_duty_percent}%，分辨率 ${r.resolution_bits} 位。完整 HAL 代码链接已为你生成。`
      : `For ${freq} Hz PWM at ${duty} percent duty on a ${clock} MHz timer, set PSC to ${r.psc}, ARR to ${r.arr}, and CCR to ${r.ccr}. That gives ${r.actual_freq_hz} Hz and ${r.actual_duty_percent} percent duty at ${r.resolution_bits} bits resolution. Your C code link is ready.`;
    return { lang, calculations: [res], reply };
  }

  // 3. ADC
  if (/adc|采样|conversion|模数|电压/.test(lower)) {
    const adcClk = extractClockMhz(text, 12);
    const sampleCycles = extractSampleCycles(text);
    const inputVoltage = extractVoltage(text);
    const rawCode = extractRawCode(text);
    const res = executeTool('calculate_stm32_adc', {
      adc_clock_mhz: adcClk,
      sample_cycles: sampleCycles,
      resolution_bits: 12,
      vref_v: 3.3,
      input_voltage_v: inputVoltage,
      raw_code: rawCode,
    });
    if (!res.ok) {
      return {
        lang,
        calculations: [],
        reply: isZh ? `ADC 参数无法计算：${res.error}` : `I cannot compute that ADC setup: ${res.error}`,
      };
    }
    const r = res.result;
    const convPartZh = r.converted_code !== null ? `，${r.converted_voltage_v} 伏对应数字量 ${r.converted_code}` : '';
    const convPartEn = r.converted_code !== null ? `, and ${r.converted_voltage_v} volts maps to code ${r.converted_code}` : '';
    const reply = isZh
      ? `ADC 时钟 ${adcClk} 兆赫兹、采样 ${sampleCycles} 个周期、12 位分辨率下，总转换周期 ${r.total_cycles} 个，单次转换时间 ${r.conversion_time_us} 微秒，最高采样率 ${r.max_sample_rate_ksps} kSPS${convPartZh}。注意 STM32F1 的 ADC 时钟不要超过 14 兆赫兹。完整代码链接已生成。`
      : `With a ${adcClk} MHz ADC clock, ${sampleCycles} sampling cycles, and 12-bit resolution, total conversion is ${r.total_cycles} cycles or ${r.conversion_time_us} microseconds, giving ${r.max_sample_rate_ksps} kSPS${convPartEn}. Keep ADCCLK at or below 14 MHz on STM32F1. Your C code link is ready.`;
    return { lang, calculations: [res], reply };
  }

  // 4. Timer (PSC / ARR)
  if (/tim|timer|psc|arr|定时|分频|重装载|溢出/.test(lower)) {
    const clock = extractClockMhz(text, 72);
    const periodMs = extractPeriodMs(text);
    const freqHz = periodMs ? null : extractFreqHz(text);
    if (!periodMs && !freqHz) {
      return {
        lang,
        calculations: [],
        reply: isZh
          ? '请告诉我你的主频和目标定时时间或频率，例如：72 兆主频，定时 1 秒，PSC 和 ARR 怎么设？'
          : 'Please tell me your timer clock in MHz and target period or frequency, for example: 72 MHz clock, 1 second timer.',
      };
    }
    const res = executeTool('calculate_stm32_timer', {
      clock_mhz: clock,
      target_period_ms: periodMs,
      target_freq_hz: freqHz,
    });
    if (!res.ok) {
      return {
        lang,
        calculations: [],
        reply: isZh ? `定时器参数超出 16 位范围：${res.error}` : `That timer setup cannot fit: ${res.error}`,
      };
    }
    const r = res.result;
    const reply = isZh
      ? `${clock} 兆主频定时 ${r.actual_period_ms} 毫秒，建议设置 PSC 为 ${r.psc}，ARR 为 ${r.arr}，计数时钟 ${r.counter_clock_hz / 1000} 千赫兹，误差 ${r.error_percent}%。完整 STM32 HAL 初始化代码链接已为你生成。`
      : `For a ${r.actual_period_ms} millisecond timer at ${clock} MHz, set PSC to ${r.psc} and ARR to ${r.arr}, giving a ${r.counter_clock_hz / 1000} kHz counter clock with ${r.error_percent} percent error. Your STM32 HAL C code link is ready.`;
    return { lang, calculations: [res], reply };
  }

  // Default helpful guidance
  return {
    lang,
    calculations: [],
    reply: isZh
      ? '你好，这里是 STM32 实验热线。我可以帮你精确计算定时器 PSC 和 ARR、PWM 占空比、串口波特率误差以及 ADC 采样率，并下发 C 代码。请直接说出你的主频和目标参数。'
      : 'Hi, this is Lab Hotline for STM32. Ask me to calculate Timer PSC and ARR, PWM duty cycle, UART baud rate error, or ADC sampling rate, and I will compute exact registers and send the C code.',
  };
}

module.exports = { runFallbackTurn };
