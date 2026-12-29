package com.jaaukya.app.ui.components

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RegionPicker(
    regions: List<IndiaRegion>, allowAll: Boolean, onDismiss: () -> Unit, onSelect: (IndiaRegion?) -> Unit,
) {
    var search by remember { mutableStateOf("") }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.padding(horizontal = 18.dp).imePadding()) {
            OutlinedTextField(search, { search = it }, Modifier.fillMaxWidth(), singleLine = true,
                leadingIcon = { Icon(Icons.Rounded.Search, null) }, label = { Text("Search states and union territories") })
            val matches = regions.filter {
                it.name.contains(search.trim(), true) || it.capital.contains(search.trim(), true) ||
                    it.code.equals(search.trim(), true)
            }
            LazyColumn {
                if (allowAll) item {
                    ListItem({ Text("All India") }, Modifier.clickable { onSelect(null) },
                        leadingContent = { Icon(Icons.Rounded.Public, null) })
                }
                items(matches, key = { it.code }) { item ->
                    ListItem({ Text(item.name) }, Modifier.clickable { onSelect(item) },
                        supportingContent = { Text(item.capital) },
                        leadingContent = { RegionVectorArt(item, circular = true, borderWidth = 0.dp, modifier = Modifier.size(38.dp)) })
                }
                if (matches.isEmpty()) item { Text("No matching region", Modifier.padding(16.dp)) }
            }
        }
    }
}

private data class PickedMedia(val uri: Uri, val isVideo: Boolean)

