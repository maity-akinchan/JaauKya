package com.jaaukya.app

import com.jaaukya.app.network.*
import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test

class SocialTest {
    private val json = AwsGatewayClient.createApiJson()

    @Test fun standaloneChatsHaveNoTripFields() {
        val direct = NewRoom("direct", "", listOf("jay"))
        assertTrue(direct.valid)
        assertEquals("""{"kind":"direct","title":"","memberSubs":["jay"]}""", json.encodeToString(direct))
        assertFalse(direct.copy(memberSubs = listOf("jay", "ana")).valid)
        assertFalse(direct.copy(kind = "group").valid)
        assertTrue(direct.copy(kind = "group", title = "Hikers").valid)
    }

    @Test fun invitationRequiresTripAndAvailableSpots() {
        val invite = NewRoom("invite", "Monsoon walk", listOf("jay"), "trip", 1)
        assertTrue(invite.valid)
        assertFalse(invite.copy(tripId = null).valid)
        assertFalse(invite.copy(slots = 0).valid)
        assertFalse(invite.copy(slots = 21).valid)
        assertFalse(invite.copy(memberSubs = emptyList()).valid)
    }

    @Test fun invitationAccessFollowsServerStatus() {
        val room = json.decodeFromString<SocialInbox>(
            """{"rooms":[{"id":"r","kind":"invite","title":"Walk","ownerSub":"a","ownerName":"Ana","status":"invited","slots":1}]}"""
        ).rooms.single()
        assertNull(room.tripId)
        assertTrue(room.canRequest)
        assertFalse(room.canChat)
        assertFalse(room.copy(slots = 0).canRequest)
        assertFalse(room.copy(status = "pending").canRequest)
        assertFalse(room.copy(status = "pending").canChat)
        assertTrue(room.copy(status = "joined").canChat)
        assertTrue(room.copy(status = "owner").canChat)
        assertFalse(room.copy(status = "unknown").canChat)
    }
}
