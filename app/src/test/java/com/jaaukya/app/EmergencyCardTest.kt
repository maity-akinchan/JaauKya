package com.jaaukya.app

import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Intent
import android.location.Location
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.time.ZoneOffset

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class EmergencyCardTest {
    private val trip = Trip(origin = "Delhi", destination = "Agra", dates = "10 May",
        members = listOf(Member("Private name")), checkIns = listOf("Private note"),
        options = listOf(Plan(stay = "Hotel", bus = "Express", departure = "17:00")))

    @Test fun manualMessageWorksWithoutCoordinatesOrPersonalHistory() {
        val message = emergencyMessage(trip, "  Gate 2 ", null, urgent = true)
        assertEquals("""
            Please check on me. I may need help.
            Planned trip: Delhi → Agra
            Dates: 10 May
            Planned stay: Hotel
            Planned return: Express · 17:00
            My note: Gate 2
            Emergency services in India: 112
        """.trimIndent(), message)
        val dial = AndroidIntegrations.buildDialIntent("112")
        assertEquals(Intent.ACTION_DIAL, dial.action)
        assertEquals("tel:112", dial.dataString)
    }

    @Test fun chooserReceivesOnlyTheReviewedText() {
        val app = RuntimeEnvironment.getApplication()
        val preview = emergencyMessage(trip, "Near the station", null, urgent = true)
        AndroidIntegrations.shareSpotOrTrip(app, preview, chooserTitle = "Choose a trusted recipient")
        val chooser = shadowOf(app).nextStartedActivity
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        val send = requireNotNull(chooser.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java))
        assertEquals(Intent.ACTION_SEND, send.action)
        assertEquals("text/plain", send.type)
        assertEquals(preview, send.getStringExtra(Intent.EXTRA_TEXT))
        assertEquals(setOf(Intent.EXTRA_TEXT), send.extras?.keySet())
        assertNull(send.component)
    }

    @Test fun fixHasCaptureTimeOffsetAndAccuracyAndCanBeRemoved() {
        val fix = Location("gps").apply {
            latitude = 27.1751
            longitude = 78.0421
            accuracy = 13.4f
            time = 1704067200000L
            elapsedRealtimeNanos = 1_000_000_000L
        }
        val zone = ZoneOffset.ofHoursMinutes(5, 30)
        val text = fix.snapshotText(2_000_000_000L, zone)
        assertEquals("Location at 01 Jan 2024 05:30:00 +05:30 (±14 m)\nhttps://maps.google.com/?q=27.17510,78.04210", text)
        assertEquals("Trip check-in\n$text", emergencyMessage(trip, "", text, urgent = false))
        assertTrue(emergencyMessage(trip, "", text, urgent = true).contains(text!!))
        assertFalse(emergencyMessage(trip, "", null, urgent = true).contains("maps.google"))
        assertNull(fix.snapshotText(62_000_000_000L, zone))
        assertNull(fix.snapshotText(0L, zone))
        fix.removeAccuracy()
        assertNull(fix.snapshotText(2_000_000_000L, zone))
    }
}
