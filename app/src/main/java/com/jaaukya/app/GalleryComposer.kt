package com.jaaukya.app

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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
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

@Composable
internal fun GalleryComposer(
    regions: List<IndiaRegion>, initialRegion: IndiaRegion?, trips: List<Trip>, circle: List<CircleContact>,
    aws: AwsGatewayClient, modifier: Modifier, onDismiss: () -> Unit, onCreated: (CommunityThread) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var photos by remember { mutableStateOf<List<Uri>>(emptyList()) }
    var caption by remember { mutableStateOf("") }
    var place by remember { mutableStateOf("") }
    var region by remember { mutableStateOf(initialRegion) }
    var choosingRegion by remember { mutableStateOf(false) }
    var trip by remember { mutableStateOf<Trip?>(null) }
    var visibility by remember { mutableStateOf("private") }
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
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(8)) { selected ->
        val next = (photos + selected).distinct()
        if (next.size > 8) error = "Choose up to eight photos."
        photos = next.take(8)
    }
    BackHandler { if (!busy) onDismiss() }
    if (choosingRegion) RegionPicker(regions, false, { choosingRegion = false }) {
        region = it
        choosingRegion = false
    }
    Column(modifier.imePadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onDismiss, enabled = !busy) { Icon(Icons.Rounded.Close, "Cancel") }
            Text("New post", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
            Button(enabled = !busy && photos.isNotEmpty() && region != null &&
                (visibility != "close_friends" || close.size in 1..100) &&
                (visibility != "friends" || linked.size in 1..100),
                onClick = {
                    val selected = region ?: return@Button
                    val title = place.trim().ifBlank { selected.name }
                    val draft = CreateThreadRequest(
                        regionCode = selected.code, title = title, body = caption.trim().ifBlank { title },
                        postType = "spot_highlight", spotName = place.trim().ifBlank { null },
                        visibility = visibility, audienceSubs = when (visibility) {
                            "close_friends" -> close.toList()
                            "friends" -> linked.mapNotNull { it.contactSub }
                            else -> null
                        }, taggedSubs = tags.toList(), tripId = trip?.id,
                    )
                    if (draft.title.length < 3 || draft.body.length < 3) {
                        error = "Use at least three characters for the place and caption, or leave them blank."
                        return@Button
                    }
                    error = null
                    progress = "Preparing photos…"
                    scope.launch {
                        try {
                            val ids = photos.mapIndexed { index, uri ->
                                progress = "Uploading photo ${index + 1} of ${photos.size}…"
                                val bytes = galleryJpeg(context, uri)
                                val media = aws.presignMedia("thread", selected.code, "image/jpeg",
                                    bytes.size, "photo.jpg").getOrThrow()
                                aws.uploadPhotoBytes(media.uploadUrl, "image/jpeg", bytes).getOrThrow()
                                media.mediaId
                            }
                            progress = "Publishing…"
                            onCreated(aws.createThread(draft.copy(mediaIds = ids)).getOrThrow())
                        } catch (e: Exception) {
                            error = if (e is com.jaaukya.app.network.ConsumerApiException) e.message
                                else "Couldn’t prepare this photo. Try another image."
                        } finally { progress = null }
                    }
                }) { Text(if (visibility == "private") "Save" else "Share") }
        }
        if (busy) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
            Text(progress.orEmpty(), Modifier.padding(10.dp))
            return@Column
        }
        error?.let { Text(it, color = JaauKyaColors.StatusRed) }
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                photos.forEach { uri ->
                    Box(Modifier.size(116.dp).clip(RoundedCornerShape(16.dp))) {
                        GalleryPhoto(uri.toString(), "Photo preview", Modifier.fillMaxSize(), thumbnail = true)
                        IconButton({ photos = photos - uri }, Modifier.align(Alignment.TopEnd)
                            .background(JaauKyaColors.SurfaceWhite, CircleShape).size(36.dp)) {
                            Icon(Icons.Rounded.Close, "Remove photo")
                        }
                    }
                }
                if (photos.size < 8) {
                    Surface(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                        color = JaauKyaColors.PastelSky, shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.width(if (photos.isEmpty()) 260.dp else 116.dp).height(116.dp)) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                            Icon(Icons.Rounded.AddPhotoAlternate, null)
                            Text("Add photos", style = MaterialTheme.typography.labelLarge)
                            Text("${photos.size} / 8", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            OutlinedButton({ choosingRegion = true }, Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Place, null)
                Text(region?.name ?: "Choose a state or union territory")
            }
            OutlinedTextField(place, { place = it.take(120) }, Modifier.fillMaxWidth(), singleLine = true,
                label = { Text("Place or title (optional)") })
            OutlinedTextField(caption, { caption = it.take(1500) }, Modifier.fillMaxWidth(), minLines = 2,
                label = { Text("Caption (optional)") })
            Text("Who can see this?", style = MaterialTheme.typography.titleMedium)
            audiences.entries.chunked(2).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { (id, label) ->
                        FilterChip(visibility == id, { visibility = id }, { Text(label) }, Modifier.weight(1f))
                    }
                }
            }
            if (visibility == "private") Text("Only you can see this post in My photos.",
                style = MaterialTheme.typography.bodySmall)
            if (visibility == "friends" || visibility == "close_friends") {
                Text(when {
                    linked.isEmpty() -> "Add a linked contact in Profile to share with friends."
                    visibility == "friends" -> "All linked friends in your circle (${linked.size})."
                    else -> "Select up to 100 people from your circle."
                }, style = MaterialTheme.typography.bodySmall)
                if (visibility == "close_friends") ContactChips(linked, close, 100)
            }
            if (linked.isNotEmpty()) {
                Text("Tag friends", style = MaterialTheme.typography.titleMedium)
                Text("Tagged names appear on this post. Tags don’t change who can see it.",
                    style = MaterialTheme.typography.bodySmall)
                ContactChips(linked, tags, 12)
            }
            if (trips.isNotEmpty()) {
                Text("Share trip highlights", style = MaterialTheme.typography.titleMedium)
                Text("Viewers will see the destination, number of nights and up to 12 food or sightseeing stops.",
                    style = MaterialTheme.typography.bodySmall)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    trips.forEach { item ->
                        FilterChip(trip == item, {
                            trip = if (trip == item) null else item
                            if (region == null) region = regions.find { it.code == item.regionCode }
                        }, { Text(item.title.ifBlank { item.destination }) })
                    }
                }
                trip?.let { chosen ->
                    Text("${chosen.destination} · ${chosen.plan.nights} nights")
                    chosen.plan.itinerary.filter { it.category in listOf("food", "sightseeing") }.take(12).forEach {
                        Text("Day ${it.day} · ${it.title}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            Spacer(Modifier.height(18.dp))
        }
    }
}

@Composable
private fun ContactChips(contacts: List<CircleContact>, selected: MutableList<String>, limit: Int) {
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
