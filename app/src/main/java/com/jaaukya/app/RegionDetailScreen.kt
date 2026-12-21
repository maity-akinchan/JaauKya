package com.jaaukya.app

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch
import java.util.UUID

@Composable
fun RegionDetailScreen(
    region: IndiaRegion,
    profile: UserProfile,
    profileStore: LocalProfileStore,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onBack: () -> Unit,
    onUseTemplateTrip: (Trip) -> Unit,
    onLocalDataChanged: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    // Tabs: 0 = Plans, 1 = Spots, 2 = Community, 3 = Events
    var selectedSubTab by rememberSaveable(region.code) { mutableIntStateOf(0) }
    var selectedSpotCategory by rememberSaveable(region.code) { mutableStateOf("all") }

    var localSpots by remember(region.code) { mutableStateOf(profileStore.loadLocalSpots()) }
    var catalogueLoaded by remember(region.code) { mutableStateOf(false) }
    var remoteSpots by remember(region.code) { mutableStateOf<List<Spot>>(emptyList()) }
    var userRatings by remember(region.code) { mutableStateOf(profileStore.loadUserRatings()) }
    var userHighlights by remember(region.code) { mutableStateOf(profileStore.loadUserHighlights()) }

    var localThreads by remember(region.code) { mutableStateOf(profileStore.loadLocalThreads()) }
    var remoteThreads by remember(region.code) { mutableStateOf<List<CommunityThread>>(emptyList()) }
    var localComments by remember(region.code) { mutableStateOf(profileStore.loadLocalComments()) }

    var eventsResponse by remember(region.code) { mutableStateOf<UpcomingEventsResponse?>(null) }
    var statusNotice by remember(region.code) { mutableStateOf("") }
    var busy by remember(region.code) { mutableStateOf(false) }

    var showAddSpot by rememberSaveable(region.code) { mutableStateOf(false) }
    var showAddThread by rememberSaveable(region.code) { mutableStateOf(false) }
    var activeThread by remember(region.code) { mutableStateOf<CommunityThread?>(null) }

    var planners by remember(region.code, isSignedIn) { mutableStateOf<Long?>(null) }
    LaunchedEffect(region.code, isSignedIn) {
        if (isSignedIn && aws.isConfigured) planners = aws.fetchPlannerCount(region.code).getOrNull()
    }

    val templates = remember(region.code) {
        SeedRepository.templatesForRegion(context, region.code)
    }

    val allSpots = remember(region.code, localSpots, remoteSpots, catalogueLoaded, userRatings, userHighlights) {
        val base = SeedRepository.spotsForRegion(context, region.code, localSpots, userRatings, userHighlights)
        if (catalogueLoaded) remoteSpots else (remoteSpots + base).distinctBy { it.id }
    }
    val visibleSpots = remember(allSpots, selectedSpotCategory) {
        if (selectedSpotCategory == "all") allSpots
        else allSpots.filter { it.category.equals(selectedSpotCategory, ignoreCase = true) }
    }

    val allThreads = remember(region.code, localThreads, remoteThreads, localComments) {
        val base = SeedRepository.threadsForRegion(context, region.code, localThreads, localComments)
        (remoteThreads + base).distinctBy { it.id }
    }

    val seededEvents = remember(region.code) {
        SeedRepository.eventsForRegion(context, region.code)
    }

    LaunchedEffect(region.code, isSignedIn) {
        if (isSignedIn && aws.isConfigured) {
            aws.fetchRegionSpots(region.code, discover = false).onSuccess { remoteSpots = it; catalogueLoaded = true }
            aws.fetchRegionThreads(region.code).onSuccess { remoteThreads = it }
            aws.fetchUpcomingEvents(region.code).onSuccess { eventsResponse = it }
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        // Hero region vector art + floating back button
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(228.dp),
        ) {
            RegionVectorArt(
                region = region,
                circular = false,
                borderWidth = 0.dp,
                cornerRadius = 0.dp,
                modifier = Modifier.fillMaxSize(),
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CircleIconButton(
                    icon = Icons.Rounded.ArrowBackIosNew,
                    contentDescription = "Back to Explore",
                    onClick = onBack,
                )
                StatusPill(
                    text = if (region.type == "ut") "Union Territory" else "${region.macroZone} India",
                    backgroundColor = JaauKyaColors.SurfaceWhite,
                    contentColor = JaauKyaColors.Charcoal,
                )
            }
        }

        // Overlapping white sheet
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .offset(y = (-22).dp)
                .clip(RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp))
                .background(JaauKyaColors.SurfaceWhite)
                .padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                text = region.name,
                fontSize = 26.sp,
                fontWeight = FontWeight.ExtraBold,
                color = JaauKyaColors.Charcoal,
            )
            Text(
                text = "${region.capital} · Best ${region.bestMonths}",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = JaauKyaColors.Muted,
            )

            planners?.let { count ->
                Text(
                    text = "${java.text.NumberFormat.getIntegerInstance().format(count)}+ people have planned trips here",
                    fontSize = 13.sp, color = JaauKyaColors.CoralDeep, fontWeight = FontWeight.SemiBold,
                )
            }

            // Compact highlights row (max 3 chips)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                region.highlights.forEach { hl ->
                    AssistChip(
                        onClick = { AndroidIntegrations.openInMaps(context, "$hl, ${region.name}, India") },
                        label = { Text(hl) },
                        leadingIcon = { Icon(Icons.Rounded.Place, "Search Maps", Modifier.size(16.dp)) },
                    )
                }
            }

            if (statusNotice.isNotBlank()) {
                StatusPill(
                    text = statusNotice,
                    backgroundColor = JaauKyaColors.PastelCream,
                    contentColor = JaauKyaColors.StatusAmber,
                )
            }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)

            // Sub-navigation tabs
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                DarkFilterPill("Plans", selectedSubTab == 0, { selectedSubTab = 0 })
                DarkFilterPill("Spots (${allSpots.size})", selectedSubTab == 1, { selectedSubTab = 1 })
                DarkFilterPill("Community (${allThreads.size})", selectedSubTab == 2, { selectedSubTab = 2 })
                DarkFilterPill("Events", selectedSubTab == 3, { selectedSubTab = 3 })
            }

            when (selectedSubTab) {
                0 -> {
                    templates.forEach { tpl ->
                        Panel(containerColor = JaauKyaColors.PastelSky) {
                            StatusPill(
                                text = tpl.trip.category.ifBlank { "Curated Plan" },
                                backgroundColor = JaauKyaColors.SurfaceWhite,
                                contentColor = JaauKyaColors.CoralDeep,
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(tpl.trip.title, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                            Text(tpl.tagline, fontSize = 13.sp, color = JaauKyaColors.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(6.dp))
                            Text(
                                "${tpl.trip.dates} · ${tpl.trip.tasks.size} checks",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = JaauKyaColors.Charcoal,
                            )
                            Spacer(Modifier.height(12.dp))
                            CoralPillButton(
                                text = "Use this plan",
                                leadingIcon = Icons.Rounded.AddCircleOutline,
                                onClick = {
                                    val cloned = SeedRepository.createTripFromRegionTemplate(context, region.code)
                                    onUseTemplateTrip(cloned)
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }

                1 -> {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        CoralPillButton(
                            text = "Add spot",
                            leadingIcon = Icons.Rounded.AddLocationAlt,
                            onClick = { showAddSpot = true },
                            modifier = Modifier.weight(1f),
                        )
                        CoralPillButton(
                            text = "Discover nearby",
                            soft = true,
                            leadingIcon = Icons.Rounded.TravelExplore,
                            onClick = {
                                if (!isSignedIn || !aws.isConfigured) {
                                    statusNotice = "Showing curated & local spots. Sign in to discover more nearby places."
                                } else {
                                    busy = true
                                    statusNotice = ""
                                    scope.launch {
                                        aws.fetchRegionSpots(region.code, discover = true)
                                            .onSuccess {
                                                remoteSpots = it
                                                catalogueLoaded = true
                                                statusNotice = "Updated with nearby places in ${region.name}."
                                            }
                                            .onFailure {
                                                statusNotice = it.message ?: "Unable to fetch, try again later"
                                            }
                                        busy = false
                                    }
                                }
                            },
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        spotCategories.forEach { (key, label) ->
                            DarkFilterPill(label, selectedSpotCategory == key, { selectedSpotCategory = key })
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
                                onRate = { stars ->
                                    scope.launch {
                                        aws.rateSpot(spot.id, stars, spot = spot)
                                            .onSuccess { updated ->
                                                userRatings = userRatings + (spot.id to stars)
                                                remoteSpots = (listOf(updated) + remoteSpots).distinctBy { it.id }
                                                statusNotice = ""
                                            }
                                            .onFailure { statusNotice = it.message ?: "Couldn't save your changes, try again later" }
                                    }
                                },
                                onToggleHighlight = {
                                    scope.launch {
                                        aws.toggleSpotHighlight(spot.id, spot = spot)
                                            .onSuccess { updated ->
                                                remoteSpots = (listOf(updated) + remoteSpots).distinctBy { it.id }
                                                statusNotice = ""
                                            }
                                            .onFailure { statusNotice = it.message ?: "Couldn't save your changes, try again later" }
                                    }
                                },
                                onReport = {
                                    scope.launch {
                                        aws.submitReport(
                                            CreateReportRequest(
                                                targetType = "spot",
                                                targetId = spot.id,
                                                regionCode = region.code,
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
                    }
                }

                2 -> {
                    CoralPillButton(
                        text = "Start a discussion or tip",
                        leadingIcon = Icons.Rounded.EditNote,
                        onClick = { showAddThread = true },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    allThreads.forEach { thread ->
                        CommunityThreadCard(
                            thread = thread,
                            regionName = region.name,
                            onOpen = { activeThread = thread },
                            onReport = {
                                scope.launch {
                                    aws.submitReport(
                                        CreateReportRequest(
                                            targetType = "thread",
                                            targetId = thread.id,
                                            regionCode = region.code,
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
                }

                3 -> {
                    val activeEvents = eventsResponse?.events?.takeIf { it.isNotEmpty() } ?: seededEvents
                    val notice = eventsResponse?.notice
                        ?: if (!isSignedIn || !aws.isConfigured) {
                            "Showing curated seasonal & cultural calendar for ${region.name}."
                        } else null
                    if (!notice.isNullOrBlank()) {
                        StatusPill(
                            text = notice,
                            backgroundColor = JaauKyaColors.PastelCream,
                            contentColor = JaauKyaColors.StatusAmber,
                        )
                    }
                    eventsResponse?.aiOverview?.takeIf { it.isNotBlank() }?.let { overview ->
                        Panel(containerColor = JaauKyaColors.PastelSky) {
                            Text(overview, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                        }
                    }
                    activeEvents.forEach { event ->
                        Panel(containerColor = JaauKyaColors.Canvas) {
                            StatusPill(
                                text = "${event.category.replaceFirstChar { it.uppercase() }} · ${event.dateLabel}",
                                backgroundColor = JaauKyaColors.PastelMint,
                                contentColor = JaauKyaColors.StatusGreen,
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(event.title, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                            Text(event.venue, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Muted)
                            Spacer(Modifier.height(4.dp))
                            Text(event.summary, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(10.dp))
                            CoralPillButton(
                                text = "Add to calendar",
                                soft = true,
                                leadingIcon = Icons.Rounded.Event,
                                onClick = {
                                    AndroidIntegrations.addToCalendar(
                                        context = context,
                                        title = event.title,
                                        location = listOf(event.venue, region.name)
                                            .filter { it.isNotBlank() }
                                            .joinToString(", "),
                                        description = "${event.dateLabel}\n${event.summary}",
                                    )
                                },
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }

    if (showAddSpot) {
        AddSpotDialog(
            region = region,
            profile = profile,
            aws = aws,
            isSignedIn = isSignedIn,
            onDismiss = { showAddSpot = false },
            onCreated = { created ->
                remoteSpots = (listOf(created) + remoteSpots).distinctBy { it.id }
                onLocalDataChanged()
                showAddSpot = false
            },
        )
    }

    if (showAddThread) {
        AddThreadDialog(
            region = region,
            profile = profile,
            aws = aws,
            isSignedIn = isSignedIn,
            onDismiss = { showAddThread = false },
            onCreated = { created ->
                remoteThreads = (listOf(created) + remoteThreads).distinctBy { it.id }
                onLocalDataChanged()
                showAddThread = false
            },
        )
    }

    activeThread?.let { thread ->
        ThreadCommentsDialog(
            thread = thread,
            profile = profile,
            localComments = localComments[thread.id].orEmpty(),
            aws = aws,
            isSignedIn = isSignedIn,
            onDismiss = { activeThread = null },
            onCommentAdded = { comment ->
                localComments = profileStore.addLocalComment(comment)
                onLocalDataChanged()
            },
        )
    }
}

@Composable
private fun SpotCard(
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
                        chooserTitle = "Share spot", region = spot.regionCode,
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
private fun AddSpotDialog(
    region: IndiaRegion,
    profile: UserProfile,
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
                    val presignRes = aws.presignMedia(
                        scope = "spot",
                        targetId = region.code,
                        contentType = "image/jpeg",
                        fileSizeBytes = bytes.size,
                        fileName = "spot.jpg",
                    )
                    val presigned = presignRes.getOrNull()
                    if (presigned == null) {
                        error = presignRes.exceptionOrNull()?.message
                            ?: "Unable to upload photo right now, try again later"
                        busy = false
                        return@launch
                    }
                    val uploadRes = aws.uploadPhotoBytes(presigned.uploadUrl, "image/jpeg", bytes)
                    if (uploadRes.isFailure) {
                        error = uploadRes.exceptionOrNull()?.message
                            ?: "Unable to upload photo right now, try again later"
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
                    )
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

@Composable
fun AddThreadDialog(
    region: IndiaRegion,
    profile: UserProfile,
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
                    val presignRes = aws.presignMedia(
                        scope = "thread",
                        targetId = region.code,
                        contentType = "image/jpeg",
                        fileSizeBytes = bytes.size,
                        fileName = "thread.jpg",
                    )
                    val presigned = presignRes.getOrNull()
                    if (presigned == null) {
                        error = presignRes.exceptionOrNull()?.message
                            ?: "Unable to upload photo right now, try again later"
                        busy = false
                        return@launch
                    }
                    val uploadRes = aws.uploadPhotoBytes(presigned.uploadUrl, "image/jpeg", bytes)
                    if (uploadRes.isFailure) {
                        error = uploadRes.exceptionOrNull()?.message
                            ?: "Unable to upload photo right now, try again later"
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
                    )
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
    profile: UserProfile,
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
