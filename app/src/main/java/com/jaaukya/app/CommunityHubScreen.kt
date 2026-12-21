package com.jaaukya.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

internal val audiences = linkedMapOf(
    "public" to "Public", "friends" to "Friends", "close_friends" to "Close friends", "private" to "Only me"
)

private data class Author(val id: String, val name: String, val avatar: String?)

@Composable
fun GalleryScreen(
    regions: List<IndiaRegion>,
    openMyPhotos: Boolean,
    profile: UserProfile,
    circle: List<CircleContact>,
    trips: List<Trip>,
    aws: AwsGatewayClient,
) {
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
                author = owner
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
                    Icon(Icons.Rounded.AccountCircle, "My photos")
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
                    .onFailure { error = it.message ?: "Couldn’t load photos." }
                loading = false
            }
            fun like(post: CommunityThread) {
                if (post.id in pendingLikes) return
                pendingLikes.add(post.id)
                actions.launch {
                    aws.toggleThreadHelpful(post.id).onSuccess { (count, liked) ->
                        val index = posts.indexOfFirst { it.id == post.id }
                        if (index >= 0) posts[index] = posts[index].copy(liked = liked, likeCount = count)
                    }.onFailure { notice(it.message ?: "Couldn’t update your like.") }
                    pendingLikes.remove(post.id)
                }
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
                        IconButton({ revision++ }) { Icon(Icons.Rounded.Refresh, "Refresh photos") }
                        IconToggleButton(selectedPage == null, { selectedPage = null }) {
                            Icon(Icons.Rounded.GridView, "Photo grid")
                        }
                        IconToggleButton(selectedPage != null, {
                            if (posts.isNotEmpty()) selectedPage = grid.firstVisibleItemIndex.coerceAtMost(posts.lastIndex)
                        }, enabled = posts.isNotEmpty()) {
                            Icon(Icons.Rounded.ViewAgenda, "Swipe feed")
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
                            Text(if (query.isNotBlank()) "No matching stories" else "No photos here yet", Modifier.padding(12.dp), fontWeight = FontWeight.Bold)
                            CoralPillButton("Share a photo", { composing = true }, soft = true)
                        }
                    } else if (selectedPage == null) {
                        LazyVerticalGrid(GridCells.Fixed(3), state = grid,
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            itemsIndexed(posts, key = { _, post -> post.id }) { index, post ->
                                Box(Modifier.aspectRatio(.8f).clickable { selectedPage = index }) {
                                    GalleryPhoto(post.photoUrls.first(), post.title, Modifier.fillMaxSize(), thumbnail = true)
                                    if (post.moderationStatus == "pending") Text("In review", Modifier.background(Color.Black).padding(6.dp), color = Color.White)
                                    else if (post.photoUrls.size > 1 || post.visibility != "public") {
                                        Row(Modifier.align(Alignment.TopEnd).padding(5.dp)
                                            .background(Color.Black.copy(.55f), CircleShape).padding(5.dp)) {
                                            if (post.visibility != "public") Icon(Icons.Rounded.Lock,
                                                audiences[post.visibility], Modifier.size(15.dp), Color.White)
                                            if (post.photoUrls.size > 1) Icon(Icons.Rounded.Collections,
                                                "Album", Modifier.size(15.dp), Color.White)
                                        }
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
                            GallerySlide(post, regions.find { it.code == post.regionCode }?.name ?: post.regionCode,
                                onProfile = {
                                    region = null
                                    sharedAlbum = null
                                    author = Author(post.authorSub, post.authorName, post.authorAvatarUrl)
                                    selectedPage = null
                                },
                                onLike = { like(post) }, onComments = { comments = post },
                                onPlan = { plan = post },
                                onReport = {
                                    actions.launch {
                                        aws.submitReport(CreateReportRequest(targetType = "thread", targetId = post.id,
                                            regionCode = post.regionCode, reason = "Photo flagged for review"))
                                            .onSuccess { notice("Sent for review.") }
                                            .onFailure { notice(it.message ?: "Couldn’t report photo.") }
                                    }
                                })
                        }
                    }
                }
                SnackbarHost(snack, Modifier.align(Alignment.BottomCenter))
            }
        }
    }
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

