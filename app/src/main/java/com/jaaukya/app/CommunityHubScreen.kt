package com.jaaukya.app

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

@Composable
fun CommunityHubScreen(
    regions: List<IndiaRegion>,
    profile: UserProfile,
    profileStore: LocalProfileStore,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onOpenRegion: (IndiaRegion) -> Unit,
    onLocalDataChanged: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var filterType by rememberSaveable { mutableStateOf("all") }
    var selectedRegionCode by rememberSaveable { mutableStateOf("ALL") }
    var showComposer by rememberSaveable { mutableStateOf(false) }
    var activeThread by remember { mutableStateOf<CommunityThread?>(null) }
    var statusNotice by remember { mutableStateOf("") }
    var likedThreads by remember { mutableStateOf<Set<String>>(emptySet()) }
    var likeCountOverrides by remember { mutableStateOf<Map<String, Int>>(emptyMap()) }
    var remoteThreads by remember { mutableStateOf<List<CommunityThread>>(emptyList()) }

    val targetRegion = remember(selectedRegionCode, regions, profile) {
        regions.firstOrNull { it.code == selectedRegionCode }
            ?: regions.firstOrNull { it.code == profile.homeRegionCode }
            ?: regions.first()
    }

    LaunchedEffect(selectedRegionCode, targetRegion.code) {
        val codeToFetch = if (selectedRegionCode == "ALL") targetRegion.code else selectedRegionCode
        aws.fetchRegionThreads(codeToFetch)
            .onSuccess { fetched ->
                remoteThreads = (fetched + remoteThreads).distinctBy { it.id }
                statusNotice = ""
            }
            .onFailure { err ->
                statusNotice = err.message ?: "Unable to fetch, try again later"
            }
    }

    val allThreads = remember(remoteThreads) {
        val base = SeedRepository.allThreads(context, emptyList(), emptyMap())
        (remoteThreads + base).distinctBy { it.id }
    }

    val filtered = remember(allThreads, filterType, selectedRegionCode) {
        allThreads.filter { thread ->
            val matchesType = filterType == "all" || thread.postType == filterType
            val matchesRegion = selectedRegionCode == "ALL" || thread.regionCode.equals(selectedRegionCode, ignoreCase = true)
            matchesType && matchesRegion
        }
    }

    // Full-screen inline Thread Reader (no popup dialog)
    activeThread?.let { thread ->
        val reg = regions.firstOrNull { it.code == thread.regionCode }
        FullScreenThreadReader(
            thread = thread.copy(likeCount = likeCountOverrides[thread.id] ?: thread.likeCount),
            regionName = reg?.name ?: thread.regionCode,
            liked = thread.id in likedThreads,
            aws = aws,
            onBack = { activeThread = null },
            onToggleHelpful = {
                scope.launch {
                    aws.toggleThreadHelpful(thread.id)
                        .onSuccess { (count, liked) ->
                            likeCountOverrides = likeCountOverrides + (thread.id to count)
                            likedThreads = if (liked) likedThreads + thread.id else likedThreads - thread.id
                        }
                        .onFailure { statusNotice = it.message ?: "Couldn't update right now" }
                }
            },
            onCommentAdded = {
                remoteThreads = remoteThreads.map {
                    if (it.id == thread.id) it.copy(commentCount = it.commentCount + 1) else it
                }
                activeThread = thread.copy(commentCount = thread.commentCount + 1)
                onLocalDataChanged()
            },
            modifier = modifier,
        )
        return
    }

    // Full-screen inline Post Composer (no popup dialog)
    if (showComposer) {
        FullScreenThreadComposer(
            regions = regions,
            initialRegion = targetRegion,
            aws = aws,
            isSignedIn = isSignedIn,
            onBack = { showComposer = false },
            onCreated = { created ->
                remoteThreads = (listOf(created) + remoteThreads).distinctBy { it.id }
                onLocalDataChanged()
                showComposer = false
            },
            modifier = modifier,
        )
        return
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    text = "Community",
                    fontSize = 24.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
                Text(
                    text = if (selectedRegionCode == "ALL") "Traveler tips across all 36 states & UTs"
                    else "Stories from ${regions.firstOrNull { it.code == selectedRegionCode }?.name ?: selectedRegionCode}",
                    fontSize = 12.sp,
                    color = JaauKyaColors.Muted,
                )
            }
            CoralPillButton(
                text = "Post",
                leadingIcon = Icons.Rounded.Edit,
                onClick = { showComposer = true },
                soft = false,
            )
        }

        // Visual 36-Region Story Strip (replaces hidden 36-item DropdownMenu)
        LazyRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item(key = "ALL") {
                val selected = selectedRegionCode == "ALL"
                Column(
                    modifier = Modifier
                        .width(66.dp)
                        .clickable { selectedRegionCode = "ALL" },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(if (selected) JaauKyaColors.Charcoal else JaauKyaColors.PastelSky)
                            .border(
                                width = if (selected) 2.5.dp else 1.dp,
                                color = if (selected) JaauKyaColors.Coral else JaauKyaColors.SurfaceWhite,
                                shape = CircleShape,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Public,
                            contentDescription = "All India",
                            tint = if (selected) Color.White else JaauKyaColors.Charcoal,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                    Text(
                        text = "All India",
                        fontSize = 11.sp,
                        fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium,
                        color = if (selected) JaauKyaColors.CoralDeep else JaauKyaColors.Charcoal,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            items(regions, key = { it.code }) { reg ->
                val selected = selectedRegionCode == reg.code
                Column(
                    modifier = Modifier
                        .width(66.dp)
                        .clickable { selectedRegionCode = reg.code },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .border(
                                width = if (selected) 3.dp else 2.dp,
                                color = if (selected) JaauKyaColors.Coral else JaauKyaColors.SurfaceWhite,
                                shape = CircleShape,
                            ),
                    ) {
                        RegionVectorArt(
                            region = reg,
                            circular = true,
                            borderWidth = 0.dp,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                    Text(
                        text = reg.name,
                        fontSize = 11.sp,
                        fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium,
                        color = if (selected) JaauKyaColors.CoralDeep else JaauKyaColors.Charcoal,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            DarkFilterPill("All (${filtered.size})", filterType == "all", { filterType = "all" })
            DarkFilterPill("Local Tips", filterType == "tip", { filterType = "tip" })
            DarkFilterPill("Highlights", filterType == "spot_highlight", { filterType = "spot_highlight" })
            DarkFilterPill("Discussions", filterType == "discussion", { filterType = "discussion" })
        }

        if (statusNotice.isNotBlank()) {
            StatusPill(statusNotice, JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
        }

        if (filtered.isEmpty()) {
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Text("No posts in this view yet", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.height(4.dp))
                Text("Be the first to share a seasonal tip or travel note.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                Spacer(Modifier.height(10.dp))
                CoralPillButton("Share a tip", { showComposer = true }, soft = true)
            }
        }

        filtered.take(40).forEach { thread ->
            val reg = regions.firstOrNull { it.code == thread.regionCode }
            val effectiveCount = likeCountOverrides[thread.id] ?: thread.likeCount
            val isLiked = thread.id in likedThreads
            EditorialThreadCard(
                thread = thread.copy(likeCount = effectiveCount),
                regionName = reg?.name ?: thread.regionCode,
                liked = isLiked,
                onOpen = { activeThread = thread },
                onOpenRegion = reg?.let { r -> { onOpenRegion(r) } },
                onToggleHelpful = {
                    scope.launch {
                        aws.toggleThreadHelpful(thread.id)
                            .onSuccess { (count, liked) ->
                                likeCountOverrides = likeCountOverrides + (thread.id to count)
                                likedThreads = if (liked) likedThreads + thread.id else likedThreads - thread.id
                            }
                            .onFailure { statusNotice = it.message ?: "Couldn't update right now" }
                    }
                },
                onReport = {
                    scope.launch {
                        aws.submitReport(
                            CreateReportRequest(
                                targetType = "thread",
                                targetId = thread.id,
                                regionCode = thread.regionCode,
                                reason = "Flagged by community member for admin review",
                            ),
                        ).onSuccess {
                            statusNotice = "Thank you — flagged for admin review."
                        }.onFailure { err ->
                            statusNotice = err.message ?: "Couldn't submit report right now"
                        }
                    }
                },
            )
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun EditorialThreadCard(
    thread: CommunityThread,
    regionName: String,
    liked: Boolean,
    onOpen: () -> Unit,
    onOpenRegion: (() -> Unit)?,
    onToggleHelpful: () -> Unit,
    onReport: () -> Unit,
) {
    val badgeText = when {
        thread.isCuratedStarter || thread.authorType == "curated_starter" -> when (thread.postType) {
            "tip" -> "Local Tip"
            "spot_highlight" -> "Highlight"
            else -> "Starter Guide"
        }
        thread.authorType == "parent" -> "Parent"
        else -> "Traveler"
    }
    Panel(containerColor = JaauKyaColors.SurfaceWhite, onClick = onOpen, cornerRadius = 24.dp, padding = 16.dp) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(if (thread.isCuratedStarter) JaauKyaColors.PastelCream else JaauKyaColors.PastelSky),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = thread.authorName.trim().take(1).uppercase().ifBlank { "J" },
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 14.sp,
                    color = JaauKyaColors.Charcoal,
                )
            }
            Column(Modifier.weight(1f)) {
                Text(
                    text = thread.authorName,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    color = JaauKyaColors.Charcoal,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = "$badgeText · $regionName",
                    fontSize = 11.sp,
                    color = JaauKyaColors.Muted,
                    maxLines = 1,
                )
            }
            if (onOpenRegion != null) {
                Surface(
                    onClick = onOpenRegion,
                    shape = CircleShape,
                    color = JaauKyaColors.PastelSky,
                ) {
                    Text(
                        text = regionName,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Charcoal,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
        }

        if (thread.photoUrls.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            AsyncLocalOrRemoteImage(
                pathOrUrl = thread.photoUrls.first(),
                contentDescription = thread.title,
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1.75f)
                    .clip(RoundedCornerShape(18.dp)),
            )
        }

        Spacer(Modifier.height(10.dp))
        Text(
            text = thread.title,
            fontSize = 16.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = thread.body,
            fontSize = 13.sp,
            color = JaauKyaColors.Charcoal.copy(alpha = 0.88f),
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(12.dp))
        HorizontalDivider(color = JaauKyaColors.Canvas)
        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Surface(
                onClick = onToggleHelpful,
                shape = CircleShape,
                color = if (liked) JaauKyaColors.CoralSoft else JaauKyaColors.Canvas,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                        contentDescription = "Helpful",
                        tint = if (liked) JaauKyaColors.CoralDeep else JaauKyaColors.Muted,
                        modifier = Modifier.size(15.dp),
                    )
                    Text(
                        text = if (thread.likeCount > 0) "Helpful · ${thread.likeCount}" else "Helpful",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (liked) JaauKyaColors.CoralDeep else JaauKyaColors.Charcoal,
                    )
                }
            }
            Surface(
                onClick = onOpen,
                shape = CircleShape,
                color = JaauKyaColors.Canvas,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.ChatBubbleOutline,
                        contentDescription = "Replies",
                        tint = JaauKyaColors.Muted,
                        modifier = Modifier.size(15.dp),
                    )
                    Text(
                        text = "${thread.commentCount} replies",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Charcoal,
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = onReport, modifier = Modifier.size(30.dp)) {
                Icon(
                    imageVector = Icons.Rounded.Flag,
                    contentDescription = "Report post",
                    tint = JaauKyaColors.Muted,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
    }
}

@Composable
private fun FullScreenThreadReader(
    thread: CommunityThread,
    regionName: String,
    liked: Boolean,
    aws: AwsGatewayClient,
    onBack: () -> Unit,
    onToggleHelpful: () -> Unit,
    onCommentAdded: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    var comments by remember(thread.id) { mutableStateOf<List<CommunityComment>>(emptyList()) }
    var draft by rememberSaveable(thread.id) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    LaunchedEffect(thread.id) {
        aws.fetchThreadComments(thread.id)
            .onSuccess { comments = it }
            .onFailure { error = it.message ?: "Unable to fetch replies" }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .imePadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            CircleIconButton(
                icon = Icons.Rounded.ArrowBackIosNew,
                contentDescription = "Back to Community",
                onClick = onBack,
            )
            Column(Modifier.weight(1f)) {
                Text("Discussion", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = JaauKyaColors.Charcoal)
                Text(regionName, fontSize = 12.sp, color = JaauKyaColors.Muted)
            }
            Surface(
                onClick = onToggleHelpful,
                shape = CircleShape,
                color = if (liked) JaauKyaColors.CoralSoft else JaauKyaColors.SurfaceWhite,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(
                        imageVector = if (liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                        contentDescription = "Helpful",
                        tint = if (liked) JaauKyaColors.CoralDeep else JaauKyaColors.Charcoal,
                        modifier = Modifier.size(16.dp),
                    )
                    Text("${thread.likeCount}", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                }
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Text(thread.title, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.height(4.dp))
                Text("By ${thread.authorName}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                if (thread.photoUrls.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    AsyncLocalOrRemoteImage(
                        pathOrUrl = thread.photoUrls.first(),
                        contentDescription = thread.title,
                        modifier = Modifier
                            .fillMaxWidth()
                            .aspectRatio(1.7f)
                            .clip(RoundedCornerShape(18.dp)),
                    )
                }
                Spacer(Modifier.height(10.dp))
                Text(thread.body, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
            }

            if (error.isNotBlank()) {
                StatusPill(error, JaauKyaColors.CoralSoft, JaauKyaColors.CoralDeep)
            }

            Text(
                text = "Replies (${comments.size})",
                fontWeight = FontWeight.ExtraBold,
                fontSize = 15.sp,
                color = JaauKyaColors.Charcoal,
            )
            if (comments.isEmpty()) {
                Panel(containerColor = JaauKyaColors.PastelCream) {
                    Text("No replies yet. Add a helpful note below.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                }
            } else {
                comments.forEach { comment ->
                    Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 18.dp, padding = 14.dp) {
                        Text(comment.authorName, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
                        Spacer(Modifier.height(3.dp))
                        Text(comment.body, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }

        // Sticky inline reply bar
        Surface(color = JaauKyaColors.SurfaceWhite, shadowElevation = 4.dp) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it.take(500); error = "" },
                    placeholder = { Text("Add a helpful reply…") },
                    singleLine = true,
                    shape = CircleShape,
                    modifier = Modifier.weight(1f),
                )
                CircleIconButton(
                    icon = Icons.AutoMirrored.Rounded.Send,
                    contentDescription = "Send reply",
                    containerColor = JaauKyaColors.Coral,
                    iconTint = Color.White,
                    onClick = {
                        if (busy || draft.isBlank()) return@CircleIconButton
                        val mod = SeedRepository.moderateTextLocally(draft)
                        if (!mod.approved) {
                            error = mod.consumerMessage ?: "Please check your wording."
                            return@CircleIconButton
                        }
                        busy = true
                        error = ""
                        scope.launch {
                            aws.createComment(thread.id, draft.trim())
                                .onSuccess { added ->
                                    comments = comments + added
                                    draft = ""
                                    onCommentAdded()
                                }
                                .onFailure { error = it.message ?: "Couldn't send reply" }
                            busy = false
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun FullScreenThreadComposer(
    regions: List<IndiaRegion>,
    initialRegion: IndiaRegion,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onBack: () -> Unit,
    onCreated: (CommunityThread) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var regionCode by rememberSaveable { mutableStateOf(initialRegion.code) }
    var postType by rememberSaveable { mutableStateOf("tip") }
    var title by rememberSaveable { mutableStateOf("") }
    var body by rememberSaveable { mutableStateOf("") }
    var localPhotoPath by rememberSaveable { mutableStateOf<String?>(null) }
    var photoBytes by remember { mutableStateOf<ByteArray?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            PhotoPersistenceHelper.copyPickedUri(context, uri)
                .onSuccess { (file, bytes) ->
                    localPhotoPath = file.absolutePath
                    photoBytes = bytes
                    error = ""
                }
                .onFailure { error = it.message ?: "Unable to read photo" }
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CircleIconButton(Icons.Rounded.Close, "Close composer", onBack)
                Text("New post", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = JaauKyaColors.Charcoal)
            }
            CoralPillButton(
                text = if (busy) "Posting…" else "Publish",
                onClick = {
                    if (busy) return@CoralPillButton
                    if (title.trim().length < 3 || body.trim().length < 5) {
                        error = "Add a short title and your tip or question."
                        return@CoralPillButton
                    }
                    val mod = SeedRepository.moderateTextLocally("$title\n$body")
                    if (!mod.approved) {
                        error = mod.consumerMessage ?: "Please check your wording."
                        return@CoralPillButton
                    }
                    busy = true
                    error = ""
                    scope.launch {
                        val mediaIds = mutableListOf<String>()
                        val bytes = photoBytes
                        if (isSignedIn && aws.isConfigured && bytes != null) {
                            val presigned = aws.presignMedia("thread", regionCode, "image/jpeg", bytes.size, "post.jpg").getOrNull()
                            if (presigned == null) {
                                error = "Unable to upload photo right now."
                                busy = false
                                return@launch
                            }
                            if (aws.uploadPhotoBytes(presigned.uploadUrl, "image/jpeg", bytes).isFailure) {
                                error = "Unable to upload photo right now."
                                busy = false
                                return@launch
                            }
                            mediaIds += presigned.mediaId
                        }
                        aws.createThread(
                            CreateThreadRequest(
                                regionCode = regionCode,
                                title = title.trim(),
                                body = body.trim(),
                                postType = postType,
                                mediaIds = mediaIds,
                            ),
                        ).onSuccess { created ->
                            val merged = if (localPhotoPath != null) {
                                created.copy(photoUrls = (created.photoUrls + localPhotoPath!!).distinct())
                            } else created
                            onCreated(merged)
                        }.onFailure { err ->
                            error = err.message ?: "Couldn't publish post right now."
                        }
                        busy = false
                    }
                },
            )
        }

        if (error.isNotBlank()) {
            StatusPill(error, JaauKyaColors.CoralSoft, JaauKyaColors.CoralDeep)
        }

        Text("Region", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(regions, key = { it.code }) { reg ->
                DarkFilterPill(reg.name, regionCode == reg.code, { regionCode = reg.code })
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DarkFilterPill("Local Tip", postType == "tip", { postType = "tip" })
            DarkFilterPill("Discussion", postType == "discussion", { postType = "discussion" })
            DarkFilterPill("Highlight", postType == "spot_highlight", { postType = "spot_highlight" })
        }

        OutlinedTextField(
            value = title,
            onValueChange = { title = it.take(120); error = "" },
            label = { Text("Headline") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = body,
            onValueChange = { body = it.take(1500); error = "" },
            label = { Text("Share what travelers or families should know") },
            minLines = 4,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CoralPillButton(
                text = if (localPhotoPath != null) "Change photo" else "Add photo",
                soft = true,
                leadingIcon = Icons.Rounded.PhotoCamera,
                onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            )
            if (localPhotoPath != null) {
                Text("Photo attached", fontSize = 12.sp, color = JaauKyaColors.StatusGreen, fontWeight = FontWeight.Bold)
            }
        }
    }
}
