"""Unit tests for TelemetryTracker 30s window, p50/p95, jitter, and packet rate."""

from server.telemetry import TelemetryTracker


def test_telemetry_empty_and_reset() -> None:
    tracker = TelemetryTracker()
    snap = tracker.snapshot(now=100.0)
    assert snap == {
        "rttSamples": [],
        "p50Ms": None,
        "p95Ms": None,
        "jitterMs": None,
        "packetRateHz": 0,
    }


def test_telemetry_percentiles_jitter_and_pruning() -> None:
    tracker = TelemetryTracker()
    # Record old sample at t=10s (outside 30s window at t=50s)
    tracker.record_rtt(99.0, now=10.0)
    # Record 5 samples inside [20..50]
    for ts, ms in [(40.0, 10.0), (42.0, 12.0), (44.0, 14.0), (46.0, 10.0), (48.0, 20.0)]:
        tracker.record_rtt(ms, now=ts)

    # Record packets: 2 stale (>1s old), 3 recent (<=1s old)
    tracker.record_packet(now=48.0)
    tracker.record_packet(now=48.5)
    tracker.record_packet(now=49.2)
    tracker.record_packet(now=49.5)
    tracker.record_packet(now=49.9)

    snap = tracker.snapshot(now=50.0)
    assert len(snap["rttSamples"]) == 5
    assert snap["rttSamples"][0]["t"] == -10.0
    assert snap["p50Ms"] == 12.0
    assert snap["p95Ms"] == 18.8
    # Consecutive diffs: |12-10|=2, |14-12|=2, |10-14|=4, |20-10|=10 -> mean 18/4 = 4.5
    assert snap["jitterMs"] == 4.5
    assert snap["packetRateHz"] == 3

    tracker.reset()
    assert tracker.snapshot(now=50.0)["packetRateHz"] == 0
    assert tracker.snapshot(now=50.0)["rttSamples"] == []
