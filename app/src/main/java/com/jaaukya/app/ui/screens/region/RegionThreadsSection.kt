package com.jaaukya.app.ui.screens.region

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.social.*
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddPhotoAlternate
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
internal fun RegionThreadsTab(
    regionName: String,
    threads: List<CommunityThread>,
    onStartThread: () -> Unit,
    onOpenThread: (CommunityThread) -> Unit,
    onReportThread: (CommunityThread) -> Unit,
) {
    CoralPillButton(
        text = "Start a discussion or tip",
        leadingIcon = Icons.Rounded.EditNote,
        onClick = onStartThread,
        modifier = Modifier.fillMaxWidth(),
    )
    threads.forEach { thread ->
        CommunityThreadCard(
            thread = thread,
            regionName = regionName,
            onOpen = { onOpenThread(thread) },
            onReport = { onReportThread(thread) },
        )
    }
}

@Composable
fun CommunityThreadCard(
    thread: CommunityThread,
    regionName: String,
    onOpen: () -> Unit,
    onReport: (() -> Unit)? = null,
) {
    val badgeText = when {
        thread.isCuratedStarter || thread.authorType == "curated_starter" -> when (thread.postType) {
            "tip" -> "Curated Starter · Local Tip"
            "spot_highlight" -> "Curated Highlight"
            else -> "Curated Starter"
        }
        thread.authorType == "parent" -> "Guardian"
        else -> "Traveler"
    }
    Panel(containerColor = JaauKyaColors.Canvas, onClick = onOpen) {
        if (thread.photoUrls.isNotEmpty()) {
            AsyncLocalOrRemoteImage(
                pathOrUrl = thread.photoUrls.first(),
                contentDescription = thread.title,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(130.dp)
                    .clip(RoundedCornerShape(16.dp)),
            )
            Spacer(Modifier.height(8.dp))
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            StatusPill(
                text = badgeText,
                backgroundColor = if (thread.isCuratedStarter) JaauKyaColors.PastelCream else JaauKyaColors.PastelMint,
                contentColor = if (thread.isCuratedStarter) JaauKyaColors.CoralDeep else JaauKyaColors.StatusGreen,
            )
            StatusPill(
                text = regionName,
                backgroundColor = JaauKyaColors.PastelSky,
                contentColor = JaauKyaColors.Charcoal,
            )
        }
        Spacer(Modifier.height(6.dp))
        Text(thread.title, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(4.dp))
        Text(thread.body, fontSize = 13.sp, color = JaauKyaColors.Charcoal, maxLines = 3, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = "By ${thread.authorName} · ${thread.commentCount} replies",
                fontSize = 11.sp,
                color = JaauKyaColors.Muted,
                modifier = Modifier.weight(1f),
            )
            if (onReport != null) {
                IconButton(onClick = onReport, modifier = Modifier.size(28.dp)) {
                    Icon(
                        imageVector = Icons.Rounded.Flag,
                        contentDescription = "Report post",
                        tint = JaauKyaColors.Muted,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }
            Text("Open replies ›", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Coral)
        }
    }
}

@Composable
fun AddThreadDialog(
    region: IndiaRegion,
    @Suppress("UNUSED_PARAMETER") profile: UserProfile,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onDismiss: () -> Unit,
    onCreated: (CommunityThread) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var postType by rememberSaveable { mutableStateOf("discussion") }
    var title by rememberSaveable { mutableStateOf("") }
    var body by rememberSaveable { mutableStateOf("") }
    var localPhotoPath by rememberSaveable { mutableStateOf<String?>(null) }
    var photoBytes by remember { mutableStateOf<ByteArray?>(null) }
    var error by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            PhotoPersistenceHelper.copyPickedUri(context, uri)
                .onSuccess { (file, bytes) ->
                    localPhotoPath = file.absolutePath
                    photoBytes = bytes
                    error = ""
                }
                .onFailure { error = it.message ?: "Unable to read photo." }
        }
    }

    Editor(
        title = "Post in ${region.name}",
        onDismiss = onDismiss,
        confirmLabel = if (busy) "Posting..." else "Post",
        onSave = {
            if (busy) return@Editor
            if (title.trim().length < 3 || body.trim().length < 3) {
                error = "Add a short title and message."
                return@Editor
            }
            val mod = SeedRepository.moderateTextLocally("$title\n$body")
            if (!mod.approved) {
                error = mod.consumerMessage ?: "This post couldn't be shared. Please revise and try again."
                return@Editor
            }
            busy = true
            error = ""
            scope.launch {
                val mediaIds = mutableListOf<String>()
                val photoUrls = mutableListOf<String>()
                localPhotoPath?.let { photoUrls += it }

                val bytes = photoBytes
                if (isSignedIn && aws.isConfigured && bytes != null) {
                    val presigned = aws.uploadMedia(
                        scope = "thread",
                        targetId = region.code,
                        contentType = "image/jpeg",
                        bytes = bytes,
                        fileName = "thread.jpg",
                    ).getOrElse { err ->
                        error = err.message ?: "Unable to upload photo right now, try again later"
                        busy = false
                        return@launch
                    }
                    mediaIds += presigned.mediaId
                }

                aws.createThread(
                    CreateThreadRequest(
                        regionCode = region.code,
                        title = title.trim(),
                        body = body.trim(),
                        postType = postType,
                        mediaIds = mediaIds,
                    ),
                ).onSuccess { remote ->
                    onCreated(remote.copy(photoUrls = (remote.photoUrls + photoUrls).distinct()))
                }.onFailure { err ->
                    error = err.message ?: "Couldn't save your changes, try again later"
                }
                busy = false
            }
        },
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            DarkFilterPill("Discussion", postType == "discussion", { postType = "discussion" })
            DarkFilterPill("Tip", postType == "tip", { postType = "tip" })
            DarkFilterPill("Highlight", postType == "spot_highlight", { postType = "spot_highlight" })
        }
        OutlinedTextField(
            value = title,
            onValueChange = { title = it.take(140); error = "" },
            label = { Text("Headline") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = body,
            onValueChange = { body = it.take(1500); error = "" },
            label = { Text("Share an observation, route tip, or question") },
            minLines = 3,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        CoralPillButton(
            text = if (localPhotoPath == null) "Attach photo (optional)" else "Change photo",
            soft = true,
            leadingIcon = Icons.Rounded.AddPhotoAlternate,
            onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
        )
        localPhotoPath?.let { path ->
            AsyncLocalOrRemoteImage(
                pathOrUrl = path,
                contentDescription = "Selected photo",
                modifier = Modifier
                    .fillMaxWidth()
                    .height(100.dp)
                    .clip(RoundedCornerShape(14.dp)),
            )
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        if (error.isNotBlank()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
    }
}

@Composable
fun ThreadCommentsDialog(
    thread: CommunityThread,
    @Suppress("UNUSED_PARAMETER") profile: UserProfile,
    localComments: List<CommunityComment>,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onDismiss: () -> Unit,
    onCommentAdded: (CommunityComment) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var remoteComments by remember(thread.id) { mutableStateOf<List<CommunityComment>>(emptyList()) }
    var replyText by rememberSaveable(thread.id) { mutableStateOf("") }
    var error by rememberSaveable(thread.id) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(thread.id, isSignedIn) {
        if (isSignedIn && aws.isConfigured) {
            aws.fetchThreadComments(thread.id).onSuccess { remoteComments = it }
        }
    }

    val allComments = remember(remoteComments, localComments) {
        (remoteComments + localComments).distinctBy { it.id }
    }

    Editor(
        title = thread.title,
        onDismiss = onDismiss,
        confirmLabel = if (busy) "Sending..." else "Reply",
        onSave = {
            if (busy) return@Editor
            val trimmed = replyText.trim()
            if (trimmed.isEmpty()) {
                error = "Enter a reply first."
                return@Editor
            }
            val mod = SeedRepository.moderateTextLocally(trimmed)
            if (!mod.approved) {
                error = mod.consumerMessage ?: "Please check your reply wording."
                return@Editor
            }
            busy = true
            error = ""
            scope.launch {
                aws.createComment(thread.id, trimmed)
                    .onSuccess { created ->
                        remoteComments = remoteComments + created
                        onCommentAdded(created)
                        replyText = ""
                    }
                    .onFailure { err ->
                        error = err.message ?: "Couldn't save your changes, try again later"
                    }
                busy = false
            }
        },
    ) {
        Text(thread.body, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
        HorizontalDivider(color = JaauKyaColors.Divider)
        if (allComments.isEmpty()) {
            Text("No replies yet. Be the first to share a tip!", fontSize = 12.sp, color = JaauKyaColors.Muted)
        } else {
            allComments.forEach { c ->
                Surface(color = JaauKyaColors.Canvas, shape = RoundedCornerShape(14.dp)) {
                    Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(
                            "${c.authorName} · ${c.authorType.replaceFirstChar { it.uppercase() }}",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = JaauKyaColors.CoralDeep,
                        )
                        Text(c.body, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                    }
                }
            }
        }
        OutlinedTextField(
            value = replyText,
            onValueChange = { replyText = it.take(600); error = "" },
            label = { Text("Add a helpful reply") },
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        if (error.isNotBlank()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
    }
}
