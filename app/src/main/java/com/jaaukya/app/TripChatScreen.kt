package com.jaaukya.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.*
import com.jaaukya.app.ui.*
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
    trip: Trip,
    aws: AwsGatewayClient,
    circle: List<CircleContact>,
    userSub: String,
    language: String,
    onAccessLost: (Throwable) -> Unit,
    onApplyPlan: ((Trip) -> Unit)? = null,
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
    var showAccessInline by remember { mutableStateOf(false) }
    var activeTool by remember { mutableStateOf("") } // "" | "poll" | "stay" | "route"

    // Inline tool composer state
    var toolTitle by remember { mutableStateOf("") }
    var toolDetail by remember { mutableStateOf("") }
    var toolIsBackup by remember { mutableStateOf(false) }
    var pollOpt1 by remember { mutableStateOf("") }
    var pollOpt2 by remember { mutableStateOf("") }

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

    fun send(toolPayload: ChatToolPayload? = null, customText: String? = null) {
        val target = mode
        val input = (customText ?: drafts[target].orEmpty()).trim()
        if (busy || input.isBlank() || room == null) return
        busy = true
        notice = ""
        scope.launch {
            try {
                if (target == ChatAudience.PRIVATE && toolPayload == null) {
                    aws.askConcern(trip, input, language)
                        .onSuccess { answer ->
                            drafts.remove(target)
                            privateLines.add("You" to input)
                            privateLines.add("SafarSaathi" to answer.answerSummary)
                        }
                        .onFailure { if (!denied(it)) notice = "Couldn’t answer. Your question is still here." }
                } else {
                    val kind = if (target == ChatAudience.TOGETHER && toolPayload == null) "SafarSaathi" else topic
                    aws.postTripChat(trip.id, kind, input, toolPayload)
                        .onSuccess { sent ->
                            if (toolPayload == null) drafts.remove(target)
                            room?.let { room = it.copy(messages = (it.messages + sent).distinctBy { m -> m.id }.takeLast(60)) }
                        }
                        .onFailure { if (!denied(it)) notice = "Check the latest messages before trying again." }
                }
            } finally { busy = false }
        }
    }

    val current = room

    Column(Modifier.fillMaxSize().imePadding().padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ChatAudience.entries.forEach { option ->
                DarkFilterPill(option.title, mode == option, { if (!busy) { mode = option; notice = ""; activeTool = "" } })
            }
        }
        Text(
            when (mode) {
                ChatAudience.GROUP -> "Plan together with live polls, stay & route proposals. Keep personal details out."
                ChatAudience.TOGETHER -> "Your question and SafarSaathi’s answer will appear in the group."
                ChatAudience.PRIVATE -> "Only you see these replies. SafarSaathi uses this trip plan. Leaving Chat clears this conversation."
            },
            color = JaauKyaColors.Muted, fontSize = 12.sp,
        )

        // Inline Trip Access Card (replaces AccessDialog popup)
        if (showAccessInline && current?.owner == true) {
            val choices = inviteChoices(circle, userSub, current.members)
            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 20.dp, padding = 14.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Trip access", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f))
                    IconButton(onClick = { showAccessInline = false }, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close access", tint = JaauKyaColors.Muted)
                    }
                }
                if (current.members.isNotEmpty()) {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        current.members.forEach { member ->
                            CoralPillButton(
                                text = "Remove ${member.name}",
                                soft = true,
                                onClick = {
                                    busy = true
                                    scope.launch {
                                        aws.changeTripAccess(trip.id, member, false)
                                            .onSuccess { notice = "Access removed for ${member.name}."; refresh++ }
                                            .onFailure { if (!denied(it)) notice = "Couldn’t update trip access." }
                                        busy = false
                                    }
                                },
                            )
                        }
                    }
                }
                if (choices.isNotEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        choices.forEach { friend ->
                            CoralPillButton(
                                text = "+ Add ${friend.name}",
                                onClick = {
                                    busy = true
                                    scope.launch {
                                        aws.changeTripAccess(trip.id, friend, true)
                                            .onSuccess { notice = "Trip shared with ${friend.name}."; refresh++ }
                                            .onFailure { if (!denied(it)) notice = "Couldn’t update trip access." }
                                        busy = false
                                    }
                                },
                            )
                        }
                    }
                } else if (current.members.isEmpty()) {
                    Text("Link a traveller as a friend in your Profile circle to invite them.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
            }
        }

        if (unavailable) {
            TextButton(onClick = { refresh++ }, enabled = !busy) { Text("Couldn’t refresh. Try again") }
        } else if (current == null || busy) {
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }
        if (notice.isNotBlank()) Text(notice, fontSize = 12.sp, color = JaauKyaColors.CoralDeep, fontWeight = FontWeight.SemiBold)

        key(mode == ChatAudience.PRIVATE) {
            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(), reverseLayout = true,
                verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp),
            ) {
                if (mode == ChatAudience.PRIVATE) {
                    items(privateLines.asReversed()) { (name, body) ->
                        MessageCard(label = name, body = body, assistant = name == "SafarSaathi")
                    }
                } else {
                    items(current?.messages.orEmpty().asReversed(), key = { it.id }) { message ->
                        val assistant = message.topic == "Assistant"
                        val title = if (assistant) "SafarSaathi" else "${message.author} · ${message.topic}"
                        MessageCard(
                            label = title,
                            body = message.text,
                            assistant = assistant,
                            toolPayload = message.toolPayload,
                            userSub = userSub,
                            onVote = { optionId ->
                                scope.launch {
                                    aws.voteTripPoll(trip.id, message.id, optionId)
                                        .onSuccess { updated ->
                                            room?.let { r ->
                                                room = r.copy(messages = r.messages.map { if (it.id == updated.id) updated else it })
                                            }
                                        }
                                        .onFailure { notice = it.message ?: "Couldn’t record vote." }
                                }
                            },
                            onApplyTool = if (onApplyPlan != null) { payload ->
                                val titleText = payload.displayTitle
                                when (payload.type) {
                                    "stay_proposal" -> {
                                        val nextPlan = if (payload.isBackup) trip.plan.copy(backupStay = titleText) else trip.plan.copy(stay = titleText)
                                        onApplyPlan(trip.withPlan(nextPlan))
                                        notice = if (payload.isBackup) "Saved \"$titleText\" as Plan B stay." else "Updated stay to \"$titleText\"."
                                    }
                                    "route_proposal" -> {
                                        val nextPlan = if (payload.isBackup) trip.plan.copy(backupRoute = titleText) else trip.plan.copy(bus = titleText)
                                        onApplyPlan(trip.withPlan(nextPlan))
                                        notice = if (payload.isBackup) "Saved \"$titleText\" as Backup route." else "Updated return route to \"$titleText\"."
                                    }
                                    "check_assign" -> {
                                        onApplyPlan(trip.copy(tasks = trip.tasks + Task(titleText, payload.linkedItem ?: "Plan")))
                                        notice = "Added check: $titleText"
                                    }
                                }
                            } else null,
                        )
                    }
                }
            }
        }

        // Inline Planning Tools Drawer (no popup dialogs!)
        if (mode == ChatAudience.GROUP && activeTool.isNotBlank()) {
            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 20.dp, padding = 12.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        when (activeTool) {
                            "poll" -> "Create group poll"
                            "stay" -> "Propose a stay"
                            else -> "Propose a route"
                        },
                        fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = { activeTool = "" }, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close tool", tint = JaauKyaColors.Muted)
                    }
                }
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = toolTitle,
                    onValueChange = { toolTitle = it.take(120) },
                    label = {
                        Text(
                            when (activeTool) {
                                "poll" -> "Poll question (e.g. Which hotel?)"
                                "stay" -> "Hotel or homestay name"
                                else -> "Bus / train / route name"
                            },
                        )
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(6.dp))
                if (activeTool == "poll") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = pollOpt1,
                            onValueChange = { pollOpt1 = it.take(60) },
                            label = { Text("Option 1") },
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = pollOpt2,
                            onValueChange = { pollOpt2 = it.take(60) },
                            label = { Text("Option 2") },
                            singleLine = true,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.weight(1f),
                        )
                    }
                } else {
                    OutlinedTextField(
                        value = toolDetail,
                        onValueChange = { toolDetail = it.take(240) },
                        label = { Text("Short note (timing, quote, or why it fits)") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Mark as Plan B backup", fontSize = 12.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f))
                        Switch(checked = toolIsBackup, onCheckedChange = { toolIsBackup = it })
                    }
                }
                Spacer(Modifier.height(8.dp))
                CoralPillButton(
                    text = "Post to group",
                    onClick = {
                        val title = toolTitle.trim()
                        if (title.isBlank()) return@CoralPillButton
                        val payload = when (activeTool) {
                            "poll" -> {
                                val opts = listOf(pollOpt1.trim(), pollOpt2.trim()).filter { it.isNotBlank() }
                                if (opts.size < 2) return@CoralPillButton
                                ChatToolPayload(
                                    type = "poll",
                                    question = title,
                                    kind = "general",
                                    options = opts.mapIndexed { idx, lbl -> ChatPollOption("opt-${idx + 1}", lbl) },
                                )
                            }
                            "stay" -> ChatToolPayload(
                                type = "stay_proposal",
                                role = if (toolIsBackup) "backup" else "primary",
                                name = title,
                                city = "",
                                notes = toolDetail.trim(),
                            )
                            else -> ChatToolPayload(
                                type = "route_proposal",
                                role = if (toolIsBackup) "backup" else "primary",
                                mode = "Bus",
                                summary = title,
                                departure = "",
                                notes = toolDetail.trim(),
                            )
                        }
                        send(payload, title)
                        toolTitle = ""; toolDetail = ""; pollOpt1 = ""; pollOpt2 = ""; toolIsBackup = false; activeTool = ""
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        if (mode == ChatAudience.GROUP) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                DarkFilterPill("+ Poll", activeTool == "poll", { activeTool = if (activeTool == "poll") "" else "poll" })
                DarkFilterPill("+ Stay", activeTool == "stay", { activeTool = if (activeTool == "stay") "" else "stay" })
                DarkFilterPill("+ Route", activeTool == "route", { activeTool = if (activeTool == "route") "" else "route" })
                planningTopics.forEach { label ->
                    DarkFilterPill(label, topic == label && activeTool.isBlank(), { if (!busy) { topic = label; activeTool = "" } })
                }
            }
        }
        key(mode) {
            OutlinedTextField(
                value = drafts[mode].orEmpty(), onValueChange = { drafts[mode] = it.take(600) },
                label = { Text(if (mode == ChatAudience.GROUP) "Message the group" else "Ask SafarSaathi") },
                enabled = !busy && current != null, maxLines = 3, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            if (current?.owner == true) {
                TextButton(onClick = { showAccessInline = !showAccessInline }, enabled = !busy) {
                    Text(if (showAccessInline) "Hide access" else "Trip access")
                }
            } else {
                TextButton(onClick = { refresh++ }, enabled = !busy) { Text("Refresh") }
            }
            CoralPillButton(
                text = if (mode == ChatAudience.PRIVATE) "Ask privately" else "Send",
                onClick = { send() },
            )
        }
    }
}

