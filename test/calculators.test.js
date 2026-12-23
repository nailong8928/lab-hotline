'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  calculateTimer,
  calculatePwm,
  calculateUartBaud,
  calculateAdc,
} = require('../src/calculators');

test('Timer: 72 MHz clock, 1 second period gives exact PSC=7199, ARR=9999, 0% error', () => {
  const res = calculateTimer({ clock_mhz: 72, target_period_ms: 1000 });
  assert.equal(res.ok, true);
  assert.equal(res.result.psc, 7199);
  assert.equal(res.result.arr, 9999);
  assert.equal(res.result.error_percent, 0);
  assert.equal(res.result.actual_period_ms, 1000);
  assert.match(res.code, /Prescaler = 7199/);
  assert.match(res.code, /Period = 9999/);
});

test('Timer: rejects out-of-range 16-bit period honestly instead of fabricating', () => {
  const res = calculateTimer({ clock_mhz: 72, target_period_ms: 120000, bit_width: 16 });
  assert.equal(res.ok, false);
  assert.match(res.error, /exceeds the 16-bit timer maximum/i);
});

test('PWM: 72 MHz, 20 kHz, 25% duty gives exact frequency and exact duty', () => {
  const res = calculatePwm({ clock_mhz: 72, pwm_freq_hz: 20000, duty_cycle_percent: 25 });
  assert.equal(res.ok, true);
  assert.equal(res.result.actual_freq_hz, 20000);
  assert.equal(res.result.actual_duty_percent, 25);
  assert.equal((res.result.psc + 1) * (res.result.arr + 1), 3600);
  assert.equal(res.result.ccr, 900);
  assert.match(res.code, /HAL_TIM_PWM_Start/);
});

test('UART: 72 MHz PCLK2, 115200 baud gives exact BRR=0x0271 and 0% error', () => {
  const res = calculateUartBaud({ pclk_mhz: 72, target_baud: 115200, oversampling: 16 });
  assert.equal(res.ok, true);
  assert.equal(res.result.mantissa, 39);
  assert.equal(res.result.fraction, 1);
  assert.equal(res.result.brrHex, '0x0271');
  assert.equal(res.result.actualBaud, 115200);
  assert.equal(res.result.errorPct, 0);
});

test('UART: 8 MHz HSI, 115200 baud flags moderate divider error (+0.64%) and HSI drift advice', () => {
  const res = calculateUartBaud({ pclk_mhz: 8, target_baud: 115200, oversampling: 16 });
  assert.equal(res.ok, true);
  assert.equal(res.result.mantissa, 4);
  assert.equal(res.result.fraction, 5);
  assert.equal(res.result.brrHex, '0x0045');
  assert.ok(Math.abs(res.result.errorPct - 0.6441) < 0.01);
  assert.ok(res.notes.some((n) => /HSI/i.test(n)));
});

test('ADC: 12 MHz ADCCLK, 55.5 sample cycles, 12-bit, 1.65V -> 68 cycles, 5.6667 us, 176.471 kSPS, code 2048', () => {
  const res = calculateAdc({
    adc_clock_mhz: 12,
    sample_cycles: 55.5,
    resolution_bits: 12,
    vref_v: 3.3,
    input_voltage_v: 1.65,
  });
  assert.equal(res.ok, true);
  assert.equal(res.result.total_cycles, 68);
  assert.ok(Math.abs(res.result.conversion_time_us - 5.6667) < 0.001);
  assert.ok(Math.abs(res.result.max_sample_rate_ksps - 176.471) < 0.01);
  assert.equal(res.result.converted_code, 2048);
});
