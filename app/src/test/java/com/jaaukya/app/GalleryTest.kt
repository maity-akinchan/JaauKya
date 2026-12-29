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
import kotlinx.serialization.encodeToString
import org.junit.Assert.*
import org.junit.Test

class GalleryTest {
    private val json = AwsGatewayClient.createApiJson()

    @Test fun activeLinkedFriendsAreUniqueAndExcludeFamily() {
        val friend = CircleContact(displayName = "Ravi", contactSub = "r")
        val options = linkedGalleryFriends(listOf(
            friend, friend.copy(displayName = "R"), friend.copy(contactSub = null),
            friend.copy(contactSub = "p", relation = "parent"),
            friend.copy(contactSub = "i", status = "invited"),
        ))
        assertEquals(listOf(friend), options)
    }

    @Test fun readsPersonalizedAlbumAndTripExcerpt() {
        val page = json.decodeFromString<GalleryPage>("""{
            "threads":[{"regionCode":"IN-GA","title":"Sunset","body":"Sunset","liked":true,
            "albumId":"album","visibility":"close_friends","taggedNames":["Ravi"],
            "tripSummary":{"destination":"Goa","nights":2,"stops":[{"day":2,"title":"Fort"}]}}],
            "nextCursor":"second"
        }""")
        val post = page.threads.single()
        assertTrue(post.liked)
        assertEquals("album", post.albumId)
        assertEquals("Fort", post.tripSummary?.stops?.single()?.title)
        assertEquals("second", page.nextCursor)
        assertEquals("close_friends", post.visibility)
    }

    @Test fun tagsDoNotSetAudience() {
        val draft = CreateThreadRequest(regionCode = "IN-GA", title = "Sunset", body = "Sunset",
            visibility = "private", taggedSubs = listOf("r"))
        val request = json.encodeToString(draft)
        assertFalse(request.contains("audienceSubs"))
        assertTrue(request.contains("private"))
        assertTrue(request.contains("taggedSubs"))
    }
}