@Composable
private fun GallerySlide(
    post: CommunityThread, region: String, onProfile: () -> Unit, onLike: () -> Unit,
    onComments: () -> Unit, onPlan: () -> Unit, onReport: () -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    var reporting by remember { mutableStateOf(false) }
    if (reporting) AlertDialog(
        onDismissRequest = { reporting = false }, title = { Text("Report this post?") },
        confirmButton = { TextButton({ reporting = false; onReport() }) { Text("Send for review") } },
        dismissButton = { TextButton({ reporting = false }) { Text("Cancel") } },
    )
    val album = rememberPagerState { post.photoUrls.size }
    Box(Modifier.fillMaxSize().background(JaauKyaColors.Charcoal)) {
        HorizontalPager(album, Modifier.fillMaxSize()) { photo ->
            GalleryPhoto(post.photoUrls[photo], post.title, Modifier.fillMaxSize())
        }
        if (post.photoUrls.size > 1) {
            Text("${album.currentPage + 1} / ${post.photoUrls.size}", Modifier.align(Alignment.TopEnd)
                .padding(14.dp).background(Color.Black.copy(.6f), CircleShape).padding(10.dp, 5.dp),
                color = Color.White, fontSize = 12.sp)
        }
        CompositionLocalProvider(LocalContentColor provides Color.White) {
            Column(Modifier.align(Alignment.BottomStart).fillMaxWidth()
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(.78f), Color.Black.copy(.93f))))
                .padding(start = 16.dp, end = 10.dp, top = 48.dp, bottom = 8.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f).clickable(onClick = onProfile), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(Author(post.authorSub, post.authorName, post.authorAvatarUrl))
                        Column(Modifier.padding(start = 8.dp)) {
                            Text(post.authorName, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("$region · ${audiences[post.visibility].orEmpty()}", fontSize = 12.sp)
                        }
                    }
                    IconButton({ reporting = true }) { Icon(Icons.Rounded.Flag, "Report photo") }
                }
                Column(Modifier.fillMaxWidth().heightIn(max = if (expanded) 180.dp else 112.dp)
                    .verticalScroll(rememberScrollState(), enabled = expanded)
                    .clickable { expanded = !expanded }.padding(top = 8.dp)) {
                    Text(post.title, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                    if (post.taggedNames.isNotEmpty()) Text("With ${post.taggedNames.joinToString()}", fontSize = 12.sp)
                    if (post.body != post.title) Text(post.body, fontSize = 14.sp,
                        maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (post.moderationStatus == "pending") Text("In review · Only you can see this") else Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onLike) {
                        Icon(if (post.liked) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                            if (post.liked) "Unlike" else "Like", tint = if (post.liked) JaauKyaColors.Coral else Color.White)
                    }
                    Text(post.likeCount.toString())
                    IconButton(onComments) { Icon(Icons.Rounded.ChatBubbleOutline, "Comments") }
                    Text(post.commentCount.toString())
                    }
                    Spacer(Modifier.weight(1f))
                    if (post.tripSummary != null) CoralPillButton("View plan", onPlan, soft = true, leadingIcon = Icons.Rounded.Route)
                }
            }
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
            Text("Comments", style = MaterialTheme.typography.titleLarge)
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let { Text(it, color = JaauKyaColors.StatusRed) }
            if (!busy && comments.isEmpty() && error == null) Text("Be the first to comment.", Modifier.padding(vertical = 12.dp))
            LazyColumn(Modifier.weight(1f, fill = false)) {
                items(comments, key = { it.id }) {
                    Text(it.authorName, Modifier.padding(top = 12.dp), fontWeight = FontWeight.Bold)
                    Text(it.body)
                }
            }
            OutlinedTextField(body, { body = it.take(600) }, modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
                enabled = !busy, placeholder = { Text("Add a comment") }, maxLines = 4, trailingIcon = {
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
