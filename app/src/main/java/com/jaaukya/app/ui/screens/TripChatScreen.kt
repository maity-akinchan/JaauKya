package com.jaaukya.app.ui.screens

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.AltRoute
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

internal fun inviteChoices(circle: List<CircleContact>, self: String, members: List<TripChatMember>) =
    circle.mapNotNull { contact ->
        val sub = contact.contactSub?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        if (contact.ownerSub != self || sub == self || contact.role != "traveler" ||
            contact.relation != "friend" || contact.status != "active" || members.any { it.userSub == sub }
        ) return@mapNotNull null
        TripChatMember(sub, contact.displayName)
    }.distinctBy { it.userSub }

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
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var room by remember { mutableStateOf<TripChatRoom?>(null) }
    var draft by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    var notice by remember { mutableStateOf("") }
    var unavailable by remember { mutableStateOf(false) }
    var showAccessInline by remember { mutableStateOf(false) }
    var activeTool by remember { mutableStateOf("") } // "" | "menu" | "poll" | "stay" | "route" | "expense" | "map"

    // Inline tool composer state
    var toolTitle by remember { mutableStateOf("") }
    var toolDetail by remember { mutableStateOf("") }
    var toolAmount by remember { mutableStateOf("") }
    var toolTravelers by remember { mutableStateOf("2") }
    var toolUrl by remember { mutableStateOf("") }
    var toolIsBackup by remember { mutableStateOf(false) }
    var pollOpt1 by remember { mutableStateOf("") }
    var pollOpt2 by remember { mutableStateOf("") }

    // Voice note state
    var recorder by remember(trip.id) { mutableStateOf<MediaRecorder?>(null) }
    var recordingFile by remember(trip.id) { mutableStateOf<File?>(null) }
    var isRecording by remember(trip.id) { mutableStateOf(false) }

    val focused = LocalWindowInfo.current.isWindowFocused
    val tip = rememberRotatingChatTip("trip_${trip.id}")
    val existingTags = remember(room?.messages) {
        room?.messages.orEmpty()
            .flatMap { it.tags.ifEmpty { extractChatTags(it.text) } }
            .distinctBy { it.lowercase() }
    }

    fun denied(error: Throwable): Boolean {
        if (error !is ConsumerApiException) return false
        val code = error.statusCode
        if (code != 401 && code != 403 && code != 404) return false
        if (code == 404 && error.errorCode != "TRIP_NOT_FOUND") return false
        room = null
        draft = ""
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

    DisposableEffect(trip.id) {
        onDispose {
            runCatching { recorder?.stop() }
            runCatching { recorder?.release() }
            recordingFile?.delete()
        }
    }

    fun showSent(sent: List<TripChatMessage>) {
        if (sent.any { it.moderationStatus == "pending" }) notice = "In review · Your message is not visible to others yet."
        val visible = sent.filter { it.moderationStatus == "active" }
        room?.let { room = it.copy(messages = (it.messages + visible).distinctBy { m -> m.id }.takeLast(120)) }
    }

    fun send(
        toolPayload: ChatToolPayload? = null,
        customText: String? = null,
        mediaId: String? = null,
        mediaType: String? = null,
    ) {
        val input = (customText ?: draft).trim()
        if (busy || (input.isBlank() && mediaId == null && toolPayload == null) || room == null) return
        busy = true
        notice = ""
        val tags = extractChatTags(input).takeIf { it.isNotEmpty() }
        scope.launch {
            try {
                aws.postTripChat(
                    id = trip.id,
                    topic = "Chat",
                    text = input,
                    toolPayload = toolPayload,
                    tags = tags,
                    mediaId = mediaId,
                    mediaType = mediaType,
                )
                    .onSuccess { sent ->
                        if (toolPayload == null && mediaId == null) draft = ""
                        showSent(sent)
                    }
                    .onFailure { if (!denied(it)) notice = "Check the latest messages before trying again." }
            } finally {
                busy = false
            }
        }
    }

    suspend fun uploadTripAttachmentBytes(contentType: String, bytes: ByteArray, fileName: String) {
        require(bytes.isNotEmpty() && bytes.size <= MAX_SOCIAL_UPLOAD_BYTES) {
            "Choose a file smaller than 25 MB."
        }
        val media = aws.uploadMedia("trip", trip.id, contentType, bytes, fileName).getOrThrow()
        val kind = contentType.substringBefore('/')
        val text = draft.trim().ifBlank { if (kind == "audio") "Voice message" else "" }
        val sent = aws.postTripChat(
            id = trip.id,
            topic = "Chat",
            text = text,
            tags = extractChatTags(text).takeIf { it.isNotEmpty() },
            mediaId = media.mediaId,
            mediaType = kind,
        ).getOrThrow()
        draft = ""
        showSent(sent)
    }

    fun uploadUri(uri: Uri) {
        if (busy) return
        busy = true
        notice = ""
        activeTool = ""
        scope.launch {
            try {
                val (contentType, bytes) = prepareSocialAttachment(context, uri)
                uploadTripAttachmentBytes(contentType, bytes, uri.lastPathSegment ?: "attachment")
            } catch (e: Exception) {
                notice = e.message ?: "Couldn’t upload this attachment."
            } finally {
                busy = false
            }
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) uploadUri(uri)
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) uploadUri(uri)
    }

    fun startRecording() {
        if (busy || isRecording) return
        val file = File(context.cacheDir, "trip-voice-${newId()}.m4a")
        val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context)
        else @Suppress("DEPRECATION") MediaRecorder()
        try {
            rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            rec.setAudioSamplingRate(16_000)
            rec.setAudioEncodingBitRate(32_000)
            rec.setMaxDuration(60_000)
            rec.setOutputFile(file.absolutePath)
            rec.prepare()
            rec.start()
            recorder = rec
            recordingFile = file
            isRecording = true
            notice = "Recording voice note… tap stop to send."
        } catch (_: Exception) {
            runCatching { rec.release() }
            file.delete()
            notice = "Couldn’t start voice recording."
        }
    }

    fun stopAndSendRecording() {
        val rec = recorder ?: return
        val file = recordingFile ?: return
        recorder = null
        recordingFile = null
        isRecording = false
        busy = true
        notice = ""
        scope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { rec.stop() }
                    runCatching { rec.release() }
                    file.readBytes().also { file.delete() }
                }
                if (bytes.size > 256) {
                    uploadTripAttachmentBytes("audio/mp4", bytes, file.name)
                }
            } catch (e: Exception) {
                notice = e.message ?: "Couldn’t send voice note."
            } finally {
                busy = false
            }
        }
    }

    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startRecording() else notice = "Allow microphone access to send a voice note."
    }

    fun resetTool() {
        toolTitle = ""; toolDetail = ""; toolAmount = ""; toolTravelers = "2"
        toolUrl = ""; pollOpt1 = ""; pollOpt2 = ""; toolIsBackup = false; activeTool = ""
    }

    val current = room
    val mentionsGuide = remember(draft) { Regex("@safarsaathi\\b", RegexOption.IGNORE_CASE).containsMatchIn(draft) }

    Column(
        Modifier.fillMaxSize().imePadding().padding(horizontal = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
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
                }
            }
        }

        if (unavailable) {
            TextButton(onClick = { refresh++ }, enabled = !busy) { Text("Couldn’t refresh. Try again") }
        } else if (current == null || busy) {
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }
        if (notice.isNotBlank()) Text(notice, fontSize = 12.sp, color = JaauKyaColors.CoralDeep, fontWeight = FontWeight.SemiBold)

        // Small rotating tip above messages
        Text(
            text = tip,
            fontSize = 11.sp,
            color = JaauKyaColors.Muted,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
        )
        if (!current?.messages.isNullOrEmpty()) {
            GestureHintPill(
                storageKey = "trip_chat_hold_hint",
                text = "Hold any message to react, copy, or quote",
            )
        }

        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            reverseLayout = true,
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(vertical = 8.dp),
        ) {
            items(current?.messages.orEmpty().asReversed(), key = { it.id }) { message ->
                val assistant = message.topic == "Assistant"
                val title = if (assistant) "SafarSaathi" else message.author
                MessageCard(
                    label = title,
                    message = message,
                    assistant = assistant,
                    userSub = userSub,
                    aws = aws,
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
                    onReact = { reaction ->
                        scope.launch {
                            aws.reactTripMessage(trip.id, message.id, reaction)
                                .onSuccess { updated ->
                                    room?.let { r ->
                                        room = r.copy(messages = r.messages.map { if (it.id == updated.id) updated else it })
                                    }
                                }
                                .onFailure { notice = it.message ?: "Couldn’t update reaction." }
                        }
                    },
                    onQuote = { snippet ->
                        draft = "> ${snippet.take(80)}\n$draft"
                    },
                    onAskSaathi = { snippet ->
                        draft = "@SafarSaathi ${snippet.take(100)}"
                    },
                    onCopied = { notice = "Message copied to clipboard." },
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

        // + Tool Launcher Grid (ONLY visible when + is tapped)
        if (activeTool == "menu") {
            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 20.dp, padding = 10.dp) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    ToolShortcut(Icons.Rounded.Poll, "Poll") { activeTool = "poll" }
                    ToolShortcut(Icons.Rounded.Hotel, "Stay") { activeTool = "stay" }
                    ToolShortcut(Icons.AutoMirrored.Rounded.AltRoute, "Route") { activeTool = "route" }
                    ToolShortcut(Icons.Rounded.CurrencyRupee, "Expense") { activeTool = "expense" }
                    ToolShortcut(Icons.Rounded.LocationOn, "Map") { activeTool = "map" }
                }
                Spacer(Modifier.height(6.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DarkFilterPill("Photo", false, {
                        activeTool = ""
                        imagePicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    })
                    DarkFilterPill("Video", false, {
                        activeTool = ""
                        videoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly))
                    })
                    if (current?.owner == true) {
                        DarkFilterPill(if (showAccessInline) "Hide access" else "Members", showAccessInline, {
                            showAccessInline = !showAccessInline; activeTool = ""
                        })
                    }
                }
            }
        }

        if (activeTool == "map") {
            NearbyPins(trip, aws = aws) { pin ->
                send(toolPayload = ChatToolPayload(type = "map_location", label = pin.label.take(120),
                    mapUrl = googleMapsUrl(pin.coords)), customText = pin.label.take(120))
                resetTool()
            }
        }
        // Active Tool Composer Form
        if (activeTool.isNotBlank() && activeTool != "menu" && activeTool != "map") {
            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 20.dp, padding = 12.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        when (activeTool) {
                            "poll" -> "Create poll"
                            "stay" -> "Propose stay"
                            "route" -> "Propose route"
                            "expense" -> "Split expense"
                            else -> "Share map location"
                        },
                        fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = ::resetTool, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close tool", tint = JaauKyaColors.Muted)
                    }
                }
                OutlinedTextField(
                    value = toolTitle, onValueChange = { toolTitle = it.take(120) },
                    label = {
                        Text(
                            when (activeTool) {
                                "poll" -> "Poll question"
                                "stay" -> "Hotel or homestay name"
                                "route" -> "Bus / train / route name"
                                "expense" -> "Expense label"
                                else -> "Location label"
                            },
                        )
                    },
                    singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(6.dp))
                when (activeTool) {
                    "poll" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(pollOpt1, { pollOpt1 = it.take(60) }, label = { Text("Option 1") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f))
                        OutlinedTextField(pollOpt2, { pollOpt2 = it.take(60) }, label = { Text("Option 2") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f))
                    }
                    "expense" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(toolAmount, { toolAmount = it.filter { c -> c.isDigit() || c == '.' }.take(10) }, label = { Text("Total ₹") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f))
                        OutlinedTextField(toolTravelers, { toolTravelers = it.filter(Char::isDigit).take(2) }, label = { Text("People") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f))
                    }
                    "stay" -> OutlinedTextField(toolUrl, { toolUrl = it.take(260) }, label = { Text("Optional map URL (https://…)") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
                }
                if (activeTool != "poll") {
                    Spacer(Modifier.height(6.dp))
                    OutlinedTextField(toolDetail, { toolDetail = it.take(240) }, label = { Text("Short note (optional)") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
                }
                if (activeTool == "stay" || activeTool == "route") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Mark as Plan B backup", fontSize = 12.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.weight(1f))
                        Switch(checked = toolIsBackup, onCheckedChange = { toolIsBackup = it })
                    }
                }
                Spacer(Modifier.height(6.dp))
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
                                mapUrl = toolUrl.trim().takeIf { it.startsWith("https://") },
                                notes = toolDetail.trim(),
                            )
                            "route" -> ChatToolPayload(
                                type = "route_proposal",
                                role = if (toolIsBackup) "backup" else "primary",
                                mode = "Bus",
                                summary = title,
                                notes = toolDetail.trim(),
                            )
                            "expense" -> {
                                val totalRupees = toolAmount.toDoubleOrNull() ?: return@CoralPillButton
                                val people = (toolTravelers.toIntOrNull() ?: 1).coerceIn(1, 50)
                                ChatToolPayload(
                                    type = "expense_split",
                                    title = title,
                                    totalPaise = (totalRupees * 100).toLong(),
                                    travelers = people,
                                    notes = toolDetail.trim(),
                                )
                            }
                            else -> return@CoralPillButton
                        }
                        send(toolPayload = payload, customText = title)
                        resetTool()
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        // Dynamic #Tag autocomplete (ONLY visible while typing #...)
        TagAutocompleteStrip(
            draft = draft,
            existingTags = existingTags,
            onPickTag = { draft = it.take(600) },
        )

        // Composer Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            CircleIconButton(
                icon = if (activeTool.isNotBlank()) Icons.Rounded.Close else Icons.Rounded.Add,
                contentDescription = "Open planning tools",
                containerColor = if (activeTool.isNotBlank()) JaauKyaColors.Charcoal else JaauKyaColors.SurfaceWhite,
                iconTint = if (activeTool.isNotBlank()) Color.White else JaauKyaColors.Charcoal,
                onClick = { activeTool = if (activeTool.isNotBlank()) "" else "menu" },
            )
            CircleIconButton(
                icon = if (isRecording) Icons.Rounded.Stop else Icons.Rounded.Mic,
                contentDescription = if (isRecording) "Stop and send voice note" else "Record voice note",
                containerColor = if (isRecording) JaauKyaColors.StatusRed else JaauKyaColors.CoralSoft,
                iconTint = if (isRecording) Color.White else JaauKyaColors.CoralDeep,
                onClick = {
                    if (isRecording) stopAndSendRecording()
                    else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        startRecording()
                    } else {
                        micPermission.launch(Manifest.permission.RECORD_AUDIO)
                    }
                },
            )
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(600) },
                placeholder = { Text(if (isRecording) "Recording…" else "Message · #tag · @SafarSaathi") },
                enabled = !busy && !isRecording && current != null,
                singleLine = false,
                maxLines = 3,
                shape = RoundedCornerShape(22.dp),
                modifier = Modifier.weight(1f),
            )
            CircleIconButton(
                icon = Icons.AutoMirrored.Rounded.Send,
                contentDescription = if (mentionsGuide) "Ask SafarSaathi" else "Send",
                containerColor = JaauKyaColors.Coral,
                iconTint = Color.White,
                onClick = { send() },
            )
        }
    }
}

