package com.jaaukya.app

import com.jaaukya.app.network.AwsGatewayClient
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TripSafetyTest {
    private val json = AwsGatewayClient.createApiJson()

    @Test
    fun pinnedCoordinatesSurviveTripRoundTrip() {
        val plan = Plan(
            stay = "Hotel",
            places = listOf(PlaceAttachment(name = "Hotel", category = "stay", latitude = 32.24, longitude = 77.19)),
            itinerary = listOf(Stop(1, "10:00", "Museum", latitude = 32.25, longitude = 77.18)),
        )
        val trip = Trip(options = listOf(plan))
        val restored = json.decodeFromString<Trip>(json.encodeToString(trip))
        assertEquals(32.24, restored.plan.places.single().latitude!!, 0.000001)
        assertEquals(77.18, restored.plan.itinerary.single().longitude!!, 0.000001)
    }

    @Test
    fun nextWaypointOrderIsChronologicalAndIgnoresInvalidOrBackupPlaces() {
        val points = safetyWaypoints(Plan(
            itinerary = listOf(
                Stop(2, "11:00", "Later", latitude = 32.3, longitude = 77.3),
                Stop(1, "8:30", "Earlier", latitude = 32.1, longitude = 77.1),
                Stop(1, "9:00", "Not pinned"),
                Stop(1, "10:00", "Invalid", latitude = 100.0, longitude = 77.0),
            ),
            places = listOf(
                PlaceAttachment(name = "Backup", category = "backup_stay", latitude = 32.1, longitude = 77.1),
                PlaceAttachment(name = "Stay", latitude = 32.0, longitude = 77.0),
            )
        ))
        assertEquals(listOf("Earlier", "Later", "Stay"), points.map { it.title })
    }

    @Test
    fun locationSharingIsOffByDefaultAndCheckInDoesNotShareCoordinates() {
        val state = json.decodeFromString<TripSafetyState>("{}")
        assertFalse(state.sharing.enabled)
        assertFalse(state.sharing.shareWithMembers)
        assertTrue(state.sharing.guardianSubs.isEmpty())
        val payload = json.encodeToString(CheckInRequest("arrived", "Reached", guardianSubs = listOf("selected")))
        assertTrue(payload.contains("selected"))
        assertFalse(payload.contains("latitude"))
        assertFalse(payload.contains("longitude"))
    }
}