@Composable
internal fun GalleryComposer(
    regions: List<IndiaRegion>, initialRegion: IndiaRegion?, trips: List<Trip>, circle: List<CircleContact>,
    aws: AwsGatewayClient, modifier: Modifier, onDismiss: () -> Unit, onCreated: (CommunityThread) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var mediaItems by remember { mutableStateOf<List<PickedMedia>>(emptyList()) }
    var postAsCarousel by remember { mutableStateOf(true) }
    var caption by remember { mutableStateOf("") }
    var place by remember { mutableStateOf("") }
    var region by remember { mutableStateOf(initialRegion ?: regions.firstOrNull()) }
    var choosingRegion by remember { mutableStateOf(false) }
    var trip by remember { mutableStateOf<Trip?>(null) }
    var visibility by remember { mutableStateOf("public") }
    val close = remember(circle) {
        mutableStateListOf<String>().apply {
            addAll(linkedGalleryFriends(circle).filter { it.closeFriend }.mapNotNull { it.contactSub }.distinct())
        }
    }
    val tags = remember { mutableStateListOf<String>() }
    val linked = linkedGalleryFriends(circle)
    var error by remember { mutableStateOf<String?>(null) }
    var progress by remember { mutableStateOf<String?>(null) }
    val busy = progress != null

    val galleryPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(8)) { selected ->
        if (selected.isEmpty()) return@rememberLauncherForActivityResult
        val additions = selected.map { uri ->
            val mime = context.contentResolver.getType(uri).orEmpty()
            PickedMedia(uri, mime.startsWith("video/"))
        }
        val combined = (mediaItems + additions).distinctBy { it.uri }
        if (combined.size > 8) error = "You can pick up to 8 photos or videos."
        mediaItems = combined.take(8)
    }

    // Automatically open the system gallery picker once when composer opens with no media yet
    var autoOpened by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!autoOpened && mediaItems.isEmpty()) {
            autoOpened = true
            galleryPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
        }
    }

    BackHandler { if (!busy) onDismiss() }
    if (choosingRegion) RegionPicker(regions, false, { choosingRegion = false }) {
        region = it
        choosingRegion = false
    }

    Column(modifier.imePadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CircleIconButton(Icons.Rounded.Close, "Cancel", { if (!busy) onDismiss() })
            Column(Modifier.weight(1f)) {
                Text("Create story", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                Text(
                    if (mediaItems.isEmpty()) "Choose photos or videos from your gallery"
                    else "${mediaItems.size} selected · ${if (mediaItems.size > 1 && !postAsCarousel) "Individual posts" else "Carousel"}",
                    fontSize = 12.sp, color = JaauKyaColors.Muted,
                )
            }
            Button(
                shape = CircleShape,
                enabled = !busy && mediaItems.isNotEmpty() && region != null &&
                    (visibility != "close_friends" || close.size in 1..100) &&
                    (visibility != "friends" || linked.size in 1..100),
                onClick = {
                    val selected = region ?: return@Button
                    val title = place.trim().ifBlank { selected.name }
                    val baseDraft = CreateThreadRequest(
                        regionCode = selected.code,
                        title = title,
                        body = caption.trim().ifBlank { title },
                        postType = "spot_highlight",
                        spotName = place.trim().ifBlank { null },
                        visibility = visibility,
                        audienceSubs = when (visibility) {
                            "close_friends" -> close.toList()
                            "friends" -> linked.mapNotNull { it.contactSub }
                            else -> null
                        },
                        taggedSubs = tags.toList(),
                        tripId = trip?.id,
                    )
                    if (baseDraft.title.length < 3 || baseDraft.body.length < 3) {
                        error = "Use at least 3 characters for place and caption, or leave them blank."
                        return@Button
                    }
                    error = null
                    progress = "Preparing media…"
                    scope.launch {
                        try {
                            val uploadedIds = mediaItems.mapIndexed { index, item ->
                                progress = "Uploading ${if (item.isVideo) "video" else "photo"} ${index + 1} of ${mediaItems.size}…"
                                val mime = if (item.isVideo) "video/mp4" else "image/jpeg"
                                val fileName = if (item.isVideo) "story.mp4" else "story.jpg"
                                val bytes = if (item.isVideo) galleryVideoBytes(context, item.uri) else galleryJpeg(context, item.uri)
                                val media = aws.uploadMedia("thread", selected.code, mime, bytes, fileName).getOrThrow()
                                media.mediaId
                            }
                            if (postAsCarousel || uploadedIds.size == 1) {
                                progress = "Publishing story…"
                                val created = aws.createThread(baseDraft.copy(mediaIds = uploadedIds)).getOrThrow()
                                onCreated(created)
                            } else {
                                var last: CommunityThread? = null
                                uploadedIds.forEachIndexed { idx, mediaId ->
                                    progress = "Publishing post ${idx + 1} of ${uploadedIds.size}…"
                                    last = aws.createThread(baseDraft.copy(mediaIds = listOf(mediaId))).getOrThrow()
                                }
                                onCreated(requireNotNull(last))
                            }
                        } catch (e: Exception) {
                            error = if (e is com.jaaukya.app.data.network.ConsumerApiException) e.message
                                else e.message ?: "Couldn’t prepare this media. Try another photo or MP4 video."
                        } finally {
                            progress = null
                        }
                    }
                },
            ) { Text(if (visibility == "private") "Save" else "Share") }
        }

        if (busy) {
            Spacer(Modifier.height(12.dp))
            LinearProgressIndicator(Modifier.fillMaxWidth())
            Text(progress.orEmpty(), Modifier.padding(10.dp), fontWeight = FontWeight.SemiBold)
            return@Column
        }
        error?.let {
            Spacer(Modifier.height(6.dp))
            Text(it, color = JaauKyaColors.StatusRed, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }

        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(top = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // Visual Gallery Picker Strip
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Gallery", Modifier.weight(1f), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                    TextButton(onClick = {
                        galleryPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                    }) {
                        Icon(Icons.Rounded.PhotoLibrary, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(if (mediaItems.isEmpty()) "Open gallery" else "Add more (${mediaItems.size}/8)")
                    }
                }
                if (mediaItems.isEmpty()) {
                    Surface(
                        onClick = { galleryPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) },
                        color = JaauKyaColors.PastelCream,
                        shape = RoundedCornerShape(20.dp),
                        modifier = Modifier.fillMaxWidth().height(150.dp),
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                            Icon(Icons.Rounded.Collections, null, Modifier.size(40.dp), tint = JaauKyaColors.Coral)
                            Spacer(Modifier.height(8.dp))
                            Text("Tap to browse photos & videos", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                            Text("Pick up to 8 items — post as carousel or individual", fontSize = 12.sp, color = JaauKyaColors.Muted)
                        }
                    }
                } else {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        mediaItems.forEachIndexed { idx, item ->
                            Box(Modifier.size(124.dp).clip(RoundedCornerShape(18.dp)).background(JaauKyaColors.PastelSky)) {
                                if (item.isVideo) {
                                    Box(Modifier.fillMaxSize().background(JaauKyaColors.Charcoal.copy(0.85f)), contentAlignment = Alignment.Center) {
                                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                            Icon(Icons.Rounded.PlayCircleFilled, "Video", Modifier.size(38.dp), tint = Color.White)
                                            Text("Video ${idx + 1}", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                } else {
                                    GalleryPhoto(item.uri.toString(), "Selected photo", Modifier.fillMaxSize(), thumbnail = true)
                                }
                                Surface(
                                    onClick = { mediaItems = mediaItems.filterNot { it.uri == item.uri } },
                                    shape = CircleShape,
                                    color = Color.Black.copy(0.6f),
                                    modifier = Modifier.align(Alignment.TopEnd).padding(6.dp).size(26.dp),
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(Icons.Rounded.Close, "Remove", Modifier.size(16.dp), tint = Color.White)
                                    }
                                }
                            }
                        }
                    }
                    if (mediaItems.size > 1) {
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = postAsCarousel,
                                onClick = { postAsCarousel = true },
                                label = { Text("Carousel (1 post)") },
                                leadingIcon = { Icon(Icons.Rounded.ViewCarousel, null, Modifier.size(16.dp)) },
                                modifier = Modifier.weight(1f),
                            )
                            FilterChip(
                                selected = !postAsCarousel,
                                onClick = { postAsCarousel = false },
                                label = { Text("Individual (${mediaItems.size})") },
                                leadingIcon = { Icon(Icons.Rounded.GridView, null, Modifier.size(16.dp)) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }

            // Story Details
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Text("Story details", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    caption, { caption = it.take(1500) },
                    Modifier.fillMaxWidth(), minLines = 2,
                    shape = RoundedCornerShape(16.dp),
                    label = { Text("Write a caption…") },
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        place, { place = it.take(120) },
                        Modifier.weight(1f), singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        label = { Text("Location / title") },
                    )
                    Surface(
                        onClick = { choosingRegion = true },
                        shape = RoundedCornerShape(16.dp),
                        color = JaauKyaColors.PastelSky,
                        modifier = Modifier.height(56.dp),
                    ) {
                        Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.Place, null, Modifier.size(18.dp), tint = JaauKyaColors.Coral)
                            Spacer(Modifier.width(4.dp))
                            Text(region?.name?.take(12) ?: "State", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            }

            // Audience & Collaborators
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Text("Visibility", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                Spacer(Modifier.height(6.dp))
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    audiences.forEach { (id, label) ->
                        FilterChip(visibility == id, { visibility = id }, { Text(label) })
                    }
                }
                if (visibility == "close_friends") {
                    Spacer(Modifier.height(6.dp))
                    if (linked.isEmpty()) Text("Connect with friends in Connect to share with close friends.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                    else ContactChips(linked, close, 100)
                }
                if (linked.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Tag collaborators", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                    Text("Collaborators are credited alongside you on this story.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                    Spacer(Modifier.height(6.dp))
                    ContactChips(linked, tags, 12)
                }
            }

            if (trips.isNotEmpty()) {
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text("Attach trip highlight (optional)", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                    Spacer(Modifier.height(6.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        trips.forEach { item ->
                            FilterChip(trip == item, {
                                trip = if (trip == item) null else item
                                if (region == null) region = regions.find { it.code == item.regionCode }
                            }, { Text(item.title.ifBlank { item.destination }) })
                        }
                    }
                }
            }
            Spacer(Modifier.height(18.dp))
        }
    }
}

@Composable
internal fun ContactChips(contacts: List<CircleContact>, selected: MutableList<String>, limit: Int) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        contacts.forEach { contact ->
            val id = requireNotNull(contact.contactSub)
            FilterChip(id in selected, { if (!selected.remove(id)) selected.add(id) },
                { Text(contact.displayName) }, enabled = id in selected || selected.size < limit)
        }
    }
}

internal fun linkedGalleryFriends(circle: List<CircleContact>) = circle.filter {
    it.status == "active" && it.relation == "friend" && !it.contactSub.isNullOrBlank()
}.distinctBy { it.contactSub }
