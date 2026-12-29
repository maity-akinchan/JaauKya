package com.jaaukya.app.ui.screens.social

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

internal fun SocialRoom.summary() = when (kind) {
    "invite" -> {
        val label = when (status) {
            "owner" -> "${requests.size} requests"
            "joined" -> "Joined"
            "pending" -> "Awaiting approval"
            else -> "Trip invite"
        }
        "$ownerName · $slots spots left · $label"
    }
    "group" -> "Group · Started by $ownerName"
    else -> "Direct message"
}

@Composable
internal fun NewSocialRoom(
    friends: List<TripChatMember>,
    trips: List<Trip>,
    busy: Boolean,
    create: (NewRoom) -> Unit,
) {
    var kind by remember { mutableStateOf("direct") }
    var title by remember(kind) { mutableStateOf("") }
    var selected by remember(kind) { mutableStateOf(emptySet<String>()) }
    var tripId by remember { mutableStateOf<String?>(null) }
    var slots by remember { mutableStateOf("1") }
    val invite = kind == "invite"
    val params = NewRoom(kind, title.trim(), selected.toList(), tripId.takeIf { invite }, slots.toIntOrNull()?.takeIf { invite })

    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("direct" to "Direct", "group" to "Group", "invite" to "Trip invite").forEach { (id, label) ->
                FilterChip(selected = kind == id, onClick = { kind = id }, enabled = !busy, label = { Text(label) })
            }
        }
        if (kind != "direct") {
            OutlinedTextField(
                title,
                { if (it.length <= 80) title = it },
                Modifier.fillMaxWidth(),
                label = { Text(if (invite) "Invite title" else "Group name") },
                singleLine = true,
            )
        }
        if (invite) {
            Text("Friends see the title and available spots. Approving a request gives them access to your trip.")
            OutlinedTextField(
                slots,
                { if (it.length <= 2 && it.all(Char::isDigit)) slots = it },
                label = { Text("Open spots (1–20)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
            Text("Choose a trip you own", style = MaterialTheme.typography.titleMedium)
            if (trips.isEmpty()) Text("Create a trip first to invite friends.")
            trips.forEach { trip ->
                Row(Modifier.fillMaxWidth().clickable { tripId = trip.id }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(tripId == trip.id, onClick = { tripId = trip.id })
                    Text(trip.title.ifBlank { trip.destination })
                }
            }
        }
        Text(
            if (kind == "direct") "Choose a friend" else "Choose friends (${selected.size}/20)",
            style = MaterialTheme.typography.titleMedium,
        )
        if (friends.isEmpty()) Text("Add a linked traveler friend to your circle in Profile to get started.")
        friends.forEach { friend ->
            val sub = friend.userSub
            fun toggle() {
                selected = when {
                    sub in selected -> selected - sub
                    kind == "direct" -> setOf(sub)
                    selected.size < 20 -> selected + sub
                    else -> selected
                }
            }
            Row(Modifier.fillMaxWidth().clickable { toggle() }, verticalAlignment = Alignment.CenterVertically) {
                Checkbox(sub in selected, onCheckedChange = { toggle() })
                Text(friend.name)
            }
        }
        Button(onClick = { create(params) }, enabled = params.valid && !busy, modifier = Modifier.fillMaxWidth()) {
            Text(if (invite) "Send trip invite" else "Start chat")
        }
    }
}

private val avatarPalettes = listOf(
    Color(0xFFDCEBE9) to Color(0xFF123F42),
    Color(0xFFFCE0CE) to Color(0xFFA54820),
    Color(0xFFE3E7F7) to Color(0xFF2D3B7A),
    Color(0xFFF9E7BE) to Color(0xFF7A5610),
    Color(0xFFE6F2E8) to Color(0xFF1F5E3B),
    Color(0xFFF3DFEA) to Color(0xFF7B2854),
    Color(0xFFDFECF7) to Color(0xFF1E4F73),
    Color(0xFFECE5F6) to Color(0xFF4C2F78),
)

@Composable
internal fun ChatDpAvatar(
    label: String,
    seed: String,
    kind: String,
    tripArt: Int = 0,
    avatarUrl: String? = null,
    size: Dp = 48.dp,
) {
    if (kind == "direct" && avatarUrl?.startsWith("https://") == true) {
        GalleryPhoto(
            avatarUrl,
            label,
            Modifier.size(size).clip(CircleShape),
            thumbnail = true,
        )
        return
    }
    when (kind) {
        "guide" -> Box(
            modifier = Modifier
                .size(size)
                .clip(CircleShape)
                .background(JaauKyaColors.Coral),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = Color.White, modifier = Modifier.size(size * 0.46f))
        }
        "trip" -> Image(
            painter = painterResource(art(tripArt)),
            contentDescription = label,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(size).clip(CircleShape),
        )
        else -> {
            val (bg, fg) = avatarPalettes[abs(seed.hashCode()) % avatarPalettes.size]
            val initials = label.trim().split(Regex("\\s+")).filter { it.isNotBlank() }.let { parts ->
                when (parts.size) {
                    0 -> "•"
                    1 -> parts[0].take(2).uppercase()
                    else -> "${parts[0].first()}${parts[1].first()}".uppercase()
                }
            }
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(bg),
                contentAlignment = Alignment.Center,
            ) {
                when (kind) {
                    "group" -> Icon(Icons.Rounded.Groups, contentDescription = null, tint = fg, modifier = Modifier.size(size * 0.5f))
                    "invite" -> Icon(Icons.Rounded.ConfirmationNumber, contentDescription = null, tint = fg, modifier = Modifier.size(size * 0.46f))
                    else -> Text(initials, color = fg, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                }
            }
        }
    }
}

@Composable
internal fun ChatBannerRow(
    title: String,
    subtitle: String,
    seed: String,
    kind: String,
    tripArt: Int = 0,
    avatarUrl: String? = null,
    pinned: Boolean = false,
    trailingLabel: String = "",
    badge: String? = null,
    onClick: () -> Unit,
    trailingAction: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        ChatDpAvatar(title, seed, kind, tripArt = tripArt, avatarUrl = avatarUrl, size = 48.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = title,
                    modifier = Modifier.weight(1f),
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    color = JaauKyaColors.Charcoal,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (pinned) {
                    Icon(Icons.Rounded.PushPin, contentDescription = "Pinned", tint = JaauKyaColors.Coral, modifier = Modifier.size(14.dp))
                }
                if (trailingLabel.isNotBlank()) {
                    Text(
                        text = trailingLabel,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = JaauKyaColors.Muted,
                        maxLines = 1,
                    )
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = subtitle,
                    modifier = Modifier.weight(1f),
                    fontSize = 12.sp,
                    color = JaauKyaColors.Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!badge.isNullOrBlank()) {
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(JaauKyaColors.Coral)
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(badge, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                    }
                }
                if (trailingAction != null) trailingAction()
            }
        }
    }
}
