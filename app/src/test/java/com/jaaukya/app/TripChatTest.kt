package com.jaaukya.app

import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.TripChatMember
import com.jaaukya.app.network.TripChatRoom
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TripChatTest {
    @Test fun roomWithoutExplicitOwnershipCannotManageAccess() {
        val room = AwsGatewayClient.createApiJson().decodeFromString<TripChatRoom>(
            """{"messages":[{"id":"1","text":"Morning train?","topic":"Travel","sentAt":"2026-01-01T00:00:00Z","author":"Jay"}]}"""
        )
        assertFalse(room.owner)
        assertTrue(room.members.isEmpty())
        assertEquals("Travel", room.messages.single().topic)
    }

    @Test fun offersOnlyLinkedFriendsOfCurrentTraveller() {
        val friend = CircleContact(ownerSub = "me", contactSub = "jay", displayName = "Jay", createdAt = "today")
        val list = listOf(
            friend, friend.copy(connectionId = "copy"), friend.copy(contactSub = null),
            friend.copy(contactSub = "me"), friend.copy(contactSub = "existing"),
            friend.copy(contactSub = "mum", relation = "parent"), friend.copy(contactSub = "dad", role = "parent"),
            friend.copy(contactSub = "pending", status = "invited"),
            friend.copy(contactSub = "someone", ownerSub = "unrelated"),
        )
        assertEquals(
            listOf(TripChatMember("jay", "Jay")),
            inviteChoices(list, "me", listOf(TripChatMember("existing", "Existing"))),
        )
    }
}
