package com.jaaukya.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jaaukya.app.network.*
import com.jaaukya.app.ui.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun SocialScreen(
    aws: AwsGatewayClient,
    self: String,
    circle: List<CircleContact>,
    trips: List<Trip>,
    onFailure: (Throwable) -> String,
    onClose: () -> Unit,
    onOpenTrip: (Trip) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var rooms by remember { mutableStateOf<List<SocialRoom>?>(null) }
    var selected by remember { mutableStateOf<String?>(null) }
    var guideOpen by remember { mutableStateOf(false) }
    var taggedTrip by remember { mutableStateOf<Trip?>(null) }
    var guideDraft by remember { mutableStateOf("") }
    var guideBusy by remember { mutableStateOf(false) }
    val guideTurns = remember {
        mutableStateListOf(
            Triple("welcome", false, "Namaste! Message me directly anytime. Type #trip to choose a trip to talk about."),
        )
    }
    var creating by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    val room = rooms?.find { it.id == selected }
    var messages by remember(selected) { mutableStateOf(emptyList<SocialMessage>()) }
    var draft by remember(selected) { mutableStateOf("") }
    val focused = LocalWindowInfo.current.isWindowFocused

    fun back() {
        if (busy) return
        if (guideOpen) {
            guideOpen = false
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

    LaunchedEffect(focused, selected, creating, refresh, busy) {
        if (!focused || creating || busy) return@LaunchedEffect
        while (true) {
            val inbox = aws.socialRooms().getOrElse {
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
                messages = aws.socialMessages(active.id).getOrElse {
                    if ((it as? ConsumerApiException)?.statusCode in listOf(403, 404)) messages = emptyList()
                    error = onFailure(it)
                    return@LaunchedEffect
                }
            }
            delay(if (active == null) 15000L else 6000L)
        }
    }

    Column(
        Modifier.widthIn(max = 640.dp).fillMaxSize().imePadding().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CircleIconButton(Icons.Rounded.ArrowBackIosNew, "Back", ::back)
            Text(
                when {
                    guideOpen -> "SafarSaathi"
                    room != null -> room.title
                    creating -> "New chat"
                    else -> "Chats & invites"
                },
                Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.titleLarge,
            )
            if (!creating && !guideOpen) CircleIconButton(Icons.Rounded.Refresh, "Refresh", {
                error = ""
                refresh++
            })
        }
        if (busy || (rooms == null && error.isEmpty() && !creating && !guideOpen)) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (error.isNotEmpty()) Text(error, color = JaauKyaColors.StatusRed)
        when {
            guideOpen -> {
                fun sendGuide(raw: String) {
                    val text = raw.trim()
                    if (text.isBlank() || guideBusy) return
                    guideDraft = ""
                    guideTurns.add(Triple(newId(), true, text))
                    val wantsPicker = Regex("^#trip\\b", RegexOption.IGNORE_CASE).containsMatchIn(text) ||
                        (taggedTrip == null && Regex("#trip\\b", RegexOption.IGNORE_CASE).containsMatchIn(text))
                    val activeTrip = taggedTrip
                    if (wantsPicker || activeTrip == null) {
                        guideTurns.add(
                            Triple(
                                "pick-${newId()}",
                                false,
                                if (trips.isNotEmpty()) "Which trip would you like to talk about? Tap one below."
                                else "Create or open a trip first, then tag #trip here.",
                            ),
                        )
                        return
                    }
                    guideBusy = true
                    val cleaned = text.replace(Regex("#trip\\b", RegexOption.IGNORE_CASE), "").trim().ifBlank { text }
                    scope.launch {
                        aws.askConcern(activeTrip, cleaned, "en-IN")
                            .onSuccess { ans -> guideTurns.add(Triple(newId(), false, ans.answerSummary)) }
                            .onFailure {
                                val fallback = matchConcernLocally(activeTrip, cleaned, "en-IN")
                                guideTurns.add(Triple(newId(), false, fallback.answerSummary))
                            }
                        guideBusy = false
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val currentTag = taggedTrip
                    if (currentTag != null) {
                        DarkFilterPill("#${currentTag.title} ×", true, { taggedTrip = null })
                    } else {
                        DarkFilterPill("#trip · Select trip", false, { sendGuide("#trip") })
                    }
                    trips.forEach { t ->
                        if (t.id != currentTag?.id) {
                            DarkFilterPill("#${t.title}", false, {
                                taggedTrip = t
                                guideTurns.add(Triple(newId(), false, "Got it — we're talking about ${t.title}. What would you like to check?"))
                            })
                        }
                    }
                }
                if (guideBusy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
                LazyColumn(
                    Modifier.weight(1f).fillMaxWidth(),
                    reverseLayout = true,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(guideTurns.asReversed(), key = { it.first }) { (_, fromUser, body) ->
                        Panel(containerColor = if (fromUser) JaauKyaColors.PastelMint else JaauKyaColors.SurfaceWhite) {
                            Text(if (fromUser) "You" else "SafarSaathi", style = MaterialTheme.typography.labelLarge)
                            Text(body)
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        guideDraft, { if (it.length <= 600) guideDraft = it }, Modifier.weight(1f),
                        enabled = !guideBusy,
                        placeholder = { Text(taggedTrip?.let { "Ask about ${it.title}…" } ?: "Type #trip to choose a trip…") },
                        maxLines = 3,
                    )
                    IconButton(
                        onClick = { sendGuide(guideDraft) },
                        enabled = !guideBusy && guideDraft.isNotBlank(),
                    ) { Icon(Icons.AutoMirrored.Rounded.Send, "Send") }
                }
            }
            creating -> NewSocialRoom(inviteChoices(circle, self, emptyList()), trips, busy) { params ->
                submit {
                    val created = aws.createSocialRoom(params).getOrThrow()
                    rooms = listOf(created) + rooms.orEmpty().filterNot { it.id == created.id }
                    selected = created.id
                    creating = false
                }
            }
            room == null -> {
                // Pinned SafarSaathi DM at the very top of DMs
                Panel(containerColor = JaauKyaColors.PastelCream, onClick = { guideOpen = true; error = "" }) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = JaauKyaColors.CoralDeep)
                        Column(Modifier.weight(1f)) {
                            Text("SafarSaathi · Pinned", style = MaterialTheme.typography.titleMedium)
                            Text("Direct chat · type #trip to tag a trip", color = JaauKyaColors.Muted)
                        }
                    }
                }
                Button(onClick = { creating = true; error = "" }, modifier = Modifier.fillMaxWidth()) {
                    Text("New chat, group or trip invite")
                }
                if (rooms?.isEmpty() == true) Text("Start a conversation with a friend or invite your circle on a trip.")
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(rooms.orEmpty(), key = { it.id }) { item ->
                        Panel(onClick = { selected = item.id; error = "" }) {
                            Text(item.title, style = MaterialTheme.typography.titleMedium)
                            Text(item.summary(), color = JaauKyaColors.Muted)
                        }
                    }
                }
            }
            else -> {
                fun act(action: SocialAction) = submit {
                    aws.socialAction(room.id, action).getOrThrow()
                    if (action.action == "message") draft = ""
                }
                if (room.kind == "invite") {
                    Text(room.summary())
                    if (room.canRequest) {
                        Button(onClick = { act(SocialAction("request")) }, enabled = !busy) { Text("Request to join") }
                    }
                    if (room.canChat && room.tripId != null) {
                        OutlinedButton(onClick = {
                            submit { onOpenTrip(aws.fetchTrip(room.tripId).getOrThrow()) }
                        }, enabled = !busy) { Text("Open trip") }
                    }
                }
                if (room.canChat) {
                    LazyColumn(
                        Modifier.weight(1f).fillMaxWidth(), reverseLayout = true,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(messages.asReversed(), key = { it.id }) { message ->
                            val mine = message.authorSub == self
                            Panel(containerColor = if (mine) JaauKyaColors.PastelMint else JaauKyaColors.SurfaceWhite) {
                                Text(if (mine) "You" else message.authorName, style = MaterialTheme.typography.labelLarge)
                                Text(message.text)
                            }
                        }
                    }
                    if (room.status == "owner" && room.requests.isNotEmpty()) {
                        Text("Join requests (${room.requests.size})", style = MaterialTheme.typography.titleMedium)
                        LazyColumn(Modifier.heightIn(max = 150.dp)) {
                            items(room.requests, key = { it.sub }) { request ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(request.name, Modifier.weight(1f))
                                    TextButton(onClick = { act(SocialAction("decline", sub = request.sub)) }, enabled = !busy) {
                                        Text("Decline")
                                    }
                                    Button(onClick = { act(SocialAction("accept", sub = request.sub)) }, enabled = !busy && room.slots > 0) {
                                        Text("Approve")
                                    }
                                }
                            }
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            draft, { if (it.length <= 1000) draft = it }, Modifier.weight(1f),
                            enabled = !busy, placeholder = { Text("Message") }, maxLines = 4,
                        )
                        IconButton(onClick = { act(SocialAction("message", text = draft.trim())) },
                            enabled = !busy && draft.isNotBlank()) { Icon(Icons.AutoMirrored.Rounded.Send, "Send") }
                    }
                }
            }
        }
    }
}

private fun SocialRoom.summary() = when (kind) {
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
private fun NewSocialRoom(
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
            OutlinedTextField(title, { if (it.length <= 80) title = it }, Modifier.fillMaxWidth(),
                label = { Text(if (invite) "Invite title" else "Group name") }, singleLine = true)
        }
        if (invite) {
            Text("Friends see the title and available spots. Approving a request gives them access to your trip.")
            OutlinedTextField(slots, { if (it.length <= 2 && it.all(Char::isDigit)) slots = it },
                label = { Text("Open spots (1–20)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            Text("Choose a trip you own", style = MaterialTheme.typography.titleMedium)
            if (trips.isEmpty()) Text("Create a trip first to invite friends.")
            trips.forEach { trip ->
                Row(Modifier.fillMaxWidth().clickable { tripId = trip.id }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(tripId == trip.id, onClick = { tripId = trip.id })
                    Text(trip.title.ifBlank { trip.destination })
                }
            }
        }
        Text(if (kind == "direct") "Choose a friend" else "Choose friends (${selected.size}/20)",
            style = MaterialTheme.typography.titleMedium)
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