@Composable
private fun ToolShortcut(icon: ImageVector, label: String, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(icon, contentDescription = label, tint = JaauKyaColors.Coral, modifier = Modifier.size(20.dp))
        Text(label, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageCard(
    label: String,
    message: TripChatMessage,
    assistant: Boolean,
    userSub: String,
    aws: AwsGatewayClient,
    onVote: (String) -> Unit,
    onReact: (String) -> Unit,
    onQuote: ((String) -> Unit)? = null,
    onAskSaathi: ((String) -> Unit)? = null,
    onCopied: (() -> Unit)? = null,
    onApplyTool: ((ChatToolPayload) -> Unit)? = null,
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    var menuOpen by remember { mutableStateOf(false) }
    val toolPayload = message.toolPayload
    val tags = remember(message.tags, message.text) {
        message.tags.ifEmpty { extractChatTags(message.text) }
    }
    Box {
    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            listOf("up" to "👍", "down" to "👎", "heart" to "❤️", "celebrate" to "🎉").forEach { (key, emoji) ->
                TextButton(
                    onClick = { menuOpen = false; onReact(key) },
                    contentPadding = PaddingValues(4.dp),
                    modifier = Modifier.size(36.dp),
                ) {
                    Text(emoji, fontSize = 16.sp)
                }
            }
        }
        if (message.text.isNotBlank()) {
            DropdownMenuItem(
                text = { Text("Copy message", fontWeight = FontWeight.Bold) },
                leadingIcon = { Icon(Icons.Rounded.ContentCopy, null) },
                onClick = {
                    menuOpen = false
                    runCatching {
                        val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        cb.setPrimaryClip(ClipData.newPlainText("Jaau Kya message", message.text))
                        onCopied?.invoke()
                    }
                },
            )
            if (onQuote != null) {
                DropdownMenuItem(
                    text = { Text("Quote in reply", fontWeight = FontWeight.Bold) },
                    leadingIcon = { Icon(Icons.Rounded.FormatQuote, null) },
                    onClick = { menuOpen = false; onQuote(message.text) },
                )
            }
            if (onAskSaathi != null) {
                DropdownMenuItem(
                    text = { Text("Ask @SafarSaathi", fontWeight = FontWeight.Bold) },
                    leadingIcon = { Icon(Icons.Rounded.AutoAwesome, null, tint = JaauKyaColors.Coral) },
                    onClick = { menuOpen = false; onAskSaathi(message.text) },
                )
            }
        }
    }
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = if (assistant) JaauKyaColors.PastelCream else JaauKyaColors.SurfaceWhite,
        modifier = Modifier.combinedClickable(
            onClick = {},
            onLongClick = {
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                markAndroidHintSeen(context, "trip_chat_hold_hint")
                menuOpen = true
            },
        ),
    ) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(label, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
            if (toolPayload == null) {
                if (message.text.isNotBlank()) {
                    Text(message.text, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                }
                EmbeddedLinksPreview(message.text)
            } else {
                val badge = when (toolPayload.type) {
                    "poll" -> "Group Poll"
                    "stay_proposal" -> if (toolPayload.isBackup) "Plan B Stay" else "Stay Proposal"
                    "route_proposal" -> if (toolPayload.isBackup) "Backup Route" else "Route Proposal"
                    "expense_split" -> "Expense Split"
                    "map_location" -> "Map Location"
                    "check_assign" -> "Checklist Task"
                    else -> "Spot Suggestion"
                }
                StatusPill(badge, JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                val titleText = if (toolPayload.type == "expense_split" && toolPayload.totalPaise != null && (toolPayload.travelers ?: 0) > 0) {
                    val total = toolPayload.totalPaise / 100.0
                    val count = toolPayload.travelers ?: 1
                    "${toolPayload.displayTitle} · ₹${total.toInt()} ÷ $count = ₹${(total / count).toInt()} each"
                } else {
                    toolPayload.displayTitle
                }
                Text(titleText, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                toolPayload.notes?.takeIf { it.isNotBlank() }?.let { note ->
                    Text(note, fontSize = 13.sp, color = JaauKyaColors.Muted)
                }
                if (toolPayload.type == "map_location" && !toolPayload.mapUrl.isNullOrBlank()) {
                    CoralPillButton(
                        text = "Open map",
                        leadingIcon = Icons.Rounded.LocationOn,
                        soft = true,
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(toolPayload.mapUrl)))
                            }
                        },
                    )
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
                                .clickable { onVote(opt.id) }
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
            val mediaId = message.mediaId
            val mediaType = message.mediaType
            if (mediaId != null && mediaType != null) {
                SocialMessageAttachment(aws, mediaId, mediaType)
            }
            MessageTagsRow(tags)
            MessageReactionsBar(
                reactions = message.reactions,
                selfSub = userSub,
                onReact = onReact,
            )
        }
    }
    }
}
