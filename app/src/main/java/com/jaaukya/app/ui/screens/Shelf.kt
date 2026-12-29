package com.jaaukya.app.ui.screens

import com.jaaukya.app.*
import com.jaaukya.app.R
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun TripShelf(
    trips: List<Trip>,
    isSignedIn: Boolean,
    userName: String,
    homeCity: String = "",
    aws: com.jaaukya.app.data.network.AwsGatewayClient? = null,
    openNearby: (String) -> Unit = {},
    regions: List<IndiaRegion> = emptyList(),
    onOpenTrip: (Trip) -> Unit,
    onCreateTrip: () -> Unit,
    onOpenProfile: () -> Unit,
    onExploreRegions: () -> Unit = {},
    onOpenNotices: () -> Unit = {},
    avatarUrl: String? = null,
    isParentMode: Boolean = false,
    onSwitchMode: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val nearby = rememberHomeLocation(aws, trips)
    var query by rememberSaveable { mutableStateOf("") }
    var selectedCategory by rememberSaveable { mutableStateOf("All") }

    val filtered = remember(trips, query, selectedCategory) {
        trips.filter { trip ->
            val matchesCategory = selectedCategory == "All" ||
                trip.category.equals(selectedCategory, ignoreCase = true)
            val matchesQuery = query.isBlank() || listOf(
                trip.title,
                trip.origin,
                trip.destination,
                trip.dates,
            ).any { it.contains(query.trim(), ignoreCase = true) }
            matchesCategory && matchesQuery
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        // Header row matching left/right reference mockup
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Image(
                painter = painterResource(R.drawable.ic_jaaukya_logo),
                contentDescription = "Jaau Kya? logo",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(12.dp)),
            )
            Column(Modifier.weight(1f)) {
                Text(
                    text = if (nearby.city != null) "Near" else if (homeCity.isNotBlank()) "Home city" else "Explore",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    color = JaauKyaColors.Muted,
                )
                Row(
                    modifier = Modifier.clickable(onClick = nearby.refresh),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = nearby.city ?: homeCity.ifBlank { "India" },
                        modifier = Modifier.weight(1f, fill = false), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Icon(
                        Icons.Rounded.MyLocation,
                        contentDescription = "Refresh location",
                        tint = JaauKyaColors.Charcoal,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
            if (onSwitchMode != null) {
                ModeToggleSwitch(
                    isGuardianMode = isParentMode,
                    onToggle = { onSwitchMode(if (isParentMode) "traveler" else "parent") },
                )
            }
            CircleIconButton(
                icon = Icons.Rounded.Notifications,
                contentDescription = "Notifications",
                onClick = onOpenNotices,
            )
            Surface(
                onClick = onOpenProfile,
                modifier = Modifier.size(42.dp),
                shape = CircleShape,
                color = JaauKyaColors.CoralSoft,
            ) {
                Box(contentAlignment = Alignment.Center) {
                    if (avatarUrl?.startsWith("https://") == true) {
                        GalleryPhoto(avatarUrl, userName, Modifier.fillMaxSize(), thumbnail = true)
                    } else {
                        Text(
                            text = userName.take(1).uppercase().ifBlank { "J" },
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 15.sp,
                            color = JaauKyaColors.Charcoal,
                        )
                    }
                }
            }
        }

        NearbyHomeRow(nearby, onOpenTrip, openNearby)

        // Always-visible pill search bar + circular "+" quick add button
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .clip(CircleShape)
                    .background(JaauKyaColors.SearchFill)
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(
                    Icons.Rounded.Search,
                    contentDescription = null,
                    tint = JaauKyaColors.Muted,
                    modifier = Modifier.size(20.dp),
                )
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (query.isEmpty()) {
                        Text("Search trips", color = JaauKyaColors.Muted, fontSize = 14.sp)
                    }
                    BasicTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        textStyle = TextStyle(
                            color = JaauKyaColors.Charcoal,
                            fontSize = 14.sp,
                            fontFamily = JakartaFont,
                            fontWeight = FontWeight.Medium,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (query.isNotEmpty()) {
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = "Clear search",
                        tint = JaauKyaColors.Muted,
                        modifier = Modifier
                            .size(18.dp)
                            .clickable { query = "" },
                    )
                }
            }
            CircleIconButton(
                icon = Icons.Rounded.Add,
                contentDescription = "New trip",
                onClick = onCreateTrip,
                containerColor = JaauKyaColors.SurfaceWhite,
                iconTint = JaauKyaColors.Charcoal,
            )
        }

        // Horizontal category pills with solid dark charcoal selected pill
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            tripCategories.forEach { category ->
                DarkFilterPill(
                    label = category,
                    selected = selectedCategory == category,
                    onClick = { selectedCategory = category },
                )
            }
        }

        if (filtered.isEmpty()) {
            Panel(containerColor = JaauKyaColors.PastelCream) {
                Text(
                    text = if (trips.isEmpty()) "Start your first trip plan" else "No matching trips",
                    fontWeight = FontWeight.Bold,
                    fontSize = 17.sp,
                    color = JaauKyaColors.Charcoal,
                )
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CoralPillButton(text = "Create trip", onClick = onCreateTrip)
                    if (trips.isEmpty()) {
                        CoralPillButton(text = "Explore plans", soft = true, onClick = onExploreRegions)
                    }
                }
            }
        } else {
            // Featured trip section (Mockup Left)
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Next Trip",
                    modifier = Modifier.weight(1f),
                    fontSize = 20.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
                Text(
                    text = "${filtered.size} planned ›",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = JaauKyaColors.Coral,
                )
            }

            FeaturedTripCard(
                trip = filtered.first(),
                region = regions.firstOrNull { it.code == filtered.first().regionCode },
                onOpen = { onOpenTrip(filtered.first()) },
            )

            // 2-column "My Trips" grid (Mockup Right)
            if (filtered.size > 1) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "My Trips",
                        modifier = Modifier.weight(1f),
                        fontSize = 20.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text(
                        text = "+ New ›",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Coral,
                        modifier = Modifier.clickable(onClick = onCreateTrip),
                    )
                }

                val pastels = listOf(
                    JaauKyaColors.PastelSky,
                    JaauKyaColors.PastelMint,
                    JaauKyaColors.PastelCream,
                )
                filtered.drop(1).chunked(2).forEachIndexed { rowIdx, pair ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        pair.forEachIndexed { colIdx, trip ->
                            CompactTripGridCard(
                                trip = trip,
                                region = regions.firstOrNull { it.code == trip.regionCode },
                                background = pastels[(rowIdx * 2 + colIdx) % pastels.size],
                                onOpen = { onOpenTrip(trip) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
    }
}

@Composable
private fun FeaturedTripCard(
    trip: Trip,
    region: IndiaRegion?,
    onOpen: () -> Unit,
) {
    val answered = trip.tasks.size - trip.open.size
    val perPerson = trip.cost.shares.firstOrNull()?.let { money(it) } ?: "Add quotes"
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(30.dp))
            .background(JaauKyaColors.PastelSky)
            .clickable(onClick = onOpen)
            .padding(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            StatusPill(
                text = "$answered/${trip.tasks.size} checks",
                backgroundColor = JaauKyaColors.SurfaceWhite,
                contentColor = JaauKyaColors.Charcoal,
                icon = Icons.Rounded.CheckCircle,
                modifier = Modifier.align(Alignment.TopStart),
            )
            if (region != null && trip.isPredefined) {
                RegionVectorArt(
                    region = region,
                    modifier = Modifier
                        .padding(top = 8.dp)
                        .size(162.dp)
                        .align(Alignment.TopCenter),
                    borderWidth = 4.dp,
                )
            } else {
                ArchedArt(
                    artRes = art(trip.art),
                    contentDescription = trip.destination,
                    modifier = Modifier
                        .padding(top = 8.dp)
                        .size(162.dp)
                        .align(Alignment.TopCenter),
                    borderWidth = 4.dp,
                )
            }
            CircleIconButton(
                icon = Icons.Rounded.Favorite,
                contentDescription = "Family card ready",
                onClick = onOpen,
                iconTint = JaauKyaColors.Coral,
                modifier = Modifier.align(Alignment.TopEnd),
            )
        }
        Spacer(Modifier.height(14.dp))
        Text(
            text = trip.title,
            fontSize = 23.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(3.dp))
        Text(
            text = listOf(trip.origin, trip.destination).filter(String::isNotBlank).joinToString(" → "),
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = JaauKyaColors.Muted,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = "${trip.dates.ifBlank { "Dates open" }}  ·  $perPerson each",
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = JaauKyaColors.Charcoal,
        )
        Spacer(Modifier.height(14.dp))
        CoralPillButton(
            text = "Show details",
            onClick = onOpen,
            modifier = Modifier.widthIn(min = 160.dp),
        )
    }
}

