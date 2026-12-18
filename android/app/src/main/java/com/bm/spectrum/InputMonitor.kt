package com.bm.spectrum

import android.media.AudioManager
import android.media.AudioRecord
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max

internal class PeakMeter(private val emit: (Double) -> Unit) {
    private var peak = 0.0
    private var last = System.nanoTime()

    fun add(block: FloatArray, count: Int) {
        for (i in 0 until count) peak = max(peak, abs(block[i].toDouble()))
        val now = System.nanoTime()
        if (now - last >= 80_000_000L) {
            emit((20.0 * log10(peak.coerceAtLeast(1e-4))).coerceIn(-80.0, 0.0))
            peak = 0.0
            last = now
        }
    }
}

/** Owned by the plugin control thread. Release capture before claiming USB interfaces. */
internal class InputMonitor(private val manager: AudioManager, private val rate: Int,
                            private val report: (Int, Double?, String?) -> Unit) {
    private var reader: Thread? = null
    @Volatile private var active = false

    fun start(deviceId: Int) {
        val recorder = MeasurementInput.open(manager, rate, deviceId)
        try {
            recorder.startRecording()
            check(recorder.routedDevice?.id == deviceId) { "Selected input was not routed" }
        } catch (e: Exception) {
            recorder.release()
            throw e
        }
        active = true
        reader = thread(name = "BM-input-level") {
            val block = FloatArray(1024)
            val meter = PeakMeter { report(deviceId, it, null) }
            try {
                while (active) {
                    val count = recorder.read(block, 0, block.size, AudioRecord.READ_NON_BLOCKING)
                    check(count >= 0) { "Cannot read microphone level" }
                    if (count == 0) { Thread.sleep(10); continue }
                    check(recorder.routedDevice?.id == deviceId) { "Microphone route changed" }
                    meter.add(block, count)
                }
            } catch (e: Exception) {
                if (active) report(deviceId, null, e.message ?: "Input monitoring failed")
            } finally {
                recorder.release()
            }
        }
    }

    fun stop() {
        active = false
        reader?.join()
        reader = null
    }
}
