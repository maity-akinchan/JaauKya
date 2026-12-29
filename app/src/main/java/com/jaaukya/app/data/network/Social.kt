package com.jaaukya.app.data.network

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import kotlinx.serialization.Serializable

@Serializable
internal data class JoinRequest(val sub: String, val name: String)

@Serializable
internal data class SocialRoom(
    val id: String,
    val title: String,
    val kind: String,
    val ownerSub: String,
    val ownerName: String,
    val status: String,
    val slots: Int = 0,
    val tripId: String? = null,
    val unread: Boolean = false,
    val peer: String? = null,
    val avatarUrl: String? = null,
    val requests: List<JoinRequest> = emptyList(),
) {
    val canChat get() = status == "joined" || status == "owner"
    val canRequest get() = kind == "invite" && status == "invited" && slots > 0
}

@Serializable
internal data class SocialMessage(
    val id: String,
    val text: String,
    val authorSub: String,
    val authorName: String,
    val createdAt: String,
    val tags: List<String> = emptyList(),
    val mediaId: String? = null,
    val mediaType: String? = null,
    val viewOnce: Boolean = false,
    val viewedBy: List<String> = emptyList(),
    val reactions: Map<String, List<String>> = emptyMap(),
)

@Serializable
internal data class NewRoom(
    val kind: String,
    val title: String,
    val memberSubs: List<String>,
    val tripId: String? = null,
    val slots: Int? = null,
) {
    val valid get() = memberSubs.size in 1..20 && memberSubs.distinct().size == memberSubs.size &&
        when (kind) {
            "direct" -> memberSubs.size == 1
            "group" -> title.trim().length in 1..80
            "invite" -> title.trim().length in 1..80 && !tripId.isNullOrBlank() && (slots ?: 0) in 1..20
            else -> false
        }
}

@Serializable
internal data class SocialAction(
    val action: String,
    val active: Boolean? = null,
    val text: String? = null,
    val tags: List<String>? = null,
    val mediaId: String? = null,
    val mediaType: String? = null,
    val viewOnce: Boolean? = null,
    val sub: String? = null,
    val messageId: String? = null,
    val reaction: String? = null,
)

@Serializable
internal data class SocialInbox(val rooms: List<SocialRoom>)

@Serializable
internal data class CreatedRoom(val room: SocialRoom)

@Serializable
internal data class SocialHistory(val messages: List<SocialMessage>, val typing: List<String> = emptyList(), val seen: List<String> = emptyList())

@Serializable
internal data class SocialActionResponse(val ok: Boolean = true, val message: SocialMessage? = null)
