package com.jaaukya.app.ui.components

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.net.URI

internal val CHAT_TAG_SUGGESTIONS = listOf(
    "Stay", "Travel", "Food", "Budget", "Dates", "Place", "Booking", "Safety", "PlanB",
)

internal val CHAT_TIPS = listOf(
    "Tip: Type # to add tags like #Stay, #Travel, #Food, or your own custom tag.",
    "Tip: Tap + to drop a poll, stay, route, expense split, map location, or attachment.",
    "Tip: Tap the mic to record a voice note straight into the chat.",
    "Tip: Paste a YouTube or Google Maps link to show a rich preview card.",
    "Tip: Mention @SafarSaathi in a trip chat to ask the guide a grounded question.",
    "Tip: Tap thumbs up or down on any message to quickly align with the group.",
)

internal fun extractChatTags(text: String): List<String> {
    val found = mutableListOf<String>()
    val seen = mutableSetOf<String>()
    val pattern = Regex("(^|\\s)#([A-Za-z][A-Za-z0-9_-]{0,23})")
    for (m in pattern.findAll(text)) {
        val tag = m.groupValues[2]
        val key = tag.lowercase()
        if (seen.add(key)) found.add(tag)
        if (found.size >= 8) break
    }
    return found
}

internal fun activeHashQuery(draft: String): String? {
    val match = Regex("(?:^|\\s)#([A-Za-z0-9_-]{0,24})$").find(draft)
    return match?.groupValues?.get(1)
}

@Composable
internal fun rememberRotatingChatTip(scopeKey: String): String {
    val context = LocalContext.current
    return remember(scopeKey) {
        val prefs = context.getSharedPreferences("jaaukya_chat_tips", Context.MODE_PRIVATE)
        val key = "tip_idx_$scopeKey"
        val next = (prefs.getInt(key, -1) + 1) % CHAT_TIPS.size
        prefs.edit().putInt(key, next).apply()
        CHAT_TIPS[next]
    }
}

internal data class EmbeddedChatLink(
    val kind: String, // "youtube" | "map" | "link"
    val url: String,
    val label: String,
    val videoId: String? = null,
    val thumbnailUrl: String? = null,
)

private fun extractYouTubeId(uri: URI): String? {
    val host = uri.host?.lowercase()?.removePrefix("www.") ?: return null
    val path = uri.path ?: ""
    if (host == "youtu.be") {
        val id = path.split('/').firstOrNull { it.isNotBlank() } ?: return null
        return if (Regex("^[A-Za-z0-9_-]{6,20}$").matches(id)) id else null
    }
    if (host == "youtube.com" || host == "m.youtube.com") {
        if (path == "/watch") {
            val q = uri.query ?: return null
            val v = q.split('&').firstOrNull { it.startsWith("v=") }?.substringAfter("v=") ?: return null
            return if (Regex("^[A-Za-z0-9_-]{6,20}$").matches(v)) v else null
        }
        val m = Regex("^/(?:shorts|embed|live)/([A-Za-z0-9_-]{6,20})").find(path)
        return m?.groupValues?.get(1)
    }
    return null
}

private fun isMapHost(uri: URI): Boolean {
    val host = uri.host?.lowercase()?.removePrefix("www.") ?: return false
    val path = uri.path ?: ""
    if (host == "maps.app.goo.gl" || host == "maps.google.com" || host == "openstreetmap.org") return true
    if ((host == "google.com" || host == "google.co.in") && path.startsWith("/maps")) return true
    return host == "goo.gl" && path.startsWith("/maps")
}

