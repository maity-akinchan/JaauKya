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
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.pager.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.launch

internal val audiences = linkedMapOf(
    "public" to "Public", "friends" to "Friends", "close_friends" to "Close friends", "private" to "Only me"
)

private data class Author(val id: String, val name: String, val avatar: String?)

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun GalleryScreen(
    regions: List<IndiaRegion>,
    openMyPhotos: Boolean,
    profile: UserProfile,
    circle: List<CircleContact>,
    trips: List<Trip>,
    aws: AwsGatewayClient,
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    var region by remember { mutableStateOf<IndiaRegion?>(null) }
    val owner = Author(profile.userSub, profile.displayName, profile.avatarUrl)
    var author by remember(openMyPhotos) { mutableStateOf(if (openMyPhotos) owner else null) }
    var sharedAlbum by remember { mutableStateOf<String?>(null) }
    var composing by remember { mutableStateOf(false) }
    var selecting by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    var draft by remember(author, sharedAlbum) { mutableStateOf("") }
    var query by remember(author, sharedAlbum) { mutableStateOf("") }
    LaunchedEffect(draft) {
        if (draft.isNotBlank()) kotlinx.coroutines.delay(400)
        query = draft.trim()
    }
    var selectedPage by remember(region, author, sharedAlbum, revision, query) { mutableStateOf<Int?>(null) }
    val width = Modifier.widthIn(max = 640.dp).fillMaxSize()

    if (composing) {
        GalleryComposer(
            regions, region, trips, circle, aws, width,
            onDismiss = { composing = false },
            onCreated = { _ ->
                draft = ""
                query = ""
                region = null
                sharedAlbum = null
                author = null
                composing = false
                revision++
            },
        )
        return
    }
    BackHandler(selectedPage != null || author != null || sharedAlbum != null) {
        if (selectedPage != null) selectedPage = null else { author = null; sharedAlbum = null }
    }
    if (selecting) {
        RegionPicker(regions, true, { selecting = false }) {
            region = it
            selecting = false
        }
    }
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    fun notice(message: String) { scope.launch { snack.showSnackbar(message) } }

    fun shareStory(post: CommunityThread, regionName: String) {
        val withText = if (post.taggedNames.isNotEmpty()) " with ${post.taggedNames.joinToString()}" else ""
        val text = "${post.title}$withText — $regionName\n${post.body}\nShared from Jaau Kya?"
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, post.title)
            putExtra(Intent.EXTRA_TEXT, text)
        }
        context.startActivity(Intent.createChooser(intent, "Share story"))
    }

    Column(width) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (author != null || sharedAlbum != null) {
                CircleIconButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back to stories", { author = null; sharedAlbum = null })
                author?.let { Avatar(it) }
            }
            Text(author?.name ?: if (sharedAlbum != null) "Trip album" else "Travel Stories", Modifier.weight(1f), fontSize = 20.sp,
                fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (author == null && sharedAlbum == null) {
                IconButton({ region = null; author = owner }) {
                    Avatar(owner)
                }
            }
            CoralPillButton("Post", { composing = true }, leadingIcon = Icons.Rounded.AddAPhoto)
        }
        if (selectedPage == null) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(100) },
                singleLine = true,
                shape = CircleShape,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = 8.dp),
                leadingIcon = { Icon(Icons.Rounded.Search, "Search stories") },
                placeholder = { Text("People, places or keywords", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                trailingIcon = { if (draft.isNotEmpty()) IconButton({ draft = "" }) { Icon(Icons.Rounded.Close, "Clear search") } },
            )
        }
        key(region?.code, author?.id, sharedAlbum, revision, query) {
            val grid = rememberLazyGridState()
            val posts = remember { mutableStateListOf<CommunityThread>() }
            var error by remember { mutableStateOf<String?>(null) }
            var loading by remember { mutableStateOf(true) }
            var cursor by remember { mutableStateOf<String?>(null) }
            var request by remember { mutableIntStateOf(0) }
            val actions = rememberCoroutineScope()
            val pendingLikes = remember { mutableStateListOf<String>() }
            var comments by remember { mutableStateOf<CommunityThread?>(null) }
            var plan by remember { mutableStateOf<CommunityThread?>(null) }
            var managingPost by remember { mutableStateOf<CommunityThread?>(null) }

            fun loadMore() {
                if (loading) return
                loading = true
                error = null
                request++
            }
            LaunchedEffect(request) {
                aws.fetchGallery(region?.code, author?.id, sharedAlbum, cursor, query)
                    .onSuccess { page ->
                        val known = posts.mapTo(mutableSetOf()) { it.id }
                        posts.addAll(page.threads.filter { it.photoUrls.isNotEmpty() && known.add(it.id) })
                        cursor = page.nextCursor?.takeUnless { it == cursor }
                    }
                    .onFailure { error = it.message ?: "Couldn’t load stories." }
                loading = false
            }
            fun like(post: CommunityThread) {
                if (post.id in pendingLikes) return
                pendingLikes.add(post.id)
                // Optimistic toggle
                val idx = posts.indexOfFirst { it.id == post.id }
                val prev = if (idx >= 0) posts[idx] else null
                if (idx >= 0 && prev != null) {
                    val nextLiked = !prev.liked
                    posts[idx] = prev.copy(liked = nextLiked, likeCount = (prev.likeCount + if (nextLiked) 1 else -1).coerceAtLeast(0))
                }
                actions.launch {
                    aws.toggleThreadHelpful(post.id).onSuccess { (count, liked) ->
                        val i = posts.indexOfFirst { it.id == post.id }
                        if (i >= 0) posts[i] = posts[i].copy(liked = liked, likeCount = count)
                    }.onFailure {
                        if (idx >= 0 && prev != null && idx < posts.size && posts[idx].id == prev.id) posts[idx] = prev
                        notice(it.message ?: "Couldn’t update your like.")
                    }
                    pendingLikes.remove(post.id)
                }
            }

            managingPost?.let { post ->
                ManagePostSheet(
                    post = post,
                    circle = circle,
                    aws = aws,
                    onDismiss = { managingPost = null },
                    onUpdated = { updated ->
                        val idx = posts.indexOfFirst { it.id == updated.id }
                        if (idx >= 0) posts[idx] = updated
                        managingPost = null
                        notice("Post updated.")
                    },
                    onDeleted = { deletedId ->
                        posts.removeAll { it.id == deletedId }
                        if (selectedPage != null && posts.isEmpty()) selectedPage = null
                        managingPost = null
                        notice("Post deleted.")
                    },
                    onError = { notice(it) },
                )
            }

            plan?.let { post ->
                TripSummarySheet(requireNotNull(post.tripSummary), post.albumId != null, {
                    plan = null
                    author = null
                    region = null
                    selectedPage = null
                    sharedAlbum = post.albumId
                }) { plan = null }
            }
            comments?.let { thread ->
                CommentSheet(thread, aws, { comments = null }) {
                    val index = posts.indexOfFirst { it.id == thread.id }
                    if (index >= 0) posts[index] = posts[index].copy(commentCount = posts[index].commentCount + 1)
                }
            }
            Box(width) {
                Column(Modifier.fillMaxSize()) {
                    Row(
                        Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, bottom = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Surface(onClick = { selecting = true }, shape = CircleShape,
                            modifier = Modifier.weight(1f), color = JaauKyaColors.PastelSky) {
                            Row(Modifier.padding(11.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.FilterList, "Choose region", Modifier.size(20.dp))
                                Text(region?.name ?: "All India", Modifier.weight(1f).padding(start = 6.dp),
                                    maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
                                Icon(Icons.Rounded.ExpandMore, null, Modifier.size(20.dp))
                            }
                        }
                        IconButton({ revision++ }) { Icon(Icons.Rounded.Refresh, "Refresh stories") }
                        IconToggleButton(selectedPage == null, { selectedPage = null }) {
                            Icon(Icons.Rounded.GridView, "Story grid")
                        }
                        IconToggleButton(selectedPage != null, {
                            if (posts.isNotEmpty()) selectedPage = grid.firstVisibleItemIndex.coerceAtMost(posts.lastIndex)
                        }, enabled = posts.isNotEmpty()) {
                            Icon(Icons.Rounded.ViewAgenda, "Swipe stories")
                        }
                    }
                    if (query.isNotBlank() && author == null && selectedPage == null) {
                        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            posts.filter { it.authorName.contains(query.trimStart('@'), ignoreCase = true) }
                                .distinctBy { it.authorSub }.take(8).forEach { post ->
                                    AssistChip(onClick = {
                                        region = null
                                        sharedAlbum = null
                                        author = Author(post.authorSub, post.authorName, post.authorAvatarUrl)
                                    }, label = { Text(post.authorName) },
                                        leadingIcon = { Icon(Icons.Rounded.Person, null) })
                                }
                        }
                    }
                    if (error != null) {
                        TextButton(::loadMore, Modifier.fillMaxWidth()) { Text("$error  Retry") }
                    }
                    if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if (posts.isEmpty() && !loading && error == null && cursor == null) {
                        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center) {
                            Icon(Icons.Rounded.Collections, null, Modifier.size(52.dp), tint = JaauKyaColors.CoralDeep)
                            Text(if (query.isNotBlank()) "No matching stories" else "No stories here yet", Modifier.padding(12.dp), fontWeight = FontWeight.Bold)
                            CoralPillButton("Share a story", { composing = true }, soft = true)
                        }
                    } else if (selectedPage == null) {
                        LazyVerticalGrid(
                            GridCells.Fixed(3), state = grid,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            itemsIndexed(posts, key = { _, post -> post.id }) { index, post ->
                                val isOwn = post.authorSub == profile.userSub || profile.isAdmin
                                val isVideo = post.mediaTypes.firstOrNull() == "video"
                                Box(
                                    Modifier.aspectRatio(.8f)
                                        .clip(RoundedCornerShape(14.dp))
                                        .combinedClickable(
                                            onClick = { selectedPage = index },
                                            onLongClick = {
                                                if (isOwn) {
                                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                    managingPost = post
                                                }
                                            },
                                        ),
                                ) {
                                    if (isVideo) {
                                        VideoThumbnail(post.photoUrls.first(), Modifier.fillMaxSize())
                                    } else {
                                        GalleryPhoto(post.photoUrls.first(), post.title, Modifier.fillMaxSize(), thumbnail = true)
                                    }
                                    if (post.moderationStatus == "pending") {
                                        Surface(
                                            color = Color(0xD9FEF3C7),
                                            shape = CircleShape,
                                            modifier = Modifier.align(Alignment.TopStart).padding(6.dp),
                                        ) {
                                            Row(
                                                Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(3.dp),
                                            ) {
                                                Icon(Icons.Rounded.Schedule, null, Modifier.size(11.dp), tint = Color(0xFF92400E))
                                                Text("Review", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color(0xFF92400E))
                                            }
                                        }
                                    }
                                    if (post.photoUrls.size > 1 || post.visibility != "public" || isVideo) {
                                        Row(
                                            Modifier.align(Alignment.TopEnd).padding(6.dp)
                                                .background(Color.White.copy(.88f), CircleShape).padding(horizontal = 6.dp, vertical = 4.dp),
                                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            if (post.visibility != "public") Icon(Icons.Rounded.Lock,
                                                audiences[post.visibility], Modifier.size(12.dp), JaauKyaColors.Charcoal)
                                            if (isVideo) Icon(Icons.Rounded.Videocam, "Video", Modifier.size(12.dp), JaauKyaColors.Coral)
                                            if (post.photoUrls.size > 1) Icon(Icons.Rounded.Collections,
                                                "Carousel", Modifier.size(12.dp), JaauKyaColors.Charcoal)
                                        }
                                    }
                                    // Subtle bottom gradient with like count
                                    Row(
                                        Modifier.align(Alignment.BottomStart).fillMaxWidth()
                                            .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(0.55f))))
                                            .padding(horizontal = 7.dp, vertical = 5.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                                    ) {
                                        Icon(
                                            if (post.liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                            null, Modifier.size(12.dp),
                                            tint = if (post.liked) JaauKyaColors.Coral else Color.White,
                                        )
                                        Text("${post.likeCount}", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            if (cursor != null && !loading && error == null) {
                                item(span = { GridItemSpan(maxLineSpan) }) {
                                    LaunchedEffect(cursor) { loadMore() }
                                    Spacer(Modifier.height(1.dp))
                                }
                            }
                        }
                    } else if (posts.isNotEmpty()) {
                        val pager = rememberPagerState(initialPage = selectedPage!!.coerceAtMost(posts.lastIndex)) { posts.size }
                        LaunchedEffect(pager.settledPage, cursor, loading, error) {
                            grid.requestScrollToItem(pager.settledPage)
                            if (cursor != null && error == null && pager.settledPage >= posts.size - 3) loadMore()
                        }
                        VerticalPager(pager, Modifier.fillMaxSize(), key = { posts[it].id }) { index ->
                            val post = posts[index]
                            val regionName = regions.find { it.code == post.regionCode }?.name ?: post.regionCode
                            val isOwn = post.authorSub == profile.userSub || profile.isAdmin
                            GallerySlide(
                                post = post,
                                region = regionName,
                                isOwn = isOwn,
                                isPageActive = pager.settledPage == index,
                                onProfile = {
                                    region = null
                                    sharedAlbum = null
                                    author = Author(post.authorSub, post.authorName, post.authorAvatarUrl)
                                    selectedPage = null
                                },
                                onLike = { like(post) },
                                onComments = { comments = post },
                                onShare = { shareStory(post, regionName) },
                                onManage = { if (isOwn) managingPost = post },
                                onPlan = { plan = post },
                                onReport = {
                                    actions.launch {
                                        aws.submitReport(CreateReportRequest(targetType = "thread", targetId = post.id,
                                            regionCode = post.regionCode, reason = "Story flagged for review"))
                                            .onSuccess { notice("Sent for review.") }
                                            .onFailure { notice(it.message ?: "Couldn’t report story.") }
                                    }
                                },
                            )
                        }
                    }
                }
                SnackbarHost(snack, Modifier.align(Alignment.BottomCenter))
            }
        }
    }
}

