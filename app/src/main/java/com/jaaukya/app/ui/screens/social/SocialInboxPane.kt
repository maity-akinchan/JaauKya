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
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun SocialRequestsPane(
    inviteRooms: List<SocialRoom>,
    onSelectInvite: (String) -> Unit,
) {
    if (inviteRooms.isEmpty()) {
        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
            Column(
                Modifier.fillMaxWidth().padding(vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(Icons.Rounded.MarkEmailRead, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(32.dp))
                Text("No requests or invites yet", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                Text("Trip invites and join requests will appear here.", fontSize = 12.sp, color = JaauKyaColors.Muted)
            }
        }
    } else {
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = JaauKyaColors.SurfaceWhite,
            modifier = Modifier.fillMaxWidth(),
        ) {
            LazyColumn(Modifier.fillMaxWidth()) {
                items(inviteRooms, key = { it.id }) { item ->
                    ChatBannerRow(
                        title = item.title,
                        subtitle = item.summary(),
                        seed = item.id,
                        kind = "invite",
                        trailingLabel = item.status.replaceFirstChar { it.uppercase() },
                        badge = item.requests.size.takeIf { it > 0 }?.toString()
                            ?: "New".takeIf { item.unread }
                            ?: if (item.status == "invited") "New" else null,
                        onClick = { onSelectInvite(item.id) },
                    )
                    HorizontalDivider(color = JaauKyaColors.Canvas, modifier = Modifier.padding(start = 76.dp))
                }
            }
        }
    }
}

