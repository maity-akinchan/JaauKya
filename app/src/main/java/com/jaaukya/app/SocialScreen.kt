package com.jaaukya.app

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.*
import com.jaaukya.app.ui.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException

private data class GuideTurn(
    val id: String,
    val fromUser: Boolean,
    val text: String,
    val analysis: ConcernAnalysis? = null,
)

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
    var connectSection by rememberSaveable(isTraveler) { mutableStateOf(if (isTraveler) "chats" else "people") } // "chats" | "people"
    var peopleCategory by rememberSaveable { mutableStateOf("All") }
    var inviteCode by rememberSaveable { mutableStateOf("") }
    var blockVersion by remember { mutableIntStateOf(0) }
    var blockingPeer by remember { mutableStateOf<String?>(null) }
    var removingContact by remember { mutableStateOf<CircleContact?>(null) }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var requestsOpen by remember { mutableStateOf(false) }
    var roomMenuId by remember { mutableStateOf<String?>(null) }
    val hiddenRoomsStore = remember(self) {
        context.getSharedPreferences("jaaukya_hidden_conversations", Context.MODE_PRIVATE)
    }
    var hiddenRoomIds by remember(self) {
        mutableStateOf(hiddenRoomsStore.getStringSet(self, emptySet()).orEmpty().toSet())
    }
    var guideOpen by remember { mutableStateOf(false) }
    var taggedTrip by remember { mutableStateOf<Trip?>(null) }
    var showTripPicker by rememberSaveable { mutableStateOf(false) }
    var tripSearch by rememberSaveable { mutableStateOf("") }
    var pendingTripQuestion by rememberSaveable { mutableStateOf("") }
    var guideLang by rememberSaveable { mutableStateOf(language.ifBlank { "en-IN" }) }
    var guideDraft by remember { mutableStateOf("") }
    var guideBusy by remember { mutableStateOf(false) }
    var guideNotice by remember { mutableStateOf("") }
    var guideJob by remember { mutableStateOf<Job?>(null) }
    val guideTurns = remember {
        mutableStateListOf(
            GuideTurn(
                id = "welcome",
                fromUser = false,
                text = "Namaste! Ask me directly in voice or text. Say a trip name like “check my Manali trip” or tap Talk live for hands-free chat.",
            ),
        )
    }

    fun cancelGuideJob() {
        guideJob?.cancel()
        guideJob = null
        guideBusy = false
    }

    lateinit var sendGuideVoice: (String) -> Unit
    val guideVoice = rememberHandsFreeVoiceAgent(
        language = guideLang,
        onFinalUtterance = { spoken -> sendGuideVoice(spoken) },
        onInterimTranscript = { interim -> guideDraft = interim },
        onInterrupt = ::cancelGuideJob,
        onNotice = { guideNotice = it },
    )
    val guideHandsFree by guideVoice.handsFree
    val guideVoiceOn by guideVoice.voiceEnabled
    val guideListening by guideVoice.listening
    val guideSpeaking by guideVoice.isSpeaking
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
    var lastPulse by remember(selected) { mutableLongStateOf(0L) }
    var draft by remember(selected) { mutableStateOf("") }
    var recorder by remember(room?.id) { mutableStateOf<MediaRecorder?>(null) }
    var recordingFile by remember(room?.id) { mutableStateOf<File?>(null) }
    var isRecording by remember(room?.id) { mutableStateOf(false) }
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
        roomMenuId = null
    }

    fun back() {
        if (busy) return
        if (guideOpen) {
            guideVoice.interruptNow(false)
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

    suspend fun uploadAttachmentBytes(target: SocialRoom, contentType: String, bytes: ByteArray, fileName: String) {
        require(bytes.isNotEmpty() && bytes.size <= MAX_SOCIAL_UPLOAD_BYTES) {
            "Choose a file smaller than 25 MB."
        }
        val media = aws.presignMedia("social", target.id, contentType, bytes.size, fileName).getOrThrow()
        aws.uploadPhotoBytes(media.uploadUrl, contentType, bytes).getOrThrow()
        aws.socialAction(
            target.id,
            SocialAction(
                action = "message",
                text = draft.trim(),
                mediaId = media.mediaId,
                mediaType = contentType.substringBefore('/'),
            ),
        ).getOrThrow()
        draft = ""
    }

    fun uploadAttachment(uri: Uri, target: SocialRoom) {
        if (busy) return
        busy = true
        error = ""
        scope.launch {
            try {
                val (contentType, bytes) = prepareSocialAttachment(context, uri)
                uploadAttachmentBytes(target, contentType, bytes, uri.lastPathSegment ?: "attachment")
                refresh++
            } catch (e: ConsumerApiException) {
                error = onFailure(e)
            } catch (e: Exception) {
                error = e.message ?: "Couldn’t prepare this attachment. Try another file."
            } finally {
                busy = false
            }
        }
    }

    fun startVoiceRecording() {
        val target = room ?: return
        if (busy || isRecording) return
        val file = File(context.cacheDir, "voice-${newId()}.m4a")
        val activeRecorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }
        try {
            activeRecorder.setAudioSource(MediaRecorder.AudioSource.MIC)
            activeRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            activeRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            activeRecorder.setOutputFile(file.absolutePath)
            activeRecorder.prepare()
            activeRecorder.start()
            recorder = activeRecorder
            recordingFile = file
            isRecording = true
            error = ""
        } catch (e: Exception) {
            activeRecorder.release()
            file.delete()
            error = e.message ?: "Couldn’t start voice recording."
        }
    }

    fun finishVoiceRecording(target: SocialRoom) {
        val activeRecorder = recorder ?: return
        val file = recordingFile
        recorder = null
        isRecording = false
        try {
            activeRecorder.stop()
        } catch (e: RuntimeException) {
            file?.delete()
            error = "Voice recording was too short. Try again."
            activeRecorder.release()
            recordingFile = null
            return
        }
        activeRecorder.release()
        recordingFile = null
        if (file == null || busy) {
            file?.delete()
            return
        }
        busy = true
        error = ""
        scope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) {
                    file.inputStream().use(::readBoundedSocialMedia)
                }
                uploadAttachmentBytes(target, "audio/mp4", bytes, file.name)
                refresh++
            } catch (e: ConsumerApiException) {
                error = onFailure(e)
            } catch (e: Exception) {
                error = e.message ?: "Couldn’t send this voice message."
            } finally {
                busy = false
                file.delete()
            }
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        val target = room
        if (uri != null && target?.canChat == true) uploadAttachment(uri, target)
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        val target = room
        if (uri != null && target?.canChat == true) uploadAttachment(uri, target)
    }
    val microphonePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startVoiceRecording() else error = "Allow microphone access to record a voice message."
    }
    DisposableEffect(room?.id) {
        onDispose {
            recorder?.let { active ->
                runCatching { active.stop() }
                active.release()
            }
            recordingFile?.delete()
        }
    }
    LaunchedEffect(isRecording, room?.id) {
        if (isRecording) {
            delay(MAX_VOICE_MESSAGE_MILLIS.toLong())
            room?.let(::finishVoiceRecording)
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
                    if ((it as? ConsumerApiException)?.statusCode in listOf(403, 404)) { messages = emptyList(); selected = null }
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

    Column(
        Modifier.widthIn(max = 640.dp).fillMaxSize().imePadding().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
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
                Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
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
                                modifier = Modifier
                                    .size(18.dp)
                                    .clip(CircleShape)
                                    .background(JaauKyaColors.Coral),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    pendingCount.toString(),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    color = Color.White,
                                )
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
                if (room?.canChat == true) Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.Tune, "Chat settings") }
                    DropdownMenu(menu, { menu = false }) {
                        themes.forEachIndexed { index, label ->
                            DropdownMenuItem(text = { Text(if (theme == index) "✓ $label" else label) }, onClick = {
                                theme = index
                                prefs.edit().putInt("tone-$selected", index).apply()
                                menu = false
                            })
                        }
                        DropdownMenuItem(text = { Text(if (signals) "✓ Share typing & receipts" else "Share typing & receipts") }, onClick = {
                            signals = !signals
                            prefs.edit().putBoolean("signals-$selected", signals).apply()
                        })
                        if (room.peer != null) DropdownMenuItem(text = { Text("Block person") }, onClick = { menu = false; confirmBlock = true })
                    }
                    if (confirmBlock && room.peer != null) AlertDialog(onDismissRequest = { confirmBlock = false },
                        title = { Text("Block ${room.title}?") },
                        text = { Text("Removes you from each other’s Circle and stops direct messages. Shared groups and trips remain.") },
                        confirmButton = { TextButton(onClick = {
                            confirmBlock = false
                            scope.launch {
                                aws.circleActivity("block", mapOf("peer" to room.peer)).onSuccess {
                                    selected = null
                                    refresh++
                                    onOpenCircle()
                                }.onFailure { error = "Couldn’t block this account." }
                            }
                        }) { Text("Block") } },
                        dismissButton = { TextButton(onClick = { confirmBlock = false }) { Text("Cancel") } })
                }
                CircleIconButton(Icons.Rounded.Refresh, "Refresh", {
                    error = ""
                    refresh++
                })
            }
        }
        if (busy || (rooms == null && error.isEmpty() && !creating && !guideOpen)) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (error.isNotEmpty()) Text(error, color = JaauKyaColors.StatusRed)
        when {
            guideOpen -> {
                fun sendGuide(raw: String) {
                    val text = raw.trim()
                    if (text.isBlank()) return
                    cancelGuideJob()
                    guideDraft = ""
                    guideNotice = ""
                    guideTurns.add(GuideTurn(newId(), true, text))

                    val matched = matchTripsFromUtterance(text, trips, taggedTrip?.id)
                    var activeTrip = taggedTrip
                    var questionToAsk = text.replace(Regex("#trip\\b", RegexOption.IGNORE_CASE), "").trim().ifBlank { text }

                    when (matched) {
                        is TripMatchResult.ListTrips -> {
                            showTripPicker = true
                            val names = trips.take(4).joinToString(", ") { it.title }
                            val reply = if (trips.isNotEmpty()) {
                                "You have ${trips.size} trip${if (trips.size == 1) "" else "s"}: $names. Which one would you like to talk about?"
                            } else {
                                "You don't have any trips available yet. Create or open a trip first, then ask me here."
                            }
                            guideTurns.add(GuideTurn("pick-${newId()}", false, reply))
                            guideVoice.speak(reply, guideLang)
                            return
                        }
                        is TripMatchResult.Ambiguous -> {
                            showTripPicker = true
                            val names = matched.matches.joinToString(" or ") { it.title }
                            val reply = "I found more than one match: $names. Which trip did you mean?"
                            guideTurns.add(GuideTurn("amb-${newId()}", false, reply))
                            guideVoice.speak(reply, guideLang)
                            return
                        }
                        is TripMatchResult.SelectTrip -> {
                            activeTrip = matched.trip
                            taggedTrip = matched.trip
                            if (matched.question.isBlank()) {
                                val reply = "Switched to ${matched.trip.title}. What would you like to check or plan?"
                                guideTurns.add(GuideTurn("ctx-${newId()}", false, reply))
                                guideVoice.speak(reply, guideLang)
                                return
                            }
                            questionToAsk = matched.question
                        }
                        is TripMatchResult.None -> {
                            questionToAsk = matched.question
                        }
                    }

                    val targetTrip = activeTrip
                    if (targetTrip == null) {
                        pendingTripQuestion = questionToAsk
                        showTripPicker = true
                        val names = trips.take(3).joinToString(", ") { it.title }
                        val reply = if (trips.isNotEmpty()) {
                            "Which trip should I check? Say or tap $names."
                        } else {
                            "Create or open a trip first, then ask me here."
                        }
                        guideTurns.add(GuideTurn("pick-${newId()}", false, reply))
                        guideVoice.speak(reply, guideLang)
                        return
                    }

                    val autoSelectedPrefix = if (matched is TripMatchResult.SelectTrip) "Checking ${targetTrip.title} — " else ""
                    guideBusy = true
                    guideJob = scope.launch {
                        aws.askConcern(targetTrip, questionToAsk, guideLang, allowTripEdits = true)
                            .onSuccess { ans ->
                                val reply = "$autoSelectedPrefix${ans.answerSummary}"
                                guideTurns.add(GuideTurn(newId(), false, reply, analysis = ans))
                                guideVoice.speak(reply, guideLang)
                            }
                            .onFailure {
                                val fallback = matchConcernLocally(targetTrip, questionToAsk, guideLang)
                                val reply = "$autoSelectedPrefix${fallback.answerSummary}"
                                guideTurns.add(GuideTurn(newId(), false, reply, analysis = fallback))
                                guideVoice.speak(reply, guideLang)
                            }
                        guideBusy = false
                    }
                }
                sendGuideVoice = ::sendGuide

                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    supportedLanguages.forEach { (code, label) ->
                        DarkFilterPill(label, guideLang == code, {
                            guideVoice.interruptNow(false)
                            guideLang = code
                        })
                    }
                    Surface(
                        onClick = { guideVoice.toggleVoiceReplies() },
                        shape = CircleShape,
                        color = if (guideVoiceOn) JaauKyaColors.PastelMint else JaauKyaColors.Canvas,
                    ) {
                        Box(Modifier.padding(horizontal = 10.dp, vertical = 7.dp)) {
                            Icon(
                                if (guideVoiceOn) Icons.AutoMirrored.Rounded.VolumeUp else Icons.AutoMirrored.Rounded.VolumeOff,
                                contentDescription = "Toggle voice replies",
                                tint = JaauKyaColors.Charcoal,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                    LiveVoiceButton(
                        aws = aws,
                        language = guideLang,
                        tripId = taggedTrip?.id,
                        onFallbackHandsFree = { if (!guideHandsFree) guideVoice.toggleHandsFree() },
                        onStart = { if (guideHandsFree) guideVoice.toggleHandsFree() else guideVoice.interruptNow(false) },
                    )
                    Surface(
                        onClick = { guideVoice.toggleHandsFree() },
                        shape = CircleShape,
                        color = if (guideHandsFree) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                if (guideHandsFree) Icons.Rounded.CallEnd else Icons.Rounded.Call,
                                contentDescription = if (guideHandsFree) "End live voice" else "Start live voice",
                                tint = Color.White,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                if (guideHandsFree) "End hands-free" else "Hands-free",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = Color.White,
                            )
                        }
                    }
                }

                if (guideHandsFree || guideListening || guideSpeaking) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (guideListening) JaauKyaColors.PastelMint else JaauKyaColors.CoralSoft)
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            when {
                                guideBusy -> "SafarSaathi is checking your trip…"
                                guideSpeaking -> "Speaking… tap Interrupt to talk"
                                guideListening -> "Listening… say a trip name or question"
                                else -> "Live voice active"
                            },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (guideListening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
                        )
                        CoralPillButton(
                            text = if (guideSpeaking || guideBusy) "Interrupt" else "Stop",
                            leadingIcon = Icons.Rounded.Stop,
                            onClick = { guideVoice.interruptNow(true) },
                            soft = false,
                        )
                    }
                }
                if (guideNotice.isNotBlank()) {
                    Text(guideNotice, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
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
                    if (currentTag != null) {
                        DarkFilterPill("Change trip", false, { showTripPicker = true })
                    }
                }
                if (showTripPicker) {
                    AlertDialog(
                        onDismissRequest = { showTripPicker = false },
                        title = { Text("Choose a trip") },
                        text = {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(tripSearch, { tripSearch = it }, singleLine = true,
                                    label = { Text("Search trips") })
                                Column(Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
                                    trips.filter { "${it.title} ${it.destination}".contains(tripSearch.trim(), ignoreCase = true) }
                                        .forEach { trip ->
                                            TextButton(onClick = {
                                                taggedTrip = trip
                                                showTripPicker = false
                                                tripSearch = ""
                                                guideDraft = pendingTripQuestion
                                                pendingTripQuestion = ""
                                                val reply = "Selected ${trip.title}."
                                                guideTurns.add(GuideTurn(newId(), false, reply))
                                                guideVoice.speak(reply, guideLang)
                                            }) { Text(trip.title.ifBlank { trip.destination }) }
                                        }
                                }
                            }
                        },
                        confirmButton = {
                            TextButton(onClick = { showTripPicker = false }) { Text("Close") }
                        },
                    )
                }
                if (taggedTrip != null && guideTurns.size <= 3) {
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        listOf("Stay & Plan B", "Return timing", "Budget per person", "Open checks").forEach { chip ->
                            Surface(
                                onClick = { sendGuide(chip) },
                                shape = CircleShape,
                                color = JaauKyaColors.SurfaceWhite,
                            ) {
                                Text(
                                    chip,
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = JaauKyaColors.Charcoal,
                                )
                            }
                        }
                    }
                }
                if (guideBusy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
                LazyColumn(
                    Modifier.weight(1f).fillMaxWidth(),
                    reverseLayout = true,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(guideTurns.asReversed(), key = { it.id }) { turn ->
                        Panel(containerColor = if (turn.fromUser) JaauKyaColors.PastelMint else JaauKyaColors.SurfaceWhite) {
                            Text(if (turn.fromUser) "You" else "SafarSaathi", style = MaterialTheme.typography.labelLarge)
                            Text(turn.text, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                            turn.analysis?.let { analysis ->
                                Spacer(Modifier.height(6.dp))
                                val badgeText = when (analysis.groundingStatus) {
                                    "RECORDED" -> "From trip record"
                                    "NEEDS_RECHECK" -> "Needs recheck"
                                    "TIMING_CONFLICT" -> "Timing overlap"
                                    else -> "Not confirmed yet"
                                }
                                StatusPill(
                                    text = badgeText,
                                    backgroundColor = if (analysis.groundingStatus == "RECORDED") JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
                                    contentColor = if (analysis.groundingStatus == "RECORDED") JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
                                )
                                analysis.backupOptionHighlight?.let { backup ->
                                    Spacer(Modifier.height(6.dp))
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(JaauKyaColors.PastelMint)
                                            .padding(10.dp),
                                    ) {
                                        Text(backup.label, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.StatusGreen)
                                        Text(backup.detail, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                    }
                                }
                                if (analysis.followUpPrompts.isNotEmpty()) {
                                    Spacer(Modifier.height(6.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        analysis.followUpPrompts.take(3).forEach { prompt ->
                                            Surface(
                                                onClick = { sendGuide(prompt) },
                                                shape = CircleShape,
                                                color = JaauKyaColors.Canvas,
                                            ) {
                                                Text(
                                                    prompt,
                                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = JaauKyaColors.Charcoal,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    CircleIconButton(
                        icon = if (guideListening) Icons.Rounded.Stop else Icons.Rounded.Mic,
                        contentDescription = if (guideListening) "Send spoken message" else "Speak to SafarSaathi",
                        containerColor = if (guideListening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralSoft,
                        iconTint = if (guideListening) Color.White else JaauKyaColors.CoralDeep,
                        onClick = { guideVoice.toggleMic() },
                    )
                    OutlinedTextField(
                        guideDraft, { if (it.length <= 600) guideDraft = it }, Modifier.weight(1f),
                        placeholder = {
                            Text(
                                when {
                                    guideListening -> "Listening…"
                                    taggedTrip != null -> "Ask about ${taggedTrip?.title}…"
                                    else -> "Say or type a trip name, or #trip…"
                                },
                            )
                        },
                        maxLines = 3,
                        shape = CircleShape,
                    )
                    CircleIconButton(
                        icon = Icons.AutoMirrored.Rounded.Send,
                        contentDescription = "Send",
                        containerColor = JaauKyaColors.Coral,
                        iconTint = Color.White,
                        onClick = { sendGuide(guideDraft) },
                    )
                }
            }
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
            requestsOpen -> {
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
                                    badge = item.requests.size.takeIf { it > 0 }?.toString() ?: "New".takeIf { item.unread }
                                        ?: if (item.status == "invited") "New" else null,
                                    onClick = { requestsOpen = false; selected = item.id; error = "" },
                                )
                                HorizontalDivider(color = JaauKyaColors.Canvas, modifier = Modifier.padding(start = 76.dp))
                            }
                        }
                    }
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
                blockingPeer?.let { peer ->
                    AlertDialog(
                        onDismissRequest = { blockingPeer = null },
                        title = { Text("Block person?") },
                        text = { Text("Removes both Circle entries and stops DMs. Shared groups and trips remain.") },
                        confirmButton = {
                            TextButton(onClick = {
                                blockingPeer = null
                                scope.launch {
                                    aws.circleActivity("block", mapOf("peer" to peer)).onSuccess {
                                        blockVersion++
                                        onConnected()
                                    }.onFailure { error = "Couldn’t block this account." }
                                }
                            }) { Text("Block", color = JaauKyaColors.StatusRed) }
                        },
                        dismissButton = { TextButton(onClick = { blockingPeer = null }) { Text("Cancel") } },
                    )
                }
                removingContact?.let { contact ->
                    AlertDialog(
                        onDismissRequest = { removingContact = null },
                        title = { Text("Remove ${contact.displayName}?") },
                        text = { Text("This removes both Circle entries. Trip access is managed separately.") },
                        confirmButton = {
                            TextButton(onClick = {
                                removingContact = null
                                onRemoveCircleContact?.invoke(contact.connectionId)
                            }) { Text("Remove", color = JaauKyaColors.StatusRed) }
                        },
                        dismissButton = { TextButton(onClick = { removingContact = null }) { Text("Cancel") } },
                    )
                }

                // Segmented Connect Switcher: Chats | People (Friends, Close Friends, Family, Invites)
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
                                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                )
                            }
                        }
                    }
                }

                if (connectSection == "people") {
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                            key(blockVersion) { CircleInbox(aws, onConnected) }
                        }
                        if (onInvite != null && onRedeem != null) {
                            Panel(containerColor = JaauKyaColors.PastelCream) {
                                Text("Invite friends & family", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                                Spacer(Modifier.height(8.dp))
                                CoralPillButton("Share invitation link", onInvite, Modifier.fillMaxWidth(), leadingIcon = Icons.Rounded.Share)
                                Spacer(Modifier.height(8.dp))
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = inviteCode, onValueChange = { inviteCode = it },
                                        placeholder = { Text("Paste invite link or code") }, singleLine = true,
                                        shape = CircleShape, modifier = Modifier.weight(1f),
                                    )
                                    Button(
                                        onClick = { onRedeem(inviteCode.trim().substringAfter("#invite=").substringBefore("&")); inviteCode = "" },
                                        enabled = inviteCode.isNotBlank(),
                                        shape = CircleShape,
                                    ) { Text("Join") }
                                }
                            }
                        }
                        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                            Text("Your Circle", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(6.dp))
                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("All", "Friends", "Close friends", "Family").forEach { label ->
                                    FilterChip(peopleCategory == label, { peopleCategory = label }, label = { Text(label) })
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            val visibleCircle = circle.filter {
                                when (peopleCategory) {
                                    "Friends" -> it.relation == "friend"
                                    "Close friends" -> it.closeFriend
                                    "Family" -> it.relation in listOf("guardian", "parent", "sibling")
                                    else -> true
                                }
                            }
                            if (visibleCircle.isEmpty()) {
                                Text("No connections in this group yet.", fontSize = 13.sp, color = JaauKyaColors.Muted, modifier = Modifier.padding(vertical = 8.dp))
                            }
                            visibleCircle.forEach { contact ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 4.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(JaauKyaColors.Canvas)
                                        .padding(horizontal = 12.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    ChatDpAvatar(
                                        label = contact.displayName,
                                        seed = contact.contactSub ?: contact.connectionId,
                                        kind = "direct",
                                        avatarUrl = contact.avatarUrl,
                                        size = 38.dp,
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Column(Modifier.weight(1f)) {
                                        var relMenu by remember(contact.connectionId) { mutableStateOf(false) }
                                        Text(contact.displayName, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                        Box {
                                            Text(
                                                if (contact.closeFriend) "★ Close friend ▾" else "${contact.relation.replaceFirstChar { it.uppercase() }} ▾",
                                                fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Coral,
                                                modifier = Modifier.clickable { relMenu = true }.padding(vertical = 2.dp),
                                            )
                                            DropdownMenu(relMenu, { relMenu = false }) {
                                                if (contact.contactSub != null) {
                                                    DropdownMenuItem(text = { Text("Block person") }, onClick = {
                                                        relMenu = false
                                                        blockingPeer = contact.contactSub
                                                    })
                                                }
                                                (circleRelations + "close friend").forEach { label ->
                                                    DropdownMenuItem(text = { Text(label.replaceFirstChar { it.uppercase() }) }, onClick = {
                                                        relMenu = false
                                                        val close = label == "close friend"
                                                        onUpdateContact?.invoke(contact.connectionId, if (close) "friend" else label, close)
                                                    })
                                                }
                                            }
                                        }
                                    }
                                    if (!contact.phone.isNullOrBlank()) {
                                        IconButton(onClick = { AndroidIntegrations.openDialer(context, contact.phone) }) {
                                            Icon(Icons.Rounded.Call, "Call", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                                        }
                                    }
                                    IconButton(onClick = { removingContact = contact }) {
                                        Icon(Icons.Rounded.DeleteOutline, "Remove", tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                } else {
                val query = searchQuery.trim().lowercase()
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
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
                    DarkFilterPill("All", inboxFilter == "all", { inboxFilter = "all" })
                    DarkFilterPill("Direct", inboxFilter == "direct", { inboxFilter = "direct" })
                    DarkFilterPill("Groups", inboxFilter == "group", { inboxFilter = "group" })
                    DarkFilterPill("Trips (${trips.size})", inboxFilter == "trips", { inboxFilter = "trips" })
                    if (hiddenRoomIds.isNotEmpty() || inboxFilter == "hidden") {
                        DarkFilterPill("Hidden", inboxFilter == "hidden", { inboxFilter = "hidden" })
                    }
                }

                val filteredTrips = if (inboxFilter == "all" || inboxFilter == "trips") {
                    trips.filter { query.isBlank() || "${it.title} ${it.destination}".lowercase().contains(query) }
                } else emptyList()

                val visibleRooms = rooms.orEmpty().filter { item ->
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
                                    onClick = { guideOpen = true; error = "" },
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
                                onClick = { selectedTripChat = trip },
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
                                    onClick = { selected = item.id; error = "" },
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
                                        onClick = { hideRoom(item.id, item.id !in hiddenRoomIds) },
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
            }
            else -> {
                fun act(action: SocialAction) = submit {
                    val created = aws.socialAction(room.id, action).getOrThrow()
                    if (action.action == "message") {
                        draft = ""
                        if (created != null && messages.none { it.id == created.id }) {
                            messages = messages + created
                        }
                    }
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
                    val dmExistingTags = remember(messages) {
                        messages.flatMap { it.tags.ifEmpty { extractChatTags(it.text) } }.distinctBy { it.lowercase() }
                    }
                    val dmTip = rememberRotatingChatTip("social_${room.id}")
                    val chatScroll = androidx.compose.foundation.lazy.rememberLazyListState()
                    val latest = messages.lastOrNull()
                    val atBottom = chatScroll.firstVisibleItemIndex == 0
                    LaunchedEffect(focused, signals, latest?.id, atBottom) {
                        if (focused && signals && atBottom && latest != null && latest.authorSub != self) {
                            delay(400)
                            aws.socialAction(room.id, SocialAction("seen", messageId = latest.id))
                        }
                    }
                    LaunchedEffect(typingRevision) { delay(6500); typing = "" }
                    Text(dmTip, fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 2)
                    if (messages.isNotEmpty()) {
                        GestureHintPill(
                            storageKey = "dm_message_hold_hint",
                            text = "Hold any message to react, copy, or quote",
                        )
                    }
                    LazyColumn(
                        Modifier.weight(1f).fillMaxWidth(), state = chatScroll, reverseLayout = true,
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(messages.asReversed(), key = { it.id }) { message ->
                            SocialMessageBubble(
                                tone = tones[theme],
                                message = message,
                                mine = message.authorSub == self,
                                selfSub = self,
                                aws = aws,
                                onQuote = { snippet ->
                                    draft = "> ${snippet.take(80)}\n$draft"
                                },
                                onReact = { reaction ->
                                    scope.launch {
                                        aws.socialAction(
                                            room.id,
                                            SocialAction(action = "react", messageId = message.id, reaction = reaction),
                                        ).onSuccess { updated ->
                                            if (updated != null) {
                                                messages = messages.map { if (it.id == updated.id) updated else it }
                                            } else {
                                                refresh++
                                            }
                                        }.onFailure { error = it.message ?: "Couldn’t update reaction." }
                                    }
                                },
                            )
                        }
                    }
                    if (typing.isNotBlank()) Text("$typing typing…", style = MaterialTheme.typography.labelSmall)
                    else if (seen.isNotBlank() && latest?.authorSub == self) Text("Seen by $seen", style = MaterialTheme.typography.labelSmall)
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
                    TagAutocompleteStrip(
                        draft = draft,
                        existingTags = dmExistingTags,
                        onPickTag = { draft = it.take(1000) },
                    )
                    if (room.kind == "group") {
                        TextButton(onClick = {
                            if (!draft.contains("@Safar Saathi", ignoreCase = true)) {
                                draft = ("@Safar Saathi " + draft).take(1000)
                            }
                        }) { Text("@Safar Saathi") }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(
                            onClick = {
                                imagePicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            },
                            enabled = !busy,
                        ) { Icon(Icons.Rounded.AddPhotoAlternate, "Send a photo") }
                        IconButton(
                            onClick = {
                                videoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly))
                            },
                            enabled = !busy,
                        ) { Icon(Icons.Rounded.Videocam, "Send a video") }
                        OutlinedTextField(
                            draft, {
                                if (it.length <= 1000) draft = it
                                val now = System.currentTimeMillis()
                                if (signals && (it.isBlank() || now - lastPulse > 3000)) {
                                    lastPulse = now
                                    scope.launch { aws.socialAction(room.id, SocialAction("typing", active = it.isNotBlank())) }
                                }
                            }, Modifier.weight(1f),
                            enabled = !busy && !isRecording,
                            placeholder = { Text(if (isRecording) "Recording voice message…" else "Message… type # for tags") },
                            maxLines = 4,
                        )
                        IconButton(
                            onClick = {
                                if (isRecording) finishVoiceRecording(room)
                                else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                    startVoiceRecording()
                                } else {
                                    microphonePermission.launch(Manifest.permission.RECORD_AUDIO)
                                }
                            },
                            enabled = !busy,
                        ) {
                            Icon(
                                if (isRecording) Icons.Rounded.Stop else Icons.Rounded.Mic,
                                if (isRecording) "Stop recording" else "Record a voice message",
                                tint = if (isRecording) JaauKyaColors.CoralDeep else LocalContentColor.current,
                            )
                        }
                        IconButton(
                            onClick = {
                                val text = draft.trim()
                                val tags = extractChatTags(text).takeIf { it.isNotEmpty() }
                                act(SocialAction("message", text = text, tags = tags))
                            },
                            enabled = !busy && draft.isNotBlank(),
                        ) { Icon(Icons.AutoMirrored.Rounded.Send, "Send") }
                    }
                    if (isRecording) {
                        Text(
                            "Recording voice message · max 60 seconds",
                            color = JaauKyaColors.CoralDeep,
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
            }
        }
    }
}

internal const val MAX_SOCIAL_UPLOAD_BYTES = 26_214_400
private const val MAX_VOICE_MESSAGE_MILLIS = 60_000

internal suspend fun prepareSocialAttachment(context: Context, uri: Uri): Pair<String, ByteArray> =
    withContext(Dispatchers.IO) {
        val mimeType = context.contentResolver.getType(uri)?.substringBefore(';')?.lowercase()
            ?: throw IllegalArgumentException("Couldn’t identify this file type.")
        if (mimeType.startsWith("image/")) {
            "image/jpeg" to galleryJpeg(context, uri)
        } else if (mimeType == "video/mp4") {
            mimeType to context.contentResolver.openInputStream(uri)?.use(::readBoundedSocialMedia)
                ?: throw IOException("Couldn’t open this video.")
        } else {
            throw IllegalArgumentException("Choose a photo or an MP4 video.")
        }
    }

private fun readBoundedSocialMedia(input: java.io.InputStream): ByteArray {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(16 * 1024)
    while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        if (output.size() + count > MAX_SOCIAL_UPLOAD_BYTES) {
            throw IllegalArgumentException("Choose a file smaller than 25 MB.")
        }
        output.write(buffer, 0, count)
    }
    return output.toByteArray()
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SocialMessageBubble(
    tone: Color,
    message: SocialMessage,
    mine: Boolean,
    selfSub: String,
    aws: AwsGatewayClient,
    onQuote: ((String) -> Unit)? = null,
    onReact: (String) -> Unit,
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    var menuOpen by remember { mutableStateOf(false) }
    val tags = remember(message.tags, message.text) {
        message.tags.ifEmpty { extractChatTags(message.text) }
    }
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
    ) {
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
                }
            }
            Panel(
                modifier = Modifier
                    .fillMaxWidth(.88f)
                    .combinedClickable(
                        onClick = {},
                        onLongClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            markAndroidHintSeen(context, "dm_message_hold_hint")
                            menuOpen = true
                        },
                    ),
                containerColor = if (mine) tone else JaauKyaColors.SurfaceWhite,
                cornerRadius = 20.dp,
                padding = 12.dp,
            ) {
            Text(
                if (mine) "You" else message.authorName,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
            )
            if (message.text.isNotBlank()) Text(message.text)
            EmbeddedLinksPreview(message.text)
            val mediaId = message.mediaId
            val mediaType = message.mediaType
            if (mediaId != null && mediaType != null) {
                SocialMessageAttachment(aws, mediaId, mediaType)
            }
            MessageTagsRow(tags)
            MessageReactionsBar(
                reactions = message.reactions,
                selfSub = selfSub,
                onReact = onReact,
            )
        }
        }
    }
}

@Composable
internal fun SocialMessageAttachment(aws: AwsGatewayClient, mediaId: String, mediaType: String) {
    val context = LocalContext.current
    var url by remember(mediaId) { mutableStateOf<String?>(null) }
    var unavailable by remember(mediaId) { mutableStateOf(false) }
    var player by remember(mediaId) { mutableStateOf<MediaPlayer?>(null) }
    var isPlaying by remember(mediaId) { mutableStateOf(false) }
    var isPreparing by remember(mediaId) { mutableStateOf(false) }
    var playbackError by remember(mediaId) { mutableStateOf(false) }

    LaunchedEffect(mediaId) {
        aws.socialMediaUrl(mediaId)
            .onSuccess { url = it.url }
            .onFailure { unavailable = true }
    }
    DisposableEffect(mediaId) {
        onDispose {
            player?.release()
            player = null
        }
    }

    val mediaUrl = url
    when {
        unavailable -> Text("Attachment unavailable", color = JaauKyaColors.Muted)
        mediaUrl == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
        mediaType == "image" -> GalleryPhoto(
            mediaUrl,
            "Photo message",
            Modifier.width(240.dp).height(220.dp).clip(RoundedCornerShape(18.dp)),
            thumbnail = true,
        )
        mediaType == "audio" -> {
            fun togglePlayback() {
                val current = player
                if (current != null) {
                    if (isPlaying) {
                        current.pause()
                        isPlaying = false
                    } else {
                        current.start()
                        isPlaying = true
                    }
                    return
                }
                isPreparing = true
                val next = MediaPlayer()
                try {
                    next.setDataSource(mediaUrl)
                    next.setOnPreparedListener {
                        isPreparing = false
                        isPlaying = true
                        it.start()
                    }
                    next.setOnCompletionListener {
                        isPlaying = false
                        it.seekTo(0)
                    }
                    next.setOnErrorListener { _, _, _ ->
                        isPreparing = false
                        playbackError = true
                        player = null
                        true
                    }
                    player = next
                    next.prepareAsync()
                } catch (_: Exception) {
                    next.release()
                    player = null
                    isPreparing = false
                    playbackError = true
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconButton(onClick = ::togglePlayback, enabled = !isPreparing && !playbackError) {
                    Icon(
                        if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        if (isPlaying) "Pause voice message" else "Play voice message",
                        tint = JaauKyaColors.CoralDeep,
                    )
                }
                Column {
                    Text(if (playbackError) "Can’t play voice message" else "Voice message")
                    if (isPreparing) LinearProgressIndicator(Modifier.width(110.dp))
                }
            }
        }
        else -> {
            val label = if (mediaType == "video") "Play video" else "Open attachment"
            OutlinedButton(
                onClick = {
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(mediaUrl)))
                },
                shape = RoundedCornerShape(16.dp),
            ) {
                Icon(if (mediaType == "video") Icons.Rounded.PlayCircle else Icons.Rounded.AttachFile, null)
                Spacer(Modifier.width(8.dp))
                Text(label)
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
private fun ChatDpAvatar(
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
            val (bg, fg) = avatarPalettes[kotlin.math.abs(seed.hashCode()) % avatarPalettes.size]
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
private fun ChatBannerRow(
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
