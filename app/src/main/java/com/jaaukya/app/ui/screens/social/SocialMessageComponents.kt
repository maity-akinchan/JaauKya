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
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream

internal const val MAX_SOCIAL_UPLOAD_BYTES = 26_214_400

internal suspend fun prepareSocialAttachment(context: Context, uri: Uri): Pair<String, ByteArray> =
    withContext(Dispatchers.IO) {
        val mimeType = context.contentResolver.getType(uri)?.substringBefore(';')?.lowercase()
            ?: throw IllegalArgumentException("Couldn’t identify this file type.")
        if (mimeType.startsWith("image/")) {
            "image/jpeg" to galleryJpeg(context, uri)
        } else if (mimeType == "video/mp4") {
            mimeType to (context.contentResolver.openInputStream(uri)?.use(::readBoundedSocialMedia)
                ?: throw IOException("Couldn’t open this video."))
        } else {
            throw IllegalArgumentException("Choose a photo or an MP4 video.")
        }
    }

internal fun readBoundedSocialMedia(input: InputStream): ByteArray {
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
internal fun SocialMessageBubble(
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