@Composable
private fun VideoThumbnail(url: String, modifier: Modifier = Modifier) {
    var frame by remember(url) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(url) {
        frame = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            runCatching {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(url, HashMap())
                    retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                } finally {
                    runCatching { retriever.release() }
                }
            }.getOrNull()
        }
    }
    Box(modifier.background(JaauKyaColors.PastelSky), contentAlignment = Alignment.Center) {
        val bmp = frame
        if (bmp != null) {
            Image(
                bitmap = bmp.asImageBitmap(),
                contentDescription = "Video preview",
                contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        Surface(color = Color.Black.copy(0.45f), shape = CircleShape) {
            Icon(Icons.Rounded.PlayArrow, "Video story", Modifier.padding(6.dp).size(24.dp), tint = Color.White)
        }
    }
}

@Composable
private fun StoryVideoPlayer(url: String, isActive: Boolean, modifier: Modifier = Modifier) {
    var viewRef by remember(url) { mutableStateOf<VideoView?>(null) }
    var prepared by remember(url) { mutableStateOf(false) }
    var userPaused by remember(url) { mutableStateOf(false) }

    LaunchedEffect(isActive, prepared, userPaused) {
        val v = viewRef ?: return@LaunchedEffect
        if (!prepared) return@LaunchedEffect
        if (isActive && !userPaused) {
            if (!v.isPlaying) runCatching { v.start() }
        } else {
            if (v.isPlaying) runCatching { v.pause() }
        }
    }
    DisposableEffect(url) {
        onDispose {
            runCatching { viewRef?.stopPlayback() }
            viewRef = null
        }
    }
    AndroidView(
        factory = { ctx ->
            VideoView(ctx).apply {
                viewRef = this
                setVideoURI(Uri.parse(url))
                setOnPreparedListener { mp ->
                    mp.isLooping = true
                    prepared = true
                    if (isActive && !userPaused) start()
                }
                setOnClickListener {
                    userPaused = !userPaused
                }
            }
        },
        modifier = modifier,
    )
}

@Composable
private fun Avatar(author: Author) {
    Box(Modifier.size(36.dp).clip(CircleShape).background(JaauKyaColors.CoralSoft),
        contentAlignment = Alignment.Center) {
        if (author.avatar?.startsWith("https://") == true) {
            GalleryPhoto(author.avatar, author.name, Modifier.fillMaxSize(), thumbnail = true)
        } else {
            Text(author.name.take(1).uppercase(), color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GallerySlide(
    post: CommunityThread,
    region: String,
    isOwn: Boolean,
    isPageActive: Boolean = true,
    onProfile: () -> Unit,
    onLike: () -> Unit,
    onComments: () -> Unit,
    onShare: () -> Unit,
    onManage: () -> Unit,
    onPlan: () -> Unit,
    onReport: () -> Unit,
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    var expanded by remember { mutableStateOf(false) }
    var reporting by remember { mutableStateOf(false) }
    var quickMenuOpen by remember { mutableStateOf(false) }
    var heartBurst by remember { mutableStateOf(false) }
    val heartScale by animateFloatAsState(
        targetValue = if (heartBurst) 1.25f else 0.35f,
        animationSpec = tween(durationMillis = 260),
        label = "heartScale",
    )
    val heartAlpha by animateFloatAsState(
        targetValue = if (heartBurst) 1f else 0f,
        animationSpec = tween(durationMillis = 320),
        label = "heartAlpha",
    )
    LaunchedEffect(heartBurst) {
        if (heartBurst) {
            kotlinx.coroutines.delay(560)
            heartBurst = false
        }
    }
    if (reporting) AlertDialog(
        onDismissRequest = { reporting = false }, title = { Text("Report this story?") },
        confirmButton = { TextButton({ reporting = false; onReport() }) { Text("Send for review") } },
        dismissButton = { TextButton({ reporting = false }) { Text("Cancel") } },
    )
    val album = rememberPagerState { post.photoUrls.size }
    val collabHeadline = if (post.taggedNames.isNotEmpty()) {
        "${post.authorName} + ${post.taggedNames.joinToString()}"
    } else post.authorName

    // Warm cohesive card matching Jaau Kya? theme (no harsh black-on-white!)
    Surface(
        shape = RoundedCornerShape(26.dp),
        color = JaauKyaColors.SurfaceWhite,
        shadowElevation = 2.dp,
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .combinedClickable(
                onClick = {},
                onLongClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    markAndroidHintSeen(context, "reels_double_tap_hint")
                    quickMenuOpen = true
                },
            ),
    ) {
        Box(Modifier.fillMaxSize()) {
            DropdownMenu(
                expanded = quickMenuOpen,
                onDismissRequest = { quickMenuOpen = false },
            ) {
                if (post.moderationStatus != "pending") {
                    DropdownMenuItem(
                        text = { Text(if (post.liked) "Unlike story" else "Like story", fontWeight = FontWeight.Bold) },
                        leadingIcon = {
                            Icon(
                                if (post.liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                                null,
                                tint = if (post.liked) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
                            )
                        },
                        onClick = { quickMenuOpen = false; onLike() },
                    )
                    DropdownMenuItem(
                        text = { Text("Open comments", fontWeight = FontWeight.Bold) },
                        leadingIcon = { Icon(Icons.Rounded.ChatBubbleOutline, null) },
                        onClick = { quickMenuOpen = false; onComments() },
                    )
                }
                DropdownMenuItem(
                    text = { Text("Share story", fontWeight = FontWeight.Bold) },
                    leadingIcon = { Icon(Icons.Rounded.Share, null) },
                    onClick = { quickMenuOpen = false; onShare() },
                )
                if (isOwn) {
                    DropdownMenuItem(
                        text = { Text("Edit caption & privacy", fontWeight = FontWeight.Bold) },
                        leadingIcon = { Icon(Icons.Rounded.Edit, null) },
                        onClick = { quickMenuOpen = false; onManage() },
                    )
                } else {
                    DropdownMenuItem(
                        text = { Text("Report story", fontWeight = FontWeight.Bold, color = Color(0xFFC0392B)) },
                        leadingIcon = { Icon(Icons.Rounded.Flag, null, tint = Color(0xFFC0392B)) },
                        onClick = { quickMenuOpen = false; reporting = true },
                    )
                }
            }
        Column(Modifier.fillMaxSize()) {
            // Author + Collaborators Header
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(Modifier.weight(1f).clickable(onClick = onProfile), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(Author(post.authorSub, post.authorName, post.authorAvatarUrl))
                    Column(Modifier.padding(start = 10.dp)) {
                        Text(collabHeadline, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("$region · ${audiences[post.visibility].orEmpty()}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                    }
                }
                if (post.moderationStatus == "pending") {
                    StatusPill("In review", Color(0xFFFEF3C7), Color(0xFF92400E))
                }
                if (isOwn) {
                    IconButton(onClick = onManage) { Icon(Icons.Rounded.MoreVert, "Manage post", tint = JaauKyaColors.Charcoal) }
                } else {
                    IconButton({ reporting = true }) { Icon(Icons.Rounded.Flag, "Report story", tint = JaauKyaColors.Muted) }
                }
            }

            // Media Carousel (Photos & Videos)
            Box(
                Modifier.weight(1f).fillMaxWidth().padding(horizontal = 10.dp)
                    .clip(RoundedCornerShape(20.dp)).background(JaauKyaColors.PastelCream),
            ) {
                HorizontalPager(album, Modifier.fillMaxSize()) { idx ->
                    val url = post.photoUrls[idx]
                    val isVideo = post.mediaTypes.getOrNull(idx) == "video"
                    if (isVideo) {
                        StoryVideoPlayer(
                            url = url,
                            isActive = isPageActive && album.settledPage == idx,
                            modifier = Modifier.fillMaxSize(),
                        )
                    } else {
                        Box(
                            Modifier
                                .fillMaxSize()
                                .pointerInput(post.id, idx, post.liked) {
                                    detectTapGestures(
                                        onDoubleTap = {
                                            if (post.moderationStatus != "pending") {
                                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                markAndroidHintSeen(context, "reels_double_tap_hint")
                                                heartBurst = true
                                                if (!post.liked) onLike()
                                            }
                                        },
                                        onLongPress = {
                                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                            markAndroidHintSeen(context, "reels_double_tap_hint")
                                            quickMenuOpen = true
                                        },
                                    )
                                },
                        ) {
                            GalleryPhoto(url, post.title, Modifier.fillMaxSize())
                        }
                    }
                }
                if (heartAlpha > 0.01f) {
                    Icon(
                        imageVector = Icons.Rounded.Favorite,
                        contentDescription = null,
                        tint = JaauKyaColors.Coral,
                        modifier = Modifier
                            .align(Alignment.Center)
                            .size(72.dp)
                            .graphicsLayer {
                                scaleX = heartScale
                                scaleY = heartScale
                                alpha = heartAlpha
                            },
                    )
                }
                GestureHintPill(
                    storageKey = "reels_double_tap_hint",
                    text = "Double-tap photo to ♥ · Hold for menu",
                    modifier = Modifier.align(Alignment.BottomCenter).padding(10.dp),
                )
                if (post.photoUrls.size > 1) {
                    Surface(
                        color = Color.White.copy(0.88f),
                        shape = CircleShape,
                        modifier = Modifier.align(Alignment.TopEnd).padding(10.dp),
                    ) {
                        Text(
                            "${album.currentPage + 1} / ${post.photoUrls.size}",
                            Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            color = JaauKyaColors.Charcoal, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            // Actions Bar (Like, Comment, Share, View Plan)
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onLike, enabled = post.moderationStatus != "pending") {
                    Icon(
                        if (post.liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                        if (post.liked) "Unlike" else "Like",
                        tint = if (post.liked) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
                    )
                }
                Text(post.likeCount.toString(), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.width(6.dp))
                IconButton(onComments, enabled = post.moderationStatus != "pending") {
                    Icon(Icons.Rounded.ChatBubbleOutline, "Comments", tint = JaauKyaColors.Charcoal)
                }
                Text(post.commentCount.toString(), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.width(6.dp))
                IconButton(onShare) {
                    Icon(Icons.Rounded.Share, "Share story", tint = JaauKyaColors.Charcoal)
                }
                Spacer(Modifier.weight(1f))
                if (post.tripSummary != null) {
                    CoralPillButton("View plan", onPlan, soft = true, leadingIcon = Icons.Rounded.Route)
                }
            }

            // Caption & Collaborators
            Column(
                Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 12.dp)
                    .heightIn(max = if (expanded) 160.dp else 72.dp)
                    .verticalScroll(rememberScrollState(), enabled = expanded)
                    .clickable { expanded = !expanded },
            ) {
                Text(post.title, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                if (post.body != post.title) {
                    Text(
                        post.body, fontSize = 13.sp, color = JaauKyaColors.Muted,
                        maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ManagePostSheet(
    post: CommunityThread,
    circle: List<CircleContact>,
    aws: AwsGatewayClient,
    onDismiss: () -> Unit,
    onUpdated: (CommunityThread) -> Unit,
    onDeleted: (String) -> Unit,
    onError: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var title by remember(post.id) { mutableStateOf(post.title) }
    var caption by remember(post.id) { mutableStateOf(post.body) }
    var visibility by remember(post.id) { mutableStateOf(post.visibility) }
    val linked = remember(circle) { linkedGalleryFriends(circle) }
    val close = remember(circle) {
        mutableStateListOf<String>().apply {
            addAll(linked.filter { it.closeFriend }.mapNotNull { it.contactSub }.distinct())
        }
    }
    var confirmDelete by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete this story?") },
            text = { Text("This permanently removes the story from Jaau Kya?.") },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        aws.deleteThread(post.id)
                            .onSuccess { confirmDelete = false; onDeleted(post.id) }
                            .onFailure { onError(it.message ?: "Couldn’t delete story.") }
                        busy = false
                    }
                }) { Text("Delete", color = JaauKyaColors.StatusRed) }
            },
            dismissButton = { TextButton({ confirmDelete = false }) { Text("Cancel") } },
        )
    }

    ModalBottomSheet(onDismissRequest = { if (!busy) onDismiss() }) {
        Column(
            Modifier.fillMaxWidth().imePadding().padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Manage story", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
            OutlinedTextField(title, { title = it.take(140) }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Title / place") })
            OutlinedTextField(caption, { caption = it.take(1500) }, Modifier.fillMaxWidth(), minLines = 2, label = { Text("Caption") })
            Text("Visibility", fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                audiences.forEach { (id, label) ->
                    FilterChip(visibility == id, { visibility = id }, { Text(label) })
                }
            }
            if (visibility == "close_friends" && linked.isNotEmpty()) {
                ContactChips(linked, close, 100)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = { confirmDelete = true },
                    enabled = !busy,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = JaauKyaColors.StatusRed),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.DeleteOutline, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Delete")
                }
                Button(
                    enabled = !busy && title.trim().length >= 3 && caption.trim().length >= 3,
                    shape = CircleShape,
                    onClick = {
                        busy = true
                        scope.launch {
                            val audienceSubs = when (visibility) {
                                "close_friends" -> close.toList()
                                "friends" -> linked.mapNotNull { it.contactSub }
                                else -> null
                            }
                            aws.updateThread(
                                threadId = post.id,
                                title = title.trim(),
                                bodyText = caption.trim(),
                                visibility = visibility,
                                audienceSubs = audienceSubs,
                            ).onSuccess { onUpdated(it) }
                                .onFailure { onError(it.message ?: "Couldn’t update story.") }
                            busy = false
                        }
                    },
                    modifier = Modifier.weight(1f),
                ) { Text(if (busy) "Saving…" else "Save changes") }
            }
            Spacer(Modifier.height(14.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TripSummarySheet(plan: GalleryTrip, hasAlbum: Boolean, onAlbum: () -> Unit, close: () -> Unit) {
    ModalBottomSheet(onDismissRequest = close) {
        LazyColumn(contentPadding = PaddingValues(horizontal = 24.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                Text(plan.destination, style = MaterialTheme.typography.headlineSmall)
                Text("Trip highlights · ${plan.nights} nights", color = JaauKyaColors.Muted)
            }
            if (hasAlbum) item {
                CoralPillButton("Open shared album", onAlbum, soft = true, leadingIcon = Icons.Rounded.PhotoLibrary)
                Text("You’ll only see posts shared with you.", style = MaterialTheme.typography.bodySmall)
            }
            items(plan.stops) { stop ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatusPill("Day ${stop.day}", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                    Text(stop.title, Modifier.padding(start = 10.dp))
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CommentSheet(thread: CommunityThread, aws: AwsGatewayClient, close: () -> Unit, onAdded: () -> Unit) {
    val scope = rememberCoroutineScope()
    val comments = remember { mutableStateListOf<CommunityComment>() }
    var body by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(true) }
    LaunchedEffect(thread.id) {
        aws.fetchThreadComments(thread.id).onSuccess { comments.addAll(it) }.onFailure { error = it.message }
        busy = false
    }
    ModalBottomSheet(onDismissRequest = close) {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = 18.dp, vertical = 12.dp)) {
            Text("Comments", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let { Text(it, color = JaauKyaColors.StatusRed) }
            if (!busy && comments.isEmpty() && error == null) Text("Be the first to comment.", Modifier.padding(vertical = 12.dp), color = JaauKyaColors.Muted)
            LazyColumn(Modifier.weight(1f, fill = false)) {
                items(comments, key = { it.id }) {
                    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(14.dp)).background(JaauKyaColors.Canvas).padding(10.dp)) {
                        Text(it.authorName, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                        Text(it.body, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                    }
                }
            }
            OutlinedTextField(body, { body = it.take(600) }, modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
                shape = CircleShape,
                enabled = !busy, placeholder = { Text("Add a comment…") }, maxLines = 4, trailingIcon = {
                    IconButton(enabled = body.isNotBlank() && !busy, onClick = {
                        busy = true
                        scope.launch {
                            aws.createComment(thread.id, body.trim()).onSuccess {
                                comments.add(0, it)
                                body = ""
                                error = null
                                onAdded()
                            }.onFailure { error = it.message }
                            busy = false
                        }
                    }) { Icon(Icons.AutoMirrored.Rounded.Send, "Send comment") }
                })
        }
    }
}
