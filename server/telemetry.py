"""Real-time 30-second RTT, jitter, and packet-rate telemetry tracker."""

from __future__ import annotations

from collections import deque
import math
import time
from typing import Any

RTT_WINDOW_SECONDS = 30.0
PACKET_WINDOW_SECONDS = 1.0


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    rank = (len(sorted_vals) - 1) * pct
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return sorted_vals[low]
    frac = rank - low
    return sorted_vals[low] * (1.0 - frac) + sorted_vals[high] * frac


class TelemetryTracker:
    """Maintains sliding-window RTT, jitter, and packet-rate metrics with O(1) appends."""

    def __init__(self) -> None:
        self._rtt_samples: deque[tuple[float, float]] = deque(maxlen=120)
        self._packet_times: deque[float] = deque(maxlen=512)

    def reset(self) -> None:
        """Clear all recorded samples when controller disconnects."""
        self._rtt_samples.clear()
        self._packet_times.clear()

    def record_rtt(self, rtt_ms: float, now: float | None = None) -> None:
        ts = time.monotonic() if now is None else now
        val = max(0.0, float(rtt_ms))
        self._rtt_samples.append((ts, val))
        self._prune_rtt(ts)

    def record_packet(self, now: float | None = None) -> None:
        ts = time.monotonic() if now is None else now
        self._packet_times.append(ts)
        self._prune_packets(ts)

    def _prune_rtt(self, now: float) -> None:
        cutoff = now - RTT_WINDOW_SECONDS
        while self._rtt_samples and self._rtt_samples[0][0] < cutoff:
            self._rtt_samples.popleft()

    def _prune_packets(self, now: float) -> None:
        cutoff = now - PACKET_WINDOW_SECONDS
        while self._packet_times and self._packet_times[0] < cutoff:
            self._packet_times.popleft()

    def snapshot(self, now: float | None = None) -> dict[str, Any]:
        ts = time.monotonic() if now is None else now
        self._prune_rtt(ts)
        self._prune_packets(ts)

        rtts = [val for _, val in self._rtt_samples]
        if rtts:
            ordered = sorted(rtts)
            p50 = round(_percentile(ordered, 0.50), 1)
            p95 = round(_percentile(ordered, 0.95), 1)
            if len(rtts) >= 2:
                diffs = [abs(rtts[i] - rtts[i - 1]) for i in range(1, len(rtts))]
                jitter = round(sum(diffs) / len(diffs), 1)
            else:
                jitter = 0.0
        else:
            p50 = None
            p95 = None
            jitter = None

        samples = [
            {"t": round(sample_ts - ts, 2), "ms": round(val, 1)}
            for sample_ts, val in self._rtt_samples
        ]

        return {
            "rttSamples": samples,
            "p50Ms": p50,
            "p95Ms": p95,
            "jitterMs": jitter,
            "packetRateHz": len(self._packet_times),
        }
