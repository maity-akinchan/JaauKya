package com.jaaukya.app

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.*
import com.jaaukya.app.ui.DarkFilterPill
import com.jaaukya.app.ui.JaauKyaColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal enum class ChatAudience(val title: String) {
    GROUP("Trip chat"), TOGETHER("Ask together"), PRIVATE("Ask privately")
}

internal fun inviteChoices(circle: List<CircleContact>, self: String, members: List<TripChatMember>) =
    circle.mapNotNull { contact ->
        val sub = contact.contactSub?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        if (contact.ownerSub != self || sub == self || contact.role != "traveler" ||
            contact.relation != "friend" || contact.status != "active" || members.any { it.userSub == sub }
        ) return@mapNotNull null
        TripChatMember(sub, contact.displayName)
    }.distinctBy { it.userSub }

private val planningTopics = listOf("Chat", "Place", "Dates", "Budget", "Stay", "Travel", "Food", "Booking")

@Composable
internal fun TripChatScreen(
    trip: Trip, aws: AwsGatewayClient, circle: List<CircleContact>,
    userSub: String, language: String, onAccessLost: (Throwable) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var room by remember { mutableStateOf<TripChatRoom?>(null) }
    var mode by remember { mutableStateOf(ChatAudience.GROUP) }
    var topic by remember { mutableStateOf("Chat") }
    // Never persist private history or reuse a private draft in the group composer.
    val drafts = remember { mutableStateMapOf<ChatAudience, String>() }
    val privateLines = remember { mutableStateListOf<Pair<String, String>>() }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    var notice by remember { mutableStateOf("") }
    var unavailable by remember { mutableStateOf(false) }
    var manage by remember { mutableStateOf(false) }
    val focused = LocalWindowInfo.current.isWindowFocused

    fun denied(error: Throwable): Boolean {
        if (error !is ConsumerApiException) return false
        val code = error.statusCode
        if (code != 401 && code != 403 && code != 404) return false
        if (code == 404 && error.errorCode != "TRIP_NOT_FOUND") return false
        room = null
        drafts.clear()
        privateLines.clear()
        onAccessLost(error)
        return true
    }

    LaunchedEffect(focused, refresh, busy) {
        if (!focused || busy) return@LaunchedEffect
        while (true) {
            val result = aws.tripChat(trip.id)
            result.onSuccess { room = it; unavailable = false }
            val failure = result.exceptionOrNull()
            if (failure != null) {
                if (denied(failure)) return@LaunchedEffect
                unavailable = true
            }
            delay(15_000)
        }
    }

    fun send() {
        val target = mode
        val input = drafts[target].orEmpty().trim()
        if (busy || input.isBlank() || room == null) return
        busy = true
        notice = ""
        scope.launch {
            try {
                if (target == ChatAudience.PRIVATE) {
                    aws.askConcern(trip, input, language)
                        .onSuccess { answer ->
                            drafts.remove(target)
                            privateLines.add("You" to input)
                            privateLines.add("SafarSaathi" to answer.answerSummary)
                        }
                        .onFailure { if (!denied(it)) notice = "Couldn’t answer. Your question is still here." }
                } else {
                    val kind = if (target == ChatAudience.TOGETHER) "SafarSaathi" else topic
                    aws.postTripChat(trip.id, kind, input)
                        .onSuccess { sent ->
                            drafts.remove(target)
                            room?.let { room = it.copy(messages = (it.messages + sent).distinctBy { m -> m.id }.takeLast(60)) }
                        }
                        .onFailure { if (!denied(it)) notice = "Check the latest messages before trying again." }
                }
            } finally { busy = false }
        }
    }

    val current = room
    if (manage && current?.owner == true) {
        AccessDialog(current.members, inviteChoices(circle, userSub, current.members), { manage = false }) { person, add ->
            manage = false
            busy = true
            scope.launch {
                try {
                    aws.changeTripAccess(trip.id, person, add)
                        .onSuccess { notice = if (add) "Trip shared with ${person.name}." else "Access removed." }
                        .onFailure { if (!denied(it)) notice = "Couldn’t update trip access." }
                } finally { busy = false }
            }
        }
    }

    Column(Modifier.fillMaxSize().imePadding().padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ChatAudience.entries.forEach { option ->
                DarkFilterPill(option.title, mode == option, { if (!busy) { mode = option; notice = "" } })
            }
        }
        Text(
            when (mode) {
                ChatAudience.GROUP -> "All trip members can read this history. Keep personal details out."
                ChatAudience.TOGETHER -> "Your question and SafarSaathi’s answer will appear in the group."
                ChatAudience.PRIVATE -> "Only you see these replies. SafarSaathi uses this trip plan. Leaving Chat clears this conversation."
            },
            color = JaauKyaColors.Muted, fontSize = 12.sp,
        )
        if (unavailable) {
            TextButton(onClick = { refresh++ }, enabled = !busy) { Text("Couldn’t refresh. Try again") }
        } else if (current == null || busy) {
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }
        if (notice.isNotBlank()) Text(notice, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
        key(mode == ChatAudience.PRIVATE) {
            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(), reverseLayout = true,
                verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp),
            ) {
                if (mode == ChatAudience.PRIVATE) {
                    items(privateLines.asReversed()) { (name, body) -> MessageCard(name, body, name == "SafarSaathi") }
                } else {
                    items(current?.messages.orEmpty().asReversed(), key = { it.id }) { message ->
                        val assistant = message.topic == "Assistant"
                        val title = if (assistant) "SafarSaathi" else "${message.author} · ${message.topic}"
                        MessageCard(title, message.text, assistant)
                    }
                }
            }
        }
        if (mode == ChatAudience.GROUP) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                planningTopics.forEach { label ->
                    DarkFilterPill(label, topic == label, { if (!busy) topic = label })
                }
            }
        }
        key(mode) {
            OutlinedTextField(
                value = drafts[mode].orEmpty(), onValueChange = { drafts[mode] = it.take(600) },
                label = { Text(if (mode == ChatAudience.GROUP) "Message the group" else "Ask SafarSaathi") },
                enabled = !busy && current != null, maxLines = 3, modifier = Modifier.fillMaxWidth(),
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            if (current?.owner == true) {
                TextButton(onClick = { manage = true }, enabled = !busy) { Text("Trip access") }
            } else {
                TextButton(onClick = { refresh++ }, enabled = !busy) { Text("Refresh") }
            }
            Button(
                onClick = { send() },
                enabled = !busy && current != null && drafts[mode].orEmpty().isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = JaauKyaColors.Charcoal),
            ) { Text(if (mode == ChatAudience.PRIVATE) "Ask privately" else "Send to group") }
        }
    }
}

