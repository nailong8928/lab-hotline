'use strict';

const { calculateTimer } = require('./timer');
const { calculatePwm } = require('./pwm');
const { calculateUartBaud } = require('./uart');
const { calculateAdc } = require('./adc');

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'calculate_stm32_timer',
      description:
        'Calculates exact STM32 hardware timer Prescaler (PSC) and Auto-Reload Register (ARR) values and generates STM32 HAL C code. Always call this before answering any STM32 timer interval/frequency question.',
      parameters: {
        type: 'object',
        properties: {
          clock_mhz: { type: 'number', description: 'Timer input clock in MHz (e.g., 72 for STM32F103, 84 or 168 for F4).' },
          target_period_ms: { type: 'number', description: 'Desired timer overflow period in milliseconds (e.g., 1000 for 1 second, 10 for 10 ms).' },
          target_freq_hz: { type: 'number', description: 'Desired timer update frequency in Hz (use either target_period_ms or target_freq_hz).' },
          bit_width: { type: 'integer', enum: [16, 32], description: 'Timer counter width: 16 (default) or 32.' },
          timer_name: { type: 'string', description: 'Timer peripheral name, e.g. TIM2, TIM3.' },
        },
        required: ['clock_mhz'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate_stm32_pwm',
      description:
        'Calculates STM32 PWM PSC, ARR, and CCR registers for a target frequency and duty cycle, plus generates STM32 HAL PWM C code.',
      parameters: {
        type: 'object',
        properties: {
          clock_mhz: { type: 'number', description: 'Timer input clock in MHz (e.g., 72).' },
          pwm_freq_hz: { type: 'number', description: 'Target PWM frequency in Hz (e.g., 1000, 20000, 50 for servo).' },
          duty_cycle_percent: { type: 'number', description: 'Duty cycle percentage from 0 to 100 (default 50).' },
          bit_width: { type: 'integer', enum: [16, 32], description: 'Timer bit width (default 16).' },
          timer_name: { type: 'string', description: 'Timer peripheral name, e.g. TIM2, TIM3.' },
          channel: { type: 'string', description: 'HAL channel macro, e.g. TIM_CHANNEL_1.' },
        },
        required: ['clock_mhz', 'pwm_freq_hz'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate_stm32_uart_baud',
      description:
        'Calculates STM32 USART/UART BRR register, USARTDIV, actual baud rate, percentage error, and engineering fixes for baud rate mismatch.',
      parameters: {
        type: 'object',
        properties: {
          pclk_mhz: { type: 'number', description: 'APB peripheral clock driving the USART in MHz (e.g., 72 for USART1 on F1, 36 for USART2 on F1, 8 for HSI).' },
          target_baud: { type: 'number', description: 'Desired baud rate in bps (e.g., 115200, 9600, 921600).' },
          oversampling: { type: 'integer', enum: [8, 16], description: 'Oversampling mode: 16 (default) or 8.' },
          usart_name: { type: 'string', description: 'Peripheral name, e.g. USART1, USART2.' },
        },
        required: ['pclk_mhz', 'target_baud'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate_stm32_adc',
      description:
        'Calculates STM32 SAR ADC conversion time, maximum sampling rate (kSPS), LSB voltage step, and converts between analog voltage and digital ADC code.',
      parameters: {
        type: 'object',
        properties: {
          adc_clock_mhz: { type: 'number', description: 'ADC clock frequency in MHz (e.g., 12 for STM32F103 at 72 MHz / 6).' },
          sample_cycles: { type: 'number', description: 'Sampling time in ADC clock cycles (e.g., 1.5, 7.5, 13.5, 55.5, 239.5).' },
          resolution_bits: { type: 'integer', enum: [6, 8, 10, 12], description: 'ADC resolution in bits (default 12).' },
          vref_v: { type: 'number', description: 'ADC reference voltage in volts (default 3.3).' },
          input_voltage_v: { type: 'number', description: 'Optional analog input voltage in volts to convert to ADC code.' },
          raw_code: { type: 'integer', description: 'Optional raw digital ADC reading to convert to voltage.' },
        },
        required: ['adc_clock_mhz', 'sample_cycles'],
      },
    },
  },
];

function executeTool(name, args = {}) {
  switch (name) {
    case 'calculate_stm32_timer':
      return calculateTimer(args);
    case 'calculate_stm32_pwm':
      return calculatePwm(args);
    case 'calculate_stm32_uart_baud':
      return calculateUartBaud(args);
    case 'calculate_stm32_adc':
      return calculateAdc(args);
    default:
      return { ok: false, error: `Unknown calculator tool: ${name}` };
  }
}

module.exports = {
  TOOL_DEFINITIONS,
  executeTool,
  calculateTimer,
  calculatePwm,
  calculateUartBaud,
  calculateAdc,
};