@Composable
private fun MessageCard(
    label: String,
    body: String,
    assistant: Boolean,
    toolPayload: ChatToolPayload? = null,
    userSub: String = "",
    onVote: ((String) -> Unit)? = null,
    onApplyTool: ((ChatToolPayload) -> Unit)? = null,
) {
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = if (assistant) JaauKyaColors.PastelCream else JaauKyaColors.SurfaceWhite,
    ) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(label, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
            if (toolPayload == null) {
                Text(body, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
            } else {
                val badge = when (toolPayload.type) {
                    "poll" -> "Group Poll"
                    "stay_proposal" -> if (toolPayload.isBackup) "Plan B Stay" else "Stay Proposal"
                    "route_proposal" -> if (toolPayload.isBackup) "Backup Route" else "Route Proposal"
                    "check_assign" -> "Checklist Task"
                    else -> "Spot Suggestion"
                }
                StatusPill(badge, JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                Text(toolPayload.displayTitle, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                toolPayload.notes?.takeIf { it.isNotBlank() }?.let { note ->
                    Text(note, fontSize = 13.sp, color = JaauKyaColors.Muted)
                }
                if (toolPayload.type == "poll" && toolPayload.options.isNotEmpty()) {
                    val totalVotes = toolPayload.options.sumOf { it.votes.size }.coerceAtLeast(1)
                    toolPayload.options.forEach { opt ->
                        val voted = userSub.isNotBlank() && opt.votes.contains(userSub)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (voted) JaauKyaColors.CoralSoft else JaauKyaColors.Canvas)
                                .clickable { onVote?.invoke(opt.id) }
                                .padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(opt.label, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f))
                            Text(
                                "${opt.votes.size} (${(opt.votes.size * 100) / totalVotes}%)",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (voted) JaauKyaColors.CoralDeep else JaauKyaColors.Muted,
                            )
                        }
                    }
                } else if (onApplyTool != null && toolPayload.type in setOf("stay_proposal", "route_proposal", "check_assign")) {
                    CoralPillButton(
                        text = if (toolPayload.isBackup) "Save as Plan B" else "Apply to trip plan",
                        soft = true,
                        onClick = { onApplyTool(toolPayload) },
                    )
                }
            }
        }
    }
}
