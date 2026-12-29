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
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun SocialScreen(
    isTraveler: Boolean = true,
    onOpenCircle: () -> Unit = {},
    onConversation: (Boolean) -> Unit = {},
    aws: AwsGatewayClient,
    self: String,
    circle: List<CircleContact>,
    trips: List<Trip>,
    onFailure: (Throwable) -> String,
    onClose: () -> Unit,
    onOpenTrip: (Trip) -> Unit,
    language: String,
    onUpdateTrip: (Trip) -> Unit,
    onConnected: () -> Unit = {},
    onInvite: (() -> Unit)? = null,
    onRedeem: ((String) -> Unit)? = null,
    onUpdateContact: ((String, String, Boolean) -> Unit)? = null,
    onRemoveCircleContact: ((String) -> Unit)? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var rooms by remember { mutableStateOf<List<SocialRoom>?>(null) }
    var selected by remember { mutableStateOf<String?>(null) }
    var selectedTripChat by remember { mutableStateOf<Trip?>(null) }
    var inboxFilter by rememberSaveable { mutableStateOf("all") }
    var connectSection by rememberSaveable(isTraveler) { mutableStateOf(if (isTraveler) "chats" else "people") }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var requestsOpen by remember { mutableStateOf(false) }

    val hiddenRoomsStore = remember(self) {
        context.getSharedPreferences("jaaukya_hidden_conversations", Context.MODE_PRIVATE)
    }
    var hiddenRoomIds by remember(self) {
        mutableStateOf(hiddenRoomsStore.getStringSet(self, emptySet()).orEmpty().toSet())
    }

    var guideOpen by remember { mutableStateOf(false) }
    var taggedTrip by remember { mutableStateOf<Trip?>(null) }
    var guideLang by rememberSaveable { mutableStateOf(language.ifBlank { "en-IN" }) }
    val guideTurns = remember {
        mutableStateListOf(
            GuideTurn(
                id = "welcome",
                fromUser = false,
                text = "Namaste! Ask me directly in voice or text. Say a trip name like “check my Manali trip” or tap Talk live for hands-free chat.",
            ),
        )
    }

    var creating by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }

    val room = rooms?.find { it.id == selected }
    var messages by remember(selected) { mutableStateOf(emptyList<SocialMessage>()) }
    val prefs = remember(self) { context.getSharedPreferences("chat-$self", Context.MODE_PRIVATE) }
    val themes = listOf("Mint", "Apricot", "Lavender", "Sky")
    val tones = listOf(JaauKyaColors.PastelMint, Color(0xFFFFE2CC), Color(0xFFE6DFFF), Color(0xFFD6EDFF))
    var theme by remember(selected) { mutableIntStateOf(prefs.getInt("tone-$selected", 0)) }
    var signals by remember(selected) { mutableStateOf(prefs.getBoolean("signals-$selected", true)) }
    var menu by remember(selected) { mutableStateOf(false) }
    var confirmBlock by remember(selected) { mutableStateOf(false) }
    var typingRevision by remember(selected) { mutableIntStateOf(0) }
    var typing by remember(selected) { mutableStateOf("") }
    var seen by remember(selected) { mutableStateOf("") }

    val focused = LocalWindowInfo.current.isWindowFocused
    val conversation = selected != null || guideOpen || selectedTripChat != null
    LaunchedEffect(conversation) { onConversation(conversation) }
    DisposableEffect(Unit) { onDispose { onConversation(false) } }

    val showingInbox = selected == null && selectedTripChat == null && !guideOpen && !creating && !requestsOpen
    val inviteRooms = remember(rooms) { rooms.orEmpty().filter { it.kind == "invite" } }
    val pendingCount = remember(inviteRooms) {
        inviteRooms.sumOf { it.requests.size + if (it.status == "invited") 1 else 0 }
    }

    fun hideRoom(id: String, hide: Boolean) {
        val updated = if (hide) hiddenRoomIds + id else hiddenRoomIds - id
        hiddenRoomIds = updated
        hiddenRoomsStore.edit().putStringSet(self, updated).apply()
    }

    fun back() {
        if (busy) return
        if (guideOpen) {
            guideOpen = false
            return
        }
        if (requestsOpen) {
            requestsOpen = false
            return
        }
        if (selectedTripChat != null) {
            selectedTripChat = null
            return
        }
        if (!creating && selected == null) return onClose()
        creating = false
        selected = null
        error = ""
    }
    BackHandler { back() }

    fun submit(task: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = ""
        scope.launch {
            try {
                task()
                refresh++
            } catch (e: ConsumerApiException) {
                error = onFailure(e)
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(isTraveler, focused, selected, selectedTripChat, creating, refresh, busy) {
        if (!isTraveler) {
            rooms = emptyList()
            return@LaunchedEffect
        }
        if (!focused || selectedTripChat != null || creating || busy) return@LaunchedEffect
        var rounds = 0
        while (true) {
            val inbox = if (selected != null && rounds++ % 5 != 0) rooms.orEmpty() else aws.socialRooms().getOrElse {
                error = onFailure(it)
                return@LaunchedEffect
            }
            rooms = inbox
            val active = inbox.find { it.id == selected }
            if (selected != null && active == null) {
                selected = null
                error = "This chat is no longer available."
                return@LaunchedEffect
            }
            if (active?.canChat == true) {
                val history = aws.socialMessages(active.id).getOrElse {
                    if ((it as? ConsumerApiException)?.statusCode in listOf(403, 404)) {
                        messages = emptyList()
                        selected = null
                    }
                    error = onFailure(it)
                    return@LaunchedEffect
                }
                messages = history.messages
                typingRevision++
                typing = history.typing.joinToString()
                seen = history.seen.joinToString()
            }
            delay(if (active == null) 15000L else 3000L)
        }
    }

    LaunchedEffect(typingRevision) {
        delay(6500)
        typing = ""
    }

    Column(
        Modifier.widthIn(max = 640.dp).fillMaxSize().imePadding().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Header Bar
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!showingInbox) CircleIconButton(Icons.Rounded.ArrowBackIosNew, "Back", ::back)
            when {
                guideOpen -> ChatDpAvatar("SafarSaathi", "safarsaathi", "guide", size = 38.dp)
                selectedTripChat != null -> ChatDpAvatar(
                    selectedTripChat!!.title.ifBlank { selectedTripChat!!.destination },
                    selectedTripChat!!.id,
                    "trip",
                    tripArt = selectedTripChat!!.art,
                    size = 38.dp,
                )
                room != null -> ChatDpAvatar(room.title, room.id, room.kind, avatarUrl = room.avatarUrl, size = 38.dp)
            }
            Text(
                when {
                    guideOpen -> "SafarSaathi"
                    requestsOpen -> "Requests & Invites"
                    selectedTripChat != null -> selectedTripChat?.title ?: "Trip chat"
                    room != null -> room.title
                    creating -> "New chat"
                    else -> "Connect"
                },
                Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.ExtraBold,
            )
            if (showingInbox && isTraveler) {
                Surface(
                    onClick = { requestsOpen = true; error = "" },
                    shape = CircleShape,
                    color = JaauKyaColors.SurfaceWhite,
                    shadowElevation = 1.dp,
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Icon(Icons.Rounded.MarkEmailUnread, null, modifier = Modifier.size(16.dp), tint = JaauKyaColors.Coral)
                        Text("Requests", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                        if (pendingCount > 0) {
                            Box(
                                modifier = Modifier.size(18.dp).clip(CircleShape).background(JaauKyaColors.Coral),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(pendingCount.toString(), fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                            }
                        }
                    }
                }
                CircleIconButton(
                    icon = Icons.Rounded.Add,
                    contentDescription = "New chat",
                    containerColor = JaauKyaColors.Charcoal,
                    iconTint = Color.White,
                    onClick = { creating = true; error = "" },
                )
            } else {
                if (room?.canChat == true) {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.Tune, "Chat settings") }
                        DropdownMenu(menu, { menu = false }) {
                            themes.forEachIndexed { index, label ->
                                DropdownMenuItem(
                                    text = { Text(if (theme == index) "✓ $label" else label) },
                                    onClick = {
                                        theme = index
                                        prefs.edit().putInt("tone-$selected", index).apply()
                                        menu = false
                                    },
                                )
                            }
                            DropdownMenuItem(
                                text = { Text(if (signals) "✓ Share typing & receipts" else "Share typing & receipts") },
                                onClick = {
                                    signals = !signals
                                    prefs.edit().putBoolean("signals-$selected", signals).apply()
                                },
                            )
                            if (room.peer != null) {
                                DropdownMenuItem(
                                    text = { Text("Block person") },
                                    onClick = { menu = false; confirmBlock = true },
                                )
                            }
                        }
                        if (confirmBlock && room.peer != null) {
                            AlertDialog(
                                onDismissRequest = { confirmBlock = false },
                                title = { Text("Block ${room.title}?") },
                                text = { Text("Removes you from each other’s Circle and stops direct messages. Shared groups and trips remain.") },
                                confirmButton = {
                                    TextButton(onClick = {
                                        confirmBlock = false
                                        scope.launch {
                                            aws.circleActivity("block", mapOf("peer" to room.peer)).onSuccess {
                                                selected = null
                                                refresh++
                                                onOpenCircle()
                                            }.onFailure { error = "Couldn’t block this account." }
                                        }
                                    }) { Text("Block") }
                                },
                                dismissButton = { TextButton(onClick = { confirmBlock = false }) { Text("Cancel") } },
                            )
                        }
                    }
                }
                CircleIconButton(Icons.Rounded.Refresh, "Refresh", {
                    error = ""
                    refresh++
                })
            }
        }

        if (busy || (rooms == null && error.isEmpty() && !creating && !guideOpen)) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        if (error.isNotEmpty()) Text(error, color = JaauKyaColors.StatusRed)

        when {
            guideOpen -> SocialSafarSaathiPane(
                aws = aws,
                trips = trips,
                guideTurns = guideTurns,
                taggedTrip = taggedTrip,
                onTaggedTripChange = { taggedTrip = it },
                guideLang = guideLang,
                onGuideLangChange = { guideLang = it },
            )
            selectedTripChat != null -> {
                selectedTripChat?.let { trip ->
                    Box(Modifier.weight(1f).fillMaxWidth()) {
                        TripChatScreen(
                            trip = trip,
                            aws = aws,
                            circle = circle,
                            userSub = self,
                            language = language,
                            onAccessLost = { failure ->
                                error = onFailure(failure)
                                selectedTripChat = null
                            },
                            onApplyPlan = onUpdateTrip,
                        )
                    }
                }
            }
            requestsOpen -> SocialRequestsPane(
                inviteRooms = inviteRooms,
                onSelectInvite = { id ->
                    requestsOpen = false
                    selected = id
                    error = ""
                },
            )
            creating -> NewSocialRoom(inviteChoices(circle, self, emptyList()), trips, busy) { params ->
                submit {
                    val created = aws.createSocialRoom(params).getOrThrow()
                    rooms = listOf(created) + rooms.orEmpty().filterNot { it.id == created.id }
                    selected = created.id
                    creating = false
                }
            }
            room == null -> {
                // Segmented Connect Switcher: Chats | People
                Surface(
                    shape = CircleShape,
                    color = JaauKyaColors.SurfaceWhite,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf("chats" to "Chats", "people" to "Friends & Circle (${circle.size})").forEach { (id, label) ->
                            val active = connectSection == id
                            Surface(
                                onClick = { connectSection = id },
                                shape = CircleShape,
                                color = if (active) JaauKyaColors.Charcoal else Color.Transparent,
                                modifier = Modifier.weight(1f),
                            ) {
                                Text(
                                    label,
                                    color = if (active) Color.White else JaauKyaColors.Muted,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(vertical = 10.dp, horizontal = 12.dp),
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }
                    }
                }

                if (connectSection == "people") {
                    SocialPeoplePane(
                        aws = aws,
                        circle = circle,
                        onConnected = onConnected,
                        onInvite = onInvite,
                        onRedeem = onRedeem,
                        onUpdateContact = onUpdateContact,
                        onRemoveCircleContact = onRemoveCircleContact,
                        onError = { error = it },
                    )
                } else {
                    SocialChatsListPane(
                        rooms = rooms.orEmpty(),
                        trips = trips,
                        hiddenRoomIds = hiddenRoomIds,
                        inboxFilter = inboxFilter,
                        onFilterChange = { inboxFilter = it },
                        searchQuery = searchQuery,
                        onSearchQueryChange = { searchQuery = it },
                        taggedTrip = taggedTrip,
                        onOpenGuide = { guideOpen = true; error = "" },
                        onOpenTripChat = { selectedTripChat = it },
                        onSelectRoom = { id -> selected = id; error = "" },
                        onToggleHideRoom = ::hideRoom,
                    )
                }
            }
            else -> SocialRoomPane(
                room = room,
                self = self,
                aws = aws,
                tone = tones[theme],
                signals = signals,
                focused = focused,
                busy = busy,
                onBusyChange = { busy = it },
                messages = messages,
                onMessagesChange = { messages = it },
                typing = typing,
                seen = seen,
                onError = { error = it },
                onFailure = onFailure,
                onRefresh = { refresh++ },
                onOpenTrip = onOpenTrip,
                onSubmit = ::submit,
            )
        }
    }
}
