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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
internal fun RegionSpotsTab(
    visibleSpots: List<Spot>,
    selectedCategory: String,
    userRatings: Map<String, Int>,
    onSelectCategory: (String) -> Unit,
    onShowAddSpot: () -> Unit,
    onDiscoverNearby: () -> Unit,
    onRateSpot: (Spot, Int) -> Unit,
    onToggleSpotHighlight: (Spot) -> Unit,
    onReportSpot: (Spot) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CoralPillButton(
            text = "Add spot",
            leadingIcon = Icons.Rounded.AddLocationAlt,
            onClick = onShowAddSpot,
            modifier = Modifier.weight(1f),
        )
        CoralPillButton(
            text = "Discover nearby",
            soft = true,
            leadingIcon = Icons.Rounded.TravelExplore,
            onClick = onDiscoverNearby,
        )
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        spotCategories.forEach { (key, label) ->
            DarkFilterPill(label, selectedCategory == key, { onSelectCategory(key) })
        }
    }

    if (visibleSpots.isEmpty()) {
        Panel(containerColor = JaauKyaColors.PastelCream) {
            Text("No spots in this category yet.", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        }
    } else {
        visibleSpots.forEach { spot ->
            SpotCard(
                spot = spot,
                userRating = userRatings[spot.id],
                onRate = { stars -> onRateSpot(spot, stars) },
                onToggleHighlight = { onToggleSpotHighlight(spot) },
                onReport = { onReportSpot(spot) },
            )
        }
    }
}