@Composable
private fun MessageCard(label: String, body: String, assistant: Boolean) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = if (assistant) JaauKyaColors.PastelCream else JaauKyaColors.SurfaceWhite,
    ) {
        Column(Modifier.fillMaxWidth().padding(12.dp)) {
            Text(label, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
            Text(body, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
        }
    }
}

@Composable
private fun AccessDialog(
    members: List<TripChatMember>, choices: List<TripChatMember>, dismiss: () -> Unit,
    changeAccess: (TripChatMember, Boolean) -> Unit,
) {
    var selected by remember { mutableStateOf<TripChatMember?>(null) }
    val person = selected
    val adding = person == null || members.none { it.userSub == person.userSub }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Trip access") },
        text = {
            if (person != null) {
                Text(if (adding) "Share the full trip and previous group messages with ${person.name}?"
                     else "Remove ${person.name} from this trip? Copies they already saved cannot be withdrawn.")
            } else {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    members.forEach { TextButton(onClick = { selected = it }) { Text("Remove ${it.name}") } }
                    choices.forEach { TextButton(onClick = { selected = it }) { Text("Add ${it.name}") } }
                    if (choices.isEmpty()) Text("To add someone, link a traveller as a friend in your circle.")
                }
            }
        },
        confirmButton = {
            if (person != null) {
                TextButton(onClick = { changeAccess(person, adding) }) { Text(if (adding) "Share trip" else "Remove access") }
            }
        },
        dismissButton = { TextButton(onClick = dismiss) { Text("Close") } },
    )
}