internal fun parseEmbeddedLinks(text: String): List<EmbeddedChatLink> {
    val matches = Regex("https://[^\\s<>()]+", RegexOption.IGNORE_CASE).findAll(text)
    val seen = mutableSetOf<String>()
    val result = mutableListOf<EmbeddedChatLink>()
    for (match in matches) {
        val cleaned = match.value.trimEnd('.', ',', '!', '?', ';', ':', '\'', '"')
        if (!seen.add(cleaned)) continue
        val uri = runCatching { URI(cleaned) }.getOrNull() ?: continue
        if (!uri.scheme.equals("https", ignoreCase = true)) continue
        val videoId = extractYouTubeId(uri)
        when {
            videoId != null -> result.add(
                EmbeddedChatLink(
                    kind = "youtube",
                    url = cleaned,
                    label = "YouTube video",
                    videoId = videoId,
                    thumbnailUrl = "https://img.youtube.com/vi/$videoId/hqdefault.jpg",
                )
            )
            isMapHost(uri) -> {
                val queryLabel = uri.query?.split('&')
                    ?.firstOrNull { it.startsWith("q=") || it.startsWith("query=") }
                    ?.substringAfter('=')
                    ?.let { Uri.decode(it).replace('+', ' ') }
                    ?.take(60)
                    ?.takeIf { it.isNotBlank() }
                result.add(EmbeddedChatLink(kind = "map", url = cleaned, label = queryLabel ?: "Map location"))
            }
            else -> {
                val label = uri.host?.removePrefix("www.") ?: cleaned
                result.add(EmbeddedChatLink(kind = "link", url = cleaned, label = label))
            }
        }
        if (result.size >= 3) break
    }
    return result
}

