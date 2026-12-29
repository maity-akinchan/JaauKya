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
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.text.NumberFormat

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

    val localSpots by remember(region.code) { mutableStateOf(profileStore.loadLocalSpots()) }
    var catalogueLoaded by remember(region.code) { mutableStateOf(false) }
    var remoteSpots by remember(region.code) { mutableStateOf<List<Spot>>(emptyList()) }
    var userRatings by remember(region.code) { mutableStateOf(profileStore.loadUserRatings()) }
    val userHighlights by remember(region.code) { mutableStateOf(profileStore.loadUserHighlights()) }

    val localThreads by remember(region.code) { mutableStateOf(profileStore.loadLocalThreads()) }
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
        if (isSignedIn && aws.isConfigured) {
            planners = aws.fetchPlannerCount(region.code).getOrNull()
        }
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

    fun reportContent(targetType: String, targetId: String) {
        scope.launch {
            aws.submitReport(
                CreateReportRequest(
                    targetType = targetType,
                    targetId = targetId,
                    regionCode = region.code,
                    reason = "Flagged by community member for admin review",
                ),
            ).onSuccess {
                statusNotice = "Thank you — flagged for admin review."
            }.onFailure { err ->
                statusNotice = err.message ?: "Couldn't submit report right now"
            }
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        RegionHeroHeader(region = region, onBack = onBack)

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
                    text = "${NumberFormat.getIntegerInstance().format(count)}+ people have planned trips here",
                    fontSize = 13.sp,
                    color = JaauKyaColors.CoralDeep,
                    fontWeight = FontWeight.SemiBold,
                )
            }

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
                0 -> RegionPlansTab(
                    regionCode = region.code,
                    templates = templates,
                    onUseTemplateTrip = onUseTemplateTrip,
                )
                1 -> RegionSpotsTab(
                    visibleSpots = visibleSpots,
                    selectedCategory = selectedSpotCategory,
                    userRatings = userRatings,
                    onSelectCategory = { selectedSpotCategory = it },
                    onShowAddSpot = { showAddSpot = true },
                    onDiscoverNearby = {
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
                    onRateSpot = { spot, stars ->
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
                    onToggleSpotHighlight = { spot ->
                        scope.launch {
                            aws.toggleSpotHighlight(spot.id, spot = spot)
                                .onSuccess { updated ->
                                    remoteSpots = (listOf(updated) + remoteSpots).distinctBy { it.id }
                                    statusNotice = ""
                                }
                                .onFailure { statusNotice = it.message ?: "Couldn't save your changes, try again later" }
                        }
                    },
                    onReportSpot = { spot -> reportContent("spot", spot.id) },
                )
                2 -> RegionThreadsTab(
                    regionName = region.name,
                    threads = allThreads,
                    onStartThread = { showAddThread = true },
                    onOpenThread = { activeThread = it },
                    onReportThread = { thread -> reportContent("thread", thread.id) },
                )
                3 -> RegionEventsTab(
                    regionName = region.name,
                    isSignedIn = isSignedIn,
                    awsConfigured = aws.isConfigured,
                    eventsResponse = eventsResponse,
                    seededEvents = seededEvents,
                )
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
