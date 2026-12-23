'use strict';

function roundTo(val, digits = 4) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function computeBrr(pclkHz, baud, over) {
  const usartDiv = pclkHz / (over * baud);
  let mantissa = Math.floor(usartDiv);
  let fraction = Math.round((usartDiv - mantissa) * over);
  if (fraction >= over) {
    mantissa += 1;
    fraction = 0;
  }
  const brr = (mantissa << 4) | (over === 8 ? fraction & 0x07 : fraction & 0x0f);
  const actualDiv = mantissa + fraction / over;
  const actualBaud = pclkHz / (over * actualDiv);
  const errorPct = ((actualBaud - baud) / baud) * 100;
  return {
    oversampling: over,
    usartDiv: roundTo(usartDiv, 4),
    mantissa,
    fraction,
    brrHex: '0x' + brr.toString(16).toUpperCase().padStart(4, '0'),
    actualBaud: roundTo(actualBaud, 2),
    errorPct: roundTo(errorPct, 4),
    absErrorPct: roundTo(Math.abs(errorPct), 4),
  };
}

/**
 * Calculates STM32 USART/UART BRR register, actual baud rate, error %, and diagnostic fixes.
 */
function calculateUartBaud({
  pclk_mhz,
  target_baud = 115200,
  oversampling = 16,
  usart_name = 'USART1',
}) {
  const pclkMhz = Number(pclk_mhz);
  const baud = Number(target_baud);
  const over = Number(oversampling) === 8 ? 8 : 16;

  if (!Number.isFinite(pclkMhz) || pclkMhz <= 0 || pclkMhz > 250) {
    return { ok: false, error: 'pclk_mhz must be a positive APB peripheral clock up to 250 MHz (e.g., 8, 36, 42, 72, 84 MHz).' };
  }
  if (!Number.isFinite(baud) || baud < 300 || baud > 10000000) {
    return { ok: false, error: 'target_baud must be between 300 and 10,000,000 bps.' };
  }

  const pclkHz = pclkMhz * 1e6;
  if (pclkHz < over * baud) {
    return {
      ok: false,
      error: `PCLK (${pclkMhz} MHz) is too low for ${baud} bps with ${over}x oversampling (minimum PCLK is ${roundTo((over * baud) / 1e6, 3)} MHz).`,
    };
  }

  const primary = computeBrr(pclkHz, baud, over);
  const altOver = over === 16 ? 8 : 16;
  const alternative = pclkHz >= altOver * baud ? computeBrr(pclkHz, baud, altOver) : null;

  const notes = [];
  if (primary.absErrorPct > 2.0) {
    notes.push(`HIGH ERROR (${primary.errorPct}%): exceeds standard 2% UART framing tolerance — frames will likely corrupt.`);
  } else if (primary.absErrorPct > 0.5) {
    notes.push(`Moderate divider error (${primary.errorPct}%): if using internal HSI RC oscillator (+/-1% drift), total error can approach 2%. Switch to external HSE crystal.`);
  } else {
    notes.push(`Divider error (${primary.errorPct}%) is well within the safe <2% UART tolerance.`);
  }

  if (alternative && alternative.absErrorPct < primary.absErrorPct - 0.1) {
    notes.push(`Switching to ${altOver}x oversampling reduces error from ${primary.absErrorPct}% to ${alternative.absErrorPct}% (BRR=${alternative.brrHex}).`);
  }

  notes.push('Common STM32 pitfall: USART1 is on APB2 (up to 72 MHz on F1 / 84 MHz on F4), while USART2/3 are on APB1 (half clock). Make sure SystemCoreClock / HSE_VALUE matches your actual crystal (8 MHz vs 25 MHz).');

  const usart = String(usart_name || 'USART1').toUpperCase().replace(/[^A-Z0-9_]/g, '') || 'USART1';
  const overMacro = over === 8 ? 'UART_OVERSAMPLING_8' : 'UART_OVERSAMPLING_16';

  const code = `/* Lab Hotline - STM32 UART Configuration (${usart})
 * PCLK: ${pclkMhz} MHz | Target Baud: ${baud} bps | Oversampling: ${over}x
 * USARTDIV: ${primary.usartDiv} -> Mantissa=${primary.mantissa}, Fraction=${primary.fraction}, BRR=${primary.brrHex}
 * Actual Baud: ${primary.actualBaud} bps | Error: ${primary.errorPct}%
 */
UART_HandleTypeDef huart;

void MX_${usart}_UART_Init(void)
{
    huart.Instance = ${usart};
    huart.Init.BaudRate = ${baud};
    huart.Init.WordLength = UART_WORDLENGTH_8B;
    huart.Init.StopBits = UART_STOPBITS_1;
    huart.Init.Parity = UART_PARITY_NONE;
    huart.Init.Mode = UART_MODE_TX_RX;
    huart.Init.HwFlowCtl = UART_HWCONTROL_NONE;
    huart.Init.OverSampling = ${overMacro};

    if (HAL_UART_Init(&huart) != HAL_OK) {
        Error_Handler();
    }
}`;

  return {
    ok: true,
    tool: 'calculate_stm32_uart_baud',
    title: `STM32 ${usart} Baud (${baud} bps @ ${pclkMhz} MHz PCLK)`,
    summary: `BRR=${primary.brrHex} (Mantissa=${primary.mantissa}, Fraction=${primary.fraction}), actual ${primary.actualBaud} bps, error ${primary.errorPct}%`,
    params: { pclk_mhz: pclkMhz, target_baud: baud, oversampling: over, usart_name: usart },
    result: {
      ...primary,
      alternative_oversampling: alternative,
    },
    registers: {
      USART: usart,
      BRR: `${primary.brrHex} (M=${primary.mantissa}, F=${primary.fraction})`,
      USARTDIV: `${primary.usartDiv}`,
      'Actual Baud': `${primary.actualBaud} bps`,
      Error: `${primary.errorPct}%`,
      Oversampling: `${over}x`,
    },
    notes,
    code,
  };
}

module.exports = { calculateUartBaud };