@Composable
internal fun TagAutocompleteStrip(
    draft: String,
    existingTags: List<String>,
    onPickTag: (String) -> Unit,
) {
    val query = activeHashQuery(draft) ?: return
    val qLower = query.lowercase()
    val pool = (CHAT_TAG_SUGGESTIONS + existingTags).distinctBy { it.lowercase() }
    val matches = pool.filter { qLower.isEmpty() || it.lowercase().contains(qLower) }.take(7)
    val canCreate = query.length >= 2 && pool.none { it.equals(query, ignoreCase = true) }

    fun insert(tag: String) {
        val replaced = draft.replace(Regex("(^|\\s)#[A-Za-z0-9_-]{0,24}$"), "$1#$tag ")
        onPickTag(replaced)
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = JaauKyaColors.SurfaceWhite,
        border = BorderStroke(1.dp, JaauKyaColors.Divider),
        shadowElevation = 2.dp,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 10.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            matches.forEach { tag ->
                Surface(
                    onClick = { insert(tag) },
                    shape = CircleShape,
                    color = JaauKyaColors.PastelSky,
                ) {
                    Text(
                        "#$tag",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Charcoal,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
            if (canCreate) {
                Surface(
                    onClick = { insert(query) },
                    shape = CircleShape,
                    color = JaauKyaColors.CoralSoft,
                ) {
                    Text(
                        "+ Add #$query",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.CoralDeep,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
        }
    }
}

@Composable
internal fun MessageTagsRow(tags: List<String>) {
    if (tags.isEmpty()) return
    Row(
        modifier = Modifier.padding(top = 4.dp).horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        tags.forEach { tag ->
            Surface(shape = CircleShape, color = JaauKyaColors.PastelSky) {
                Text(
                    "#$tag",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    color = JaauKyaColors.Charcoal,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
        }
    }
}

@Composable
internal fun EmbeddedLinksPreview(text: String) {
    val context = LocalContext.current
    val links = remember(text) { parseEmbeddedLinks(text) }
    if (links.isEmpty()) return
    Column(
        modifier = Modifier.padding(top = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        links.forEach { link ->
            when (link.kind) {
                "youtube" -> {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = JaauKyaColors.SurfaceWhite,
                        border = BorderStroke(1.dp, JaauKyaColors.Divider),
                        modifier = Modifier.fillMaxWidth().clickable {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.url))) }
                        },
                    ) {
                        Column {
                            Box(Modifier.fillMaxWidth().height(140.dp).background(JaauKyaColors.Charcoal)) {
                                if (link.thumbnailUrl != null) {
                                    AsyncLocalOrRemoteImage(
                                        pathOrUrl = link.thumbnailUrl,
                                        contentDescription = "YouTube video thumbnail",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize(),
                                    )
                                }
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.Center)
                                        .size(44.dp)
                                        .clip(CircleShape)
                                        .background(JaauKyaColors.Coral),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(Icons.Rounded.PlayArrow, null, tint = Color.White, modifier = Modifier.size(28.dp))
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text("YouTube video", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                Icon(Icons.Rounded.OpenInNew, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(14.dp))
                            }
                        }
                    }
                }
                "map" -> {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = JaauKyaColors.PastelSky,
                        modifier = Modifier.fillMaxWidth().clickable {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.url))) }
                        },
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Box(
                                modifier = Modifier.size(32.dp).clip(CircleShape).background(JaauKyaColors.Charcoal),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Rounded.LocationOn, null, tint = Color.White, modifier = Modifier.size(18.dp))
                            }
                            Column(Modifier.weight(1f)) {
                                Text(link.label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("Open map location", fontSize = 11.sp, color = JaauKyaColors.Muted)
                            }
                            Icon(Icons.Rounded.OpenInNew, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(14.dp))
                        }
                    }
                }
                else -> {
                    Surface(
                        shape = CircleShape,
                        color = JaauKyaColors.SurfaceWhite,
                        border = BorderStroke(1.dp, JaauKyaColors.Divider),
                        modifier = Modifier.clickable {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.url))) }
                        },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Rounded.Link, null, tint = JaauKyaColors.Charcoal, modifier = Modifier.size(13.dp))
                            Text(link.label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun MessageReactionsBar(
    reactions: Map<String, List<String>>,
    selfSub: String,
    onReact: (String) -> Unit,
) {
    var moreOpen by remember { mutableStateOf(false) }
    val upUsers = reactions["up"].orEmpty()
    val downUsers = reactions["down"].orEmpty()
    val upActive = selfSub in upUsers
    val downActive = selfSub in downUsers

    Row(
        modifier = Modifier.padding(top = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ReactionChip(
            icon = { Icon(Icons.Rounded.ThumbUp, "Thumbs up", tint = if (upActive) JaauKyaColors.StatusGreen else JaauKyaColors.Muted, modifier = Modifier.size(13.dp)) },
            count = upUsers.size,
            active = upActive,
            activeBg = JaauKyaColors.PastelMint,
            onClick = { onReact("up") },
        )
        ReactionChip(
            icon = { Icon(Icons.Rounded.ThumbDown, "Thumbs down", tint = if (downActive) JaauKyaColors.CoralDeep else JaauKyaColors.Muted, modifier = Modifier.size(13.dp)) },
            count = downUsers.size,
            active = downActive,
            activeBg = JaauKyaColors.CoralSoft,
            onClick = { onReact("down") },
        )
        listOf("heart" to "❤️", "celebrate" to "🎉").forEach { (key, emoji) ->
            val users = reactions[key].orEmpty()
            val active = selfSub in users
            if (moreOpen || users.isNotEmpty()) {
                ReactionChip(
                    icon = { Text(emoji, fontSize = 11.sp) },
                    count = users.size,
                    active = active,
                    activeBg = JaauKyaColors.PastelMint,
                    onClick = {
                        onReact(key)
                        moreOpen = false
                    },
                )
            }
        }
        Surface(
            onClick = { moreOpen = !moreOpen },
            shape = CircleShape,
            color = JaauKyaColors.SurfaceWhite,
            border = BorderStroke(1.dp, JaauKyaColors.Divider),
        ) {
            Box(Modifier.size(22.dp), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Add, "More reactions", tint = JaauKyaColors.Muted, modifier = Modifier.size(13.dp))
            }
        }
    }
}

@Composable
private fun ReactionChip(
    icon: @Composable () -> Unit,
    count: Int,
    active: Boolean,
    activeBg: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (active) activeBg else JaauKyaColors.SurfaceWhite,
        border = BorderStroke(1.dp, if (active) Color.Transparent else JaauKyaColors.Divider),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            icon()
            if (count > 0) {
                Text("$count", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            }
        }
    }
}
