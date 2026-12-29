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
import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private const val MAX_VOICE_MESSAGE_MILLIS = 60_000

@Composable
internal fun ColumnScope.SocialRoomPane(
    room: SocialRoom,
    self: String,
    aws: AwsGatewayClient,
    tone: Color,
    signals: Boolean,
    focused: Boolean,
    busy: Boolean,
    onBusyChange: (Boolean) -> Unit,
    messages: List<SocialMessage>,
    onMessagesChange: (List<SocialMessage>) -> Unit,
    typing: String,
    seen: String,
    onError: (String) -> Unit,
    onFailure: (Throwable) -> String,
    onRefresh: () -> Unit,
    onOpenTrip: (Trip) -> Unit,
    onSubmit: (suspend () -> Unit) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var draft by remember(room.id) { mutableStateOf("") }
    var lastPulse by remember(room.id) { mutableLongStateOf(0L) }
    var recorder by remember(room.id) { mutableStateOf<MediaRecorder?>(null) }
    var recordingFile by remember(room.id) { mutableStateOf<File?>(null) }
    var isRecording by remember(room.id) { mutableStateOf(false) }

    fun act(action: SocialAction) = onSubmit {
        val created = aws.socialAction(room.id, action).getOrThrow()
        if (action.action == "message") {
            draft = ""
            if (created != null && messages.none { it.id == created.id }) {
                onMessagesChange(messages + created)
            }
        }
    }

    suspend fun uploadAttachmentBytes(contentType: String, bytes: ByteArray, fileName: String) {
        require(bytes.isNotEmpty() && bytes.size <= MAX_SOCIAL_UPLOAD_BYTES) {
            "Choose a file smaller than 25 MB."
        }
        val media = aws.uploadMedia("social", room.id, contentType, bytes, fileName).getOrThrow()
        aws.socialAction(
            room.id,
            SocialAction(
                action = "message",
                text = draft.trim(),
                mediaId = media.mediaId,
                mediaType = contentType.substringBefore('/'),
            ),
        ).getOrThrow()
        draft = ""
    }

    fun uploadAttachment(uri: Uri) {
        if (busy) return
        onBusyChange(true)
        onError("")
        scope.launch {
            try {
                val (contentType, bytes) = prepareSocialAttachment(context, uri)
                uploadAttachmentBytes(contentType, bytes, uri.lastPathSegment ?: "attachment")
                onRefresh()
            } catch (e: ConsumerApiException) {
                onError(onFailure(e))
            } catch (e: Exception) {
                onError(e.message ?: "Couldn’t prepare this attachment. Try another file.")
            } finally {
                onBusyChange(false)
            }
        }
    }

    fun startVoiceRecording() {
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
            onError("")
        } catch (e: Exception) {
            activeRecorder.release()
            file.delete()
            onError(e.message ?: "Couldn’t start voice recording.")
        }
    }

    fun finishVoiceRecording() {
        val activeRecorder = recorder ?: return
        val file = recordingFile
        recorder = null
        isRecording = false
        try {
            activeRecorder.stop()
        } catch (_: RuntimeException) {
            file?.delete()
            onError("Voice recording was too short. Try again.")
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
        onBusyChange(true)
        onError("")
        scope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) {
                    file.inputStream().use(::readBoundedSocialMedia)
                }
                uploadAttachmentBytes("audio/mp4", bytes, file.name)
                onRefresh()
            } catch (e: ConsumerApiException) {
                onError(onFailure(e))
            } catch (e: Exception) {
                onError(e.message ?: "Couldn’t send this voice message.")
            } finally {
                onBusyChange(false)
                file.delete()
            }
        }
    }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null && room.canChat) uploadAttachment(uri)
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null && room.canChat) uploadAttachment(uri)
    }
    val microphonePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startVoiceRecording() else onError("Allow microphone access to record a voice message.")
    }

    DisposableEffect(room.id) {
        onDispose {
            recorder?.let { active ->
                runCatching { active.stop() }
                active.release()
            }
            recordingFile?.delete()
        }
    }
    LaunchedEffect(isRecording, room.id) {
        if (isRecording) {
            delay(MAX_VOICE_MESSAGE_MILLIS.toLong())
            finishVoiceRecording()
        }
    }

    if (room.kind == "invite") {
        Text(room.summary())
        if (room.canRequest) {
            Button(onClick = { act(SocialAction("request")) }, enabled = !busy) { Text("Request to join") }
        }
        if (room.canChat && room.tripId != null) {
            OutlinedButton(
                onClick = { onSubmit { onOpenTrip(aws.fetchTrip(room.tripId).getOrThrow()) } },
                enabled = !busy,
            ) { Text("Open trip") }
        }
    }

    if (room.canChat) {
        val dmExistingTags = remember(messages) {
            messages.flatMap { it.tags.ifEmpty { extractChatTags(it.text) } }.distinctBy { it.lowercase() }
        }
        val dmTip = rememberRotatingChatTip("social_${room.id}")
        val chatScroll = rememberLazyListState()
        val latest = messages.lastOrNull()
        val atBottom = chatScroll.firstVisibleItemIndex == 0

        LaunchedEffect(focused, signals, latest?.id, atBottom) {
            if (focused && signals && atBottom && latest != null && latest.authorSub != self) {
                delay(400)
                aws.socialAction(room.id, SocialAction("seen", messageId = latest.id))
            }
        }

        Text(dmTip, fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 2)
        if (messages.isNotEmpty()) {
            GestureHintPill(
                storageKey = "dm_message_hold_hint",
                text = "Hold any message to react, copy, or quote",
            )
        }
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state = chatScroll,
            reverseLayout = true,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(messages.asReversed(), key = { it.id }) { message ->
                SocialMessageBubble(
                    tone = tone,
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
                                    onMessagesChange(messages.map { if (it.id == updated.id) updated else it })
                                } else {
                                    onRefresh()
                                }
                            }.onFailure { onError(it.message ?: "Couldn’t update reaction.") }
                        }
                    },
                )
            }
        }
        if (typing.isNotBlank()) {
            Text("$typing typing…", style = MaterialTheme.typography.labelSmall)
        } else if (seen.isNotBlank() && latest?.authorSub == self) {
            Text("Seen by $seen", style = MaterialTheme.typography.labelSmall)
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
                draft,
                {
                    if (it.length <= 1000) draft = it
                    val nowMs = System.currentTimeMillis()
                    if (signals && (it.isBlank() || nowMs - lastPulse > 3000)) {
                        lastPulse = nowMs
                        scope.launch { aws.socialAction(room.id, SocialAction("typing", active = it.isNotBlank())) }
                    }
                },
                Modifier.weight(1f),
                enabled = !busy && !isRecording,
                placeholder = { Text(if (isRecording) "Recording voice message…" else "Message… type # for tags") },
                maxLines = 4,
            )
            IconButton(
                onClick = {
                    if (isRecording) finishVoiceRecording()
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