@Composable
private fun CompactTripGridCard(
    trip: Trip,
    region: IndiaRegion?,
    background: Color,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(26.dp))
            .background(background)
            .clickable(onClick = onOpen)
            .padding(horizontal = 12.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (region != null && trip.isPredefined) {
            RegionVectorArt(
                region = region,
                modifier = Modifier.size(104.dp),
                borderWidth = 3.dp,
            )
        } else {
            ArchedArt(
                artRes = art(trip.art),
                contentDescription = trip.destination,
                modifier = Modifier.size(104.dp),
                borderWidth = 3.dp,
            )
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = trip.title,
            fontSize = 16.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(2.dp))
        Text(
            text = trip.origin.ifBlank { trip.destination },
            fontSize = 12.sp,
            color = JaauKyaColors.Muted,
            maxLines = 1,
        )
        Text(
            text = trip.dates.ifBlank { "Dates open" },
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = JaauKyaColors.Charcoal,
            maxLines = 1,
            modifier = Modifier.padding(top = 3.dp),
        )
        Spacer(Modifier.height(10.dp))
        CoralPillButton(
            text = "Show details",
            onClick = onOpen,
            soft = true,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

/**
 * Trip Detail Screen matching the middle mockup:
 * Full-bleed illustrated header -> overlapping rounded white sheet ->
 * Route Sketch + Trip Snapshot side-by-side cards (ZERO external weather APIs) ->
 * Travel / Stay / Checks icon pills -> presenter avatar row + Show my family CTA.
 */
@Composable
fun TripDetailScreen(
    trip: Trip,
    region: IndiaRegion? = null,
    aws: com.jaaukya.app.data.network.AwsGatewayClient? = null,
    onBack: () -> Unit,
    onEditTrip: () -> Unit,
    onUpdate: (Trip) -> Unit,
    onNavigateTab: (Int) -> Unit,
    onInvite: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    var showGroupEditor by rememberSaveable(trip.id) { mutableStateOf(false) }
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val answered = trip.tasks.size - trip.open.size
    val perPerson = trip.cost.shares.firstOrNull()?.let { money(it) } ?: "Add quotes"
    val coordinator = trip.people.firstOrNull()?.name ?: "You"

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        // Hero illustration + floating circular top controls
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(250.dp),
        ) {
            when {
                !trip.heroPhotoUrl.isNullOrBlank() -> AsyncLocalOrRemoteImage(
                    pathOrUrl = trip.heroPhotoUrl,
                    contentDescription = trip.destination,
                    modifier = Modifier.fillMaxSize(),
                )
                region != null && trip.isPredefined -> RegionVectorArt(
                    region = region,
                    circular = false,
                    borderWidth = 0.dp,
                    cornerRadius = 0.dp,
                    modifier = Modifier.fillMaxSize(),
                )
                else -> Image(
                    painter = painterResource(art(trip.art)),
                    contentDescription = trip.destination,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CircleIconButton(
                    icon = Icons.Rounded.ArrowBackIosNew,
                    contentDescription = "All trips",
                    onClick = onBack,
                )
                CircleIconButton(
                    icon = Icons.Rounded.Edit,
                    contentDescription = "Edit trip",
                    onClick = onEditTrip,
                )
            }
        }

        // Overlapping white rounded sheet
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .offset(y = (-24).dp)
                .clip(RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp))
                .background(JaauKyaColors.SurfaceWhite)
                .padding(horizontal = 20.dp, vertical = 22.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = trip.title,
                    fontSize = 27.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = listOf(
                        listOf(trip.origin, trip.destination).filter(String::isNotBlank).joinToString(" → "),
                        trip.dates.ifBlank { "Dates open" },
                    ).filter(String::isNotBlank).joinToString("  ·  "),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = JaauKyaColors.Muted,
                    textAlign = TextAlign.Center,
                )
                if (trip.reason.isNotBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = trip.reason,
                        fontSize = 13.sp,
                        color = JaauKyaColors.Muted,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            // First-page interactive Trip Map & live check-in card
            if (aws != null) {
                TripMapCard(trip = trip, aws = aws, onUpdateTrip = onUpdate)
            }

            // Two side-by-side compact info cards (Route Sketch + Trip Snapshot — zero weather APIs)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                RouteSketchCard(
                    origin = trip.origin.ifBlank { "Origin" },
                    destination = trip.destination.ifBlank { trip.title },
                    subtitle = "${trip.plan.nights}N · ${trip.plan.itinerary.size} stops",
                    onClick = { onNavigateTab(1) },
                    modifier = Modifier.weight(1f),
                )
                TripSnapshotCard(
                    amountLabel = perPerson,
                    subline = "$answered/${trip.tasks.size} checks",
                    extraLabel = "${trip.people.size} going · ${trip.plan.name}",
                    onClick = { onNavigateTab(2) },
                    modifier = Modifier.weight(1f),
                )
            }

            // Quick-jump icon pill row (matching mockup Ticket / Hotel / Meal)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                IconTagPill(
                    icon = Icons.Rounded.DirectionsBus,
                    label = "Travel",
                    onClick = { onNavigateTab(1) },
                    modifier = Modifier.weight(1f),
                )
                IconTagPill(
                    icon = Icons.Rounded.Hotel,
                    label = "Stay",
                    onClick = { onNavigateTab(1) },
                    modifier = Modifier.weight(1f),
                )
                IconTagPill(
                    icon = Icons.AutoMirrored.Rounded.FactCheck,
                    label = "Checks",
                    onClick = { onNavigateTab(2) },
                    modifier = Modifier.weight(1f),
                )
            }

            // Presenter / Friends strip (matching mockup "By James Kir | ★ 4.9")
            Surface(
                onClick = { showGroupEditor = true },
                shape = RoundedCornerShape(20.dp),
                color = JaauKyaColors.Canvas,
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    AvatarStack(trip)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = "By $coordinator",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = JaauKyaColors.Charcoal,
                        )
                        Text(
                            text = "${trip.people.size} travelers · tap to edit",
                            fontSize = 12.sp,
                            color = JaauKyaColors.Muted,
                        )
                    }
                    StatusPill(
                        text = "$answered/${trip.tasks.size}",
                        backgroundColor = JaauKyaColors.PastelMint,
                        contentColor = JaauKyaColors.StatusGreen,
                        icon = Icons.Rounded.CheckCircle,
                    )
                }
            }

            if (onInvite != null) {
                CoralPillButton(
                    text = "Invite a friend",
                    leadingIcon = Icons.Rounded.PersonAdd,
                    soft = true,
                    onClick = onInvite,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            CoralPillButton(
                text = "Show my family",
                leadingIcon = Icons.Rounded.Favorite,
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    onNavigateTab(3)
                },
                modifier = Modifier.fillMaxWidth(),
            )

            // Native Android actions: Maps, Calendar & Share
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                IconTagPill(
                    icon = Icons.Rounded.Map,
                    label = "Maps",
                    onClick = {
                        AndroidIntegrations.openInMaps(
                            context = context,
                            label = trip.destination.ifBlank { trip.title },
                            coordinates = region?.centroid,
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
                IconTagPill(
                    icon = Icons.Rounded.Event,
                    label = "Calendar",
                    onClick = {
                        AndroidIntegrations.addToCalendar(
                            context = context,
                            title = "${trip.title} Trip",
                            location = trip.destination.ifBlank { trip.title },
                            description = listOf(
                                listOf(trip.origin, trip.destination).filter(String::isNotBlank).joinToString(" → "),
                                trip.dates,
                                trip.reason,
                            ).filter(String::isNotBlank).joinToString("\n"),
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
                IconTagPill(
                    icon = Icons.Rounded.Share,
                    label = "Share",
                    onClick = {
                        val summary = buildString {
                            append(trip.title)
                            val route = listOf(trip.origin, trip.destination).filter(String::isNotBlank).joinToString(" → ")
                            if (route.isNotBlank()) append(" ($route)")
                            if (trip.dates.isNotBlank()) append("\nDates: ${trip.dates}")
                            append("\nEst. $perPerson · $answered/${trip.tasks.size} checks answered")
                        }
                        AndroidIntegrations.shareSpotOrTrip(
                            context = context,
                            text = summary,
                            localPhotoPath = trip.heroPhotoUrl,
                            chooserTitle = "Share trip", region = trip.regionCode,
                        )
                    },
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }

    if (showGroupEditor) {
        GroupEditor(
            t = trip,
            close = { showGroupEditor = false },
            save = {
                onUpdate(it)
                showGroupEditor = false
            },
        )
    }
}

@Composable
private fun RouteSketchCard(
    origin: String,
    destination: String,
    subtitle: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .height(156.dp)
            .clip(RoundedCornerShape(22.dp))
            .background(JaauKyaColors.PastelSky)
            .clickable(onClick = onClick)
            .padding(14.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Text("Planned route", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
        Icon(Icons.Rounded.Route, null, tint = JaauKyaColors.Coral)
        Column {
            Text(
                text = "$origin → $destination",
                fontWeight = FontWeight.ExtraBold,
                fontSize = 13.sp,
                color = JaauKyaColors.Charcoal,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(subtitle, fontSize = 11.sp, color = JaauKyaColors.Muted)
        }
    }
}

@Composable
private fun TripSnapshotCard(
    amountLabel: String,
    subline: String,
    extraLabel: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .height(156.dp)
            .clip(RoundedCornerShape(22.dp))
            .background(JaauKyaColors.PastelCream)
            .clickable(onClick = onClick)
            .padding(14.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Text("Trip snapshot", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
        Column {
            Text(
                text = amountLabel,
                fontSize = 24.sp,
                fontWeight = FontWeight.ExtraBold,
                color = JaauKyaColors.Charcoal,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text("per person est.", fontSize = 11.sp, color = JaauKyaColors.Muted)
        }
        Column {
            Text(subline, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.StatusAmber)
            Text(extraLabel, fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun AvatarStack(trip: Trip) {
    val palette = listOf(
        JaauKyaColors.CoralSoft,
        JaauKyaColors.PastelSky,
        JaauKyaColors.PastelMint,
        JaauKyaColors.PastelCream,
    )
    Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
        trip.people.take(4).forEachIndexed { idx, member ->
            Box(
                modifier = Modifier
                    .size(32.dp)
                    .background(palette[idx % palette.size], CircleShape)
                    .border(2.dp, JaauKyaColors.SurfaceWhite, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = member.name.take(1).uppercase(),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
            }
        }
    }
}

@Composable
private fun GroupEditor(t: Trip, close: () -> Unit, save: (Trip) -> Unit) {
    var people by remember { mutableStateOf(t.members) }
    var name by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val haptic = LocalHapticFeedback.current
    val launchContactPicker = rememberContactPicker { picked ->
        if (people.none { it.name.equals(picked.displayName, ignoreCase = true) }) {
            people = people + Member(picked.displayName)
            error = ""
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        } else {
            error = "${picked.displayName} is already added"
        }
    }
    fun append(): Boolean {
        val v = name.trim()
        if (v.isEmpty() || people.any { it.name.equals(v, true) }) {
            error = "Choose a new name"
            return false
        }
        people = people + Member(v)
        name = ""
        error = ""
        return true
    }
    Editor("Travelers", close, {
        if (name.isBlank() || append()) {
            if (people.none { it.going }) error = "Select at least one traveler"
            else save(t.copy(members = people))
        }
    }) {
        people.forEachIndexed { i, m ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(m.name, Modifier.weight(1f), fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                Text(if (m.going) "Going" else "Out", fontSize = 12.sp, color = JaauKyaColors.Muted)
                Spacer(Modifier.width(6.dp))
                Switch(
                    checked = m.going,
                    onCheckedChange = { v -> people = people.toMutableList().apply { set(i, m.copy(going = v)) } },
                )
                IconButton(onClick = { people = people.filterIndexed { j, _ -> j != i } }) {
                    Icon(Icons.Rounded.Close, "Remove ${m.name}", tint = JaauKyaColors.Muted)
                }
            }
            if (m.going) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = m.consent,
                        onCheckedChange = { v -> people = people.toMutableList().apply { set(i, m.copy(consent = v)) } },
                    )
                    Text("Share name with family", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
            }
        }
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text("Friend’s name") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            trailingIcon = {
                IconButton(onClick = { append() }) {
                    Icon(Icons.Rounded.Add, "Add friend", tint = JaauKyaColors.Coral)
                }
            },
            modifier = Modifier.fillMaxWidth(),
        )
        CoralPillButton(
            text = "Pick from contacts",
            soft = true,
            leadingIcon = Icons.Rounded.Contacts,
            onClick = launchContactPicker,
            modifier = Modifier.fillMaxWidth(),
        )
        if (error.isNotEmpty()) Text(error, color = JaauKyaColors.StatusAmber, fontSize = 12.sp)
    }
}