@Composable
internal fun ColumnScope.SocialChatsListPane(
    rooms: List<SocialRoom>,
    trips: List<Trip>,
    hiddenRoomIds: Set<String>,
    inboxFilter: String,
    onFilterChange: (String) -> Unit,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    taggedTrip: Trip?,
    onOpenGuide: () -> Unit,
    onOpenTripChat: (Trip) -> Unit,
    onSelectRoom: (String) -> Unit,
    onToggleHideRoom: (String, Boolean) -> Unit,
) {
    var roomMenuId by remember { mutableStateOf<String?>(null) }
    val query = searchQuery.trim().lowercase()

    OutlinedTextField(
        value = searchQuery,
        onValueChange = onSearchQueryChange,
        placeholder = { Text("Search chats, trips, or SafarSaathi", fontSize = 13.sp) },
        leadingIcon = { Icon(Icons.Rounded.Search, null, tint = JaauKyaColors.Muted) },
        singleLine = true,
        shape = CircleShape,
        colors = OutlinedTextFieldDefaults.colors(
            unfocusedContainerColor = JaauKyaColors.SurfaceWhite,
            focusedContainerColor = JaauKyaColors.SurfaceWhite,
            unfocusedBorderColor = Color.Transparent,
            focusedBorderColor = JaauKyaColors.Coral,
        ),
        modifier = Modifier.fillMaxWidth(),
    )
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        DarkFilterPill("All", inboxFilter == "all", { onFilterChange("all") })
        DarkFilterPill("Direct", inboxFilter == "direct", { onFilterChange("direct") })
        DarkFilterPill("Groups", inboxFilter == "group", { onFilterChange("group") })
        DarkFilterPill("Trips (${trips.size})", inboxFilter == "trips", { onFilterChange("trips") })
        if (hiddenRoomIds.isNotEmpty() || inboxFilter == "hidden") {
            DarkFilterPill("Hidden", inboxFilter == "hidden", { onFilterChange("hidden") })
        }
    }

    val filteredTrips = if (inboxFilter == "all" || inboxFilter == "trips") {
        trips.filter { query.isBlank() || "${it.title} ${it.destination}".lowercase().contains(query) }
    } else emptyList()

    val visibleRooms = rooms.filter { item ->
        if (item.kind == "invite") return@filter false
        val isHidden = item.id in hiddenRoomIds
        val matchesFilter = when (inboxFilter) {
            "direct" -> item.kind == "direct"
            "group" -> item.kind == "group"
            "hidden" -> isHidden
            "trips" -> false
            else -> true
        }
        val matchesQuery = query.isBlank() || "${item.title} ${item.ownerName}".lowercase().contains(query)
        matchesFilter && matchesQuery && (inboxFilter == "hidden" || !isHidden)
    }

    val showGuide = inboxFilter == "all" && (query.isBlank() || "safarsaathi trip guide".contains(query))

    Surface(
        shape = RoundedCornerShape(26.dp),
        color = JaauKyaColors.SurfaceWhite,
        modifier = Modifier.weight(1f).fillMaxWidth(),
    ) {
        LazyColumn(Modifier.fillMaxSize()) {
            if (showGuide) {
                item(key = "__safarsaathi__") {
                    ChatBannerRow(
                        title = "SafarSaathi",
                        subtitle = taggedTrip?.let { "Active: #${it.title}" } ?: "Ask anything · type #trip to tag",
                        seed = "safarsaathi",
                        kind = "guide",
                        pinned = true,
                        trailingLabel = "Pinned",
                        onClick = onOpenGuide,
                    )
                    HorizontalDivider(color = JaauKyaColors.Canvas, modifier = Modifier.padding(start = 76.dp))
                }
            }

            items(filteredTrips, key = { "trip-${it.id}" }) { trip ->
                ChatBannerRow(
                    title = trip.title.ifBlank { trip.destination },
                    subtitle = "Trip chat · ${trip.destination.ifBlank { "Mention @SafarSaathi" }}",
                    seed = trip.id,
                    kind = "trip",
                    tripArt = trip.art,
                    trailingLabel = trip.dates.ifBlank { "Trip" },
                    onClick = { onOpenTripChat(trip) },
                )
                HorizontalDivider(color = JaauKyaColors.Canvas, modifier = Modifier.padding(start = 76.dp))
            }

            items(visibleRooms, key = { it.id }) { item ->
                Box {
                    ChatBannerRow(
                        title = item.title,
                        subtitle = item.summary(),
                        seed = item.id,
                        kind = item.kind,
                        avatarUrl = item.avatarUrl,
                        trailingLabel = if (item.kind == "group") "Group" else "DM",
                        badge = item.requests.size.takeIf { it > 0 }?.toString() ?: "New".takeIf { item.unread },
                        onClick = { onSelectRoom(item.id) },
                        trailingAction = {
                            IconButton(
                                onClick = { roomMenuId = item.id },
                                modifier = Modifier.size(30.dp),
                            ) {
                                Icon(Icons.Rounded.MoreHoriz, "Conversation options", tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                            }
                        },
                    )
                    DropdownMenu(
                        expanded = roomMenuId == item.id,
                        onDismissRequest = { roomMenuId = null },
                    ) {
                        DropdownMenuItem(
                            text = { Text(if (item.id in hiddenRoomIds) "Unhide chat" else "Hide chat") },
                            leadingIcon = {
                                Icon(
                                    if (item.id in hiddenRoomIds) Icons.Rounded.Visibility else Icons.Rounded.VisibilityOff,
                                    null,
                                )
                            },
                            onClick = {
                                roomMenuId = null
                                onToggleHideRoom(item.id, item.id !in hiddenRoomIds)
                            },
                        )
                    }
                }
                HorizontalDivider(color = JaauKyaColors.Canvas, modifier = Modifier.padding(start = 76.dp))
            }

            if (!showGuide && filteredTrips.isEmpty() && visibleRooms.isEmpty()) {
                item {
                    Column(
                        Modifier.fillMaxWidth().padding(vertical = 32.dp, horizontal = 20.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Rounded.Forum, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(30.dp))
                        Text("No matching chats", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                        Text("Try another filter or tap + to start a chat.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                    }
                }
            }
        }
    }
}