@Composable
internal fun SpotCard(
    spot: Spot,
    userRating: Int?,
    onRate: (Int) -> Unit,
    onToggleHighlight: () -> Unit,
    onReport: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    Panel(containerColor = JaauKyaColors.Canvas) {
        if (spot.photoUrls.isNotEmpty()) {
            AsyncLocalOrRemoteImage(
                pathOrUrl = spot.photoUrls.first(),
                contentDescription = spot.name,
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1.8f)
                    .clip(RoundedCornerShape(18.dp)),
            )
            Spacer(Modifier.height(10.dp))
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            StatusPill(
                text = spot.category.replaceFirstChar { it.uppercase() },
                backgroundColor = JaauKyaColors.PastelSky,
                contentColor = JaauKyaColors.Charcoal,
            )
            StatusPill(
                text = when {
                    spot.isCuratedStarter -> "Curated Highlight"
                    spot.source == "amazon-location" -> "Nearby Place"
                    else -> "Community"
                },
                backgroundColor = if (spot.isCuratedStarter) JaauKyaColors.PastelCream else JaauKyaColors.PastelMint,
                contentColor = if (spot.isCuratedStarter) JaauKyaColors.CoralDeep else JaauKyaColors.StatusGreen,
            )
            Spacer(Modifier.weight(1f))
            Text(
                text = if (spot.ratingCount > 0) "★ ${"%.1f".format(spot.averageRating)} (${spot.ratingCount})" else "New",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = if (spot.ratingCount > 0) JaauKyaColors.Charcoal else JaauKyaColors.Muted,
            )
            if (onReport != null) {
                IconButton(onClick = onReport, modifier = Modifier.size(28.dp)) {
                    Icon(
                        imageVector = Icons.Rounded.Flag,
                        contentDescription = "Report ${spot.name}",
                        tint = JaauKyaColors.Muted,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(spot.name, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
        Text(
            listOf(spot.city, spot.address).filter { it.isNotBlank() }.joinToString(" · "),
            fontSize = 12.sp,
            color = JaauKyaColors.Muted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(4.dp))
        Text(spot.summary, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                (1..5).forEach { stars ->
                    val filled = (userRating ?: 0) >= stars
                    Icon(
                        imageVector = if (filled) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = "Rate $stars stars",
                        tint = if (filled) JaauKyaColors.SunYellow else JaauKyaColors.Muted,
                        modifier = Modifier
                            .size(24.dp)
                            .clickable {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onRate(stars)
                            },
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            IconButton(
                onClick = {
                    AndroidIntegrations.openInMaps(
                        context = context,
                        label = listOf(spot.name, spot.city).filter { it.isNotBlank() }.joinToString(", "),
                        coordinates = spot.coordinates,
                    )
                },
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Map,
                    contentDescription = "Open ${spot.name} in Maps",
                    tint = JaauKyaColors.Muted,
                    modifier = Modifier.size(18.dp),
                )
            }
            IconButton(
                onClick = {
                    val shareText = buildString {
                        append(spot.name)
                        if (spot.city.isNotBlank()) append(" (${spot.city})")
                        append("\n${spot.summary}")
                    }
                    AndroidIntegrations.shareSpotOrTrip(
                        context = context,
                        text = shareText,
                        localPhotoPath = spot.photoUrls.firstOrNull(),
                        chooserTitle = "Share spot",
                        region = spot.regionCode,
                    )
                },
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Share,
                    contentDescription = "Share ${spot.name}",
                    tint = JaauKyaColors.Muted,
                    modifier = Modifier.size(18.dp),
                )
            }
            Spacer(Modifier.width(4.dp))
            CoralPillButton(
                text = if (spot.highlightedByUser == true) "Saved (${spot.highlightCount})" else "Save (${spot.highlightCount})",
                soft = spot.highlightedByUser != true,
                leadingIcon = Icons.Rounded.Bookmark,
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    onToggleHighlight()
                },
            )
        }
    }
}

@Composable
internal fun AddSpotDialog(
    region: IndiaRegion,
    @Suppress("UNUSED_PARAMETER") profile: UserProfile,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onDismiss: () -> Unit,
    onCreated: (Spot) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var name by rememberSaveable { mutableStateOf("") }
    var category by rememberSaveable { mutableStateOf("cafe") }
    var city by rememberSaveable { mutableStateOf(region.capital) }
    var address by rememberSaveable { mutableStateOf("") }
    var summary by rememberSaveable { mutableStateOf("") }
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
                .onFailure {
                    error = it.message ?: "Unable to read the selected photo."
                }
        }
    }

    Editor(
        title = "Add spot in ${region.name}",
        onDismiss = onDismiss,
        confirmLabel = if (busy) "Saving..." else "Save spot",
        onSave = {
            if (busy) return@Editor
            val mod = SeedRepository.moderateTextLocally("$name\n$summary\n$address")
            if (name.isBlank() || city.isBlank() || summary.trim().length < 3) {
                error = "Enter a name, city, and short description."
                return@Editor
            }
            if (!mod.approved) {
                error = mod.consumerMessage ?: "Please check your post wording and try again."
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
                        scope = "spot",
                        targetId = region.code,
                        contentType = "image/jpeg",
                        bytes = bytes,
                        fileName = "spot.jpg",
                    ).getOrElse { err ->
                        error = err.message ?: "Unable to upload photo right now, try again later"
                        busy = false
                        return@launch
                    }
                    mediaIds += presigned.mediaId
                }

                aws.createSpot(
                    CreateSpotRequest(
                        regionCode = region.code,
                        name = name.trim(),
                        category = category,
                        city = city.trim(),
                        address = address.trim(),
                        summary = summary.trim(),
                        mediaIds = mediaIds,
                    ),
                ).onSuccess { remote ->
                    val mergedPhotos = (remote.photoUrls + photoUrls).distinct()
                    onCreated(remote.copy(photoUrls = mergedPhotos))
                }.onFailure { err ->
                    error = err.message ?: "Couldn't save your changes, try again later"
                }
                busy = false
            }
        },
    ) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(120); error = "" },
            label = { Text("Spot name") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            spotCategories.drop(1).forEach { (key, label) ->
                DarkFilterPill(label, category == key, { category = key })
            }
        }
        OutlinedTextField(
            value = city,
            onValueChange = { city = it.take(80) },
            label = { Text("City / town") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = address,
            onValueChange = { address = it.take(200) },
            label = { Text("Area or address (optional)") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = summary,
            onValueChange = { summary = it.take(600); error = "" },
            label = { Text("What makes it worth visiting?") },
            minLines = 2,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
        )
        CoralPillButton(
            text = if (localPhotoPath == null) "Pick a photo" else "Change photo",
            soft = true,
            leadingIcon = Icons.Rounded.AddPhotoAlternate,
            onClick = {
                picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            },
        )
        localPhotoPath?.let { path ->
            AsyncLocalOrRemoteImage(
                pathOrUrl = path,
                contentDescription = "Selected photo",
                modifier = Modifier
                    .fillMaxWidth()
                    .height(110.dp)
                    .clip(RoundedCornerShape(14.dp)),
            )
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        if (error.isNotBlank()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
    }
}
