import assert from "node:assert/strict";
import test from "node:test";

import { mapSteeringToInt16, OneEuroFilter } from "../web/controller/filters.ts";
import { computeRockerPedals, computeSplitPedalValue } from "../web/controller/inputs.ts";
import {
  ComplementaryWheelEstimator,
  computeAccelAngleDeg,
  rotateGravityToScreen,
  wrapAngleDelta,
} from "../web/controller/sensors.ts";
import { ButtonMask, decodeState, encodeState } from "../web/shared/protocol.ts";

test("rotateGravityToScreen keeps landscape left (90) and right (270) upright", () => {
  const left = rotateGravityToScreen(0, 9.81, 90);
  assert.deepEqual(left, { gx: -9.81, gy: 0 });

  const right = rotateGravityToScreen(0, -9.81, 270);
  assert.deepEqual(right, { gx: -9.81, gy: 0 });

  const angleLeft = computeAccelAngleDeg(9.81, 0, 90);
  const angleRight = computeAccelAngleDeg(-9.81, 0, 270);
  assert.equal(Math.round(angleLeft), 0);
  assert.equal(Math.round(angleRight), 0);
});

test("wrapAngleDelta stays continuous across +/-180 deg boundary", () => {
  assert.equal(wrapAngleDelta(190), -170);
  assert.equal(wrapAngleDelta(-190), 170);
  assert.equal(wrapAngleDelta(179 - -179), -2);
});

test("ComplementaryWheelEstimator calibrates inverted iOS-like axes automatically", () => {
  const est = new ComplementaryWheelEstimator();
  est.processMotion(9.81, 0, 0, 1000, 90);
  est.startRightTiltCalibration();

  const rad25 = (25 * Math.PI) / 180;
  const ax = 9.81 * Math.cos(rad25);
  const ay = 9.81 * Math.sin(rad25);
  for (let i = 1; i <= 10; i += 1) {
    est.processMotion(ax, ay, 250, 1000 + i * 10, 90);
  }

  const res = est.completeRightTiltCalibration(12);
  assert.equal(res.ok, true);
  assert.equal(res.accelSign, -1);
  assert.equal(res.gyroSign, -1);

  const steered = est.getSteerDeg();
  assert.ok(steered > 12, `Expected positive right tilt, got ${steered}`);
});

test("OneEuroFilter smooths micro-jitter and tracks fast motion", () => {
  const filter = new OneEuroFilter(1.2, 0.02);
  filter.filter(0, 0.016);
  const samples = [0.6, -0.7, 0.8, -0.5, 0.7, -0.6];
  const outputs: number[] = [];
  for (const s of samples) {
    const out = filter.filter(s, 0.016).value;
    outputs.push(Math.abs(out));
  }
  const maxOut = Math.max(...outputs);
  assert.ok(maxOut < 0.25, `Expected jitter attenuation < 0.25 deg, got ${maxOut}`);
});

test("mapSteeringToInt16 applies deadzone, symmetry, curve, and invert", () => {
  const baseCfg = {
    rangeDeg: 60,
    deadzoneDeg: 2,
    curve: 0,
    invert: false,
    predictionMs: 0,
  };

  assert.equal(mapSteeringToInt16(1.5, 0, baseCfg).steerInt16, 0);
  assert.equal(mapSteeringToInt16(-1.9, 0, baseCfg).steerInt16, 0);

  const right = mapSteeringToInt16(31, 0, baseCfg).steerInt16;
  const left = mapSteeringToInt16(-31, 0, baseCfg).steerInt16;
  assert.equal(right, -left);
  assert.ok(Math.abs(right - 16384) <= 2);

  const softMid = mapSteeringToInt16(31, 0, { ...baseCfg, curve: 50 }).steerInt16;
  assert.ok(softMid < right, `Expected soft curve ${softMid} < linear ${right}`);

  const inverted = mapSteeringToInt16(31, 0, { ...baseCfg, invert: true }).steerInt16;
  assert.equal(inverted, -right);
});

test("encodeState and decodeState round-trip 10B binary packet", () => {
  const buf = encodeState({
    seq: 4294967295,
    steer: -24500,
    throttle: 199,
    brake: 88,
    buttons: ButtonMask.SHIFT_DOWN | ButtonMask.LOOK_BACK,
  });
  assert.equal(buf.byteLength, 10);
  const decoded = decodeState(buf);
  assert.deepEqual(decoded, {
    seq: 4294967295,
    steer: -24500,
    throttle: 199,
    brake: 88,
    buttons: ButtonMask.SHIFT_DOWN | ButtonMask.LOOK_BACK,
  });
});

test("computeRockerPedals maps up to Gas, down to Brake, and center deadband to 0", () => {
  assert.deepEqual(computeRockerPedals(0), { throttle: 0, brake: 0, axisNorm: 0 });
  assert.deepEqual(computeRockerPedals(0.05), { throttle: 0, brake: 0, axisNorm: 0 });
  assert.deepEqual(computeRockerPedals(-0.05), { throttle: 0, brake: 0, axisNorm: 0 });

  const fullGas = computeRockerPedals(1);
  assert.equal(fullGas.throttle, 255);
  assert.equal(fullGas.brake, 0);

  const halfGas = computeRockerPedals(0.54);
  assert.ok(halfGas.throttle > 100 && halfGas.throttle < 150);
  assert.equal(halfGas.brake, 0);

  const fullBrake = computeRockerPedals(-1);
  assert.equal(fullBrake.throttle, 0);
  assert.equal(fullBrake.brake, 255);
});

test("computeSplitPedalValue maps 0..1 cleanly with small bottom/top deadbands", () => {
  assert.equal(computeSplitPedalValue(0.02), 0);
  assert.equal(computeSplitPedalValue(0.98), 255);
  const mid = computeSplitPedalValue(0.5);
  assert.ok(mid >= 125 && mid <= 130);
});
