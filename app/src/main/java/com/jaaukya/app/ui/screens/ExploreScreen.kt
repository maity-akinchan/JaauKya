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
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private val exploreFilters = listOf("All", "States", "UTs", "North", "South", "East", "West", "Northeast", "Central", "Islands")

@Composable
fun ExploreScreen(
    regions: List<IndiaRegion>,
    localSpots: List<Spot>,
    localThreads: List<CommunityThread>,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onOpenRegion: (IndiaRegion) -> Unit,
    onUseFeaturedTrip: ((Trip) -> Unit)? = null,
    onStartCustomTrip: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val featuredTemplates = remember { SeedRepository.load(context).tripTemplates.take(6) }

    var query by rememberSaveable { mutableStateOf("") }
    var activeFilter by rememberSaveable { mutableStateOf("All") }

    var searchResult by remember { mutableStateOf<PlaceSearchResponse?>(null) }
    var searching by remember { mutableStateOf(false) }

    val statesCount = remember(regions) { regions.count { it.type == "state" } }
    val utCount = remember(regions) { regions.count { it.type == "ut" } }

    val filteredRegions = remember(regions, query, activeFilter) {
        val q = query.trim()
        regions.filter { reg ->
            val matchesFilter = when (activeFilter) {
                "All" -> true
                "States" -> reg.type == "state"
                "UTs" -> reg.type == "ut"
                else -> reg.macroZone.equals(activeFilter, ignoreCase = true)
            }
            val matchesQuery = q.isBlank() || listOf(
                reg.name,
                reg.capital,
                reg.macroZone,
                reg.tagline,
                reg.highlights.joinToString(" "),
            ).any { it.contains(q, ignoreCase = true) }
            matchesFilter && matchesQuery
        }
    }

    fun runAiPlaceSearch() {
        val q = query.trim()
        if (q.isBlank()) {
            searchResult = null
            return
        }
        searching = true
        scope.launch {
            aws.searchPlaces(q)
                .onSuccess { res -> searchResult = res }
                .onFailure { err ->
                    searchResult = PlaceSearchResponse(
                        query = q,
                        aiOverview = "",
                        searchNotice = err.message ?: "Unable to fetch, try again later",
                    )
                }
            searching = false
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Compact single-line header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Bottom,
        ) {
            Text(
                text = "Explore India",
                fontSize = 24.sp,
                fontWeight = FontWeight.ExtraBold,
                color = JaauKyaColors.Charcoal,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = "$statesCount States · $utCount UTs",
                fontSize = 12.sp,
                color = JaauKyaColors.Muted,
                fontWeight = FontWeight.SemiBold,
            )
        }

        // Search bar + Place Search CTA
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .clip(CircleShape)
                    .background(JaauKyaColors.SearchFill)
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Rounded.Search, contentDescription = null, tint = JaauKyaColors.Muted, modifier = Modifier.size(20.dp))
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (query.isEmpty()) {
                        Text("Search states, spots, or food", color = JaauKyaColors.Muted, fontSize = 14.sp, maxLines = 1)
                    }
                    BasicTextField(
                        value = query,
                        onValueChange = {
                            query = it
                            if (it.isBlank()) searchResult = null
                        },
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
                            .clickable {
                                query = ""
                                searchResult = null
                            },
                    )
                }
            }
            CoralPillButton(
                text = "Ask",
                leadingIcon = Icons.Rounded.AutoAwesome,
                onClick = ::runAiPlaceSearch,
                soft = true,
            )
        }

        if (searching) {
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }

        // AI Place Search Results Panel
        searchResult?.let { res ->
            Panel(containerColor = JaauKyaColors.PastelCream) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatusPill(
                        text = "Place Discovery",
                        backgroundColor = JaauKyaColors.SurfaceWhite,
                        contentColor = JaauKyaColors.CoralDeep,
                        icon = Icons.Rounded.AutoAwesome,
                    )
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = { searchResult = null }) {
                        Text("Close", color = JaauKyaColors.Muted, fontWeight = FontWeight.SemiBold)
                    }
                }
                Spacer(Modifier.height(6.dp))
                Text(res.aiOverview, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                res.searchNotice?.takeIf { it.isNotBlank() }?.let { note ->
                    Spacer(Modifier.height(4.dp))
                    Text(note, fontSize = 12.sp, color = JaauKyaColors.StatusAmber)
                }

                if (res.spots.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Matching spots", fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Spacer(Modifier.height(6.dp))
                    res.spots.take(4).forEach { spot ->
                        val reg = regions.firstOrNull { it.code == spot.regionCode }
                        Surface(
                            onClick = { if (reg != null) onOpenRegion(reg) },
                            shape = RoundedCornerShape(16.dp),
                            color = JaauKyaColors.SurfaceWhite,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 3.dp),
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(spot.name, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, fontSize = 14.sp)
                                    Text(
                                        "${spot.category.replaceFirstChar { it.uppercase() }} · ${spot.city}${reg?.let { ", ${it.name}" } ?: ""}",
                                        fontSize = 12.sp,
                                        color = JaauKyaColors.Muted,
                                    )
                                }
                                Icon(Icons.Rounded.ChevronRight, null, tint = JaauKyaColors.Muted)
                            }
                        }
                    }
                }

                if (res.communityMentions.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Community mentions", fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Spacer(Modifier.height(6.dp))
                    res.communityMentions.take(3).forEach { thread ->
                        val reg = regions.firstOrNull { it.code == thread.regionCode }
                        Surface(
                            onClick = { if (reg != null) onOpenRegion(reg) },
                            shape = RoundedCornerShape(16.dp),
                            color = JaauKyaColors.SurfaceWhite,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 3.dp),
                        ) {
                            Column(Modifier.padding(12.dp)) {
                                Text(thread.title, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, fontSize = 13.sp)
                                Text(
                                    "${reg?.name ?: thread.regionCode} · ${if (thread.isCuratedStarter) "Curated Starter" else thread.authorType.replaceFirstChar { it.uppercase() }}",
                                    fontSize = 11.sp,
                                    color = JaauKyaColors.Muted,
                                )
                            }
                        }
                    }
                }

                if (res.externalResults.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
                    Text("Web highlights", fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    res.externalResults.take(3).forEach { item ->
                        Text("• ${item.title}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Charcoal, modifier = Modifier.padding(top = 4.dp))
                        if (item.snippet.isNotBlank()) {
                            Text(item.snippet, fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 2)
                        }
                    }
                }
            }
        }

        // Featured Pre-Planned Trips carousel + Build Custom Trip CTA
        if (featuredTemplates.isNotEmpty() && query.isBlank()) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = "Featured Pre-Planned Trips",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = JaauKyaColors.Charcoal,
                        )
                        Text(
                            text = "Ready-to-customize plans with stays & checks",
                            fontSize = 12.sp,
                            color = JaauKyaColors.Muted,
                        )
                    }
                    if (onStartCustomTrip != null) {
                        CoralPillButton(
                            text = "Custom",
                            leadingIcon = Icons.Rounded.Add,
                            soft = true,
                            onClick = onStartCustomTrip,
                        )
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    featuredTemplates.forEach { tpl ->
                        val reg = regions.firstOrNull { it.code == tpl.regionCode }
                        Column(
                            modifier = Modifier
                                .width(220.dp)
                                .clip(RoundedCornerShape(24.dp))
                                .background(JaauKyaColors.SurfaceWhite)
                                .clickable {
                                    if (onUseFeaturedTrip != null) {
                                        onUseFeaturedTrip(SeedRepository.createTripFromRegionTemplate(context, tpl.regionCode))
                                    } else if (reg != null) {
                                        onOpenRegion(reg)
                                    }
                                }
                                .padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                if (reg != null) {
                                    RegionVectorArt(region = reg, circular = true, borderWidth = 2.dp, modifier = Modifier.size(44.dp))
                                }
                                Column(Modifier.weight(1f)) {
                                    StatusPill(
                                        text = "Featured",
                                        backgroundColor = JaauKyaColors.PastelCream,
                                        contentColor = JaauKyaColors.CoralDeep,
                                    )
                                }
                            }
                            Text(
                                text = tpl.trip.title,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = JaauKyaColors.Charcoal,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = tpl.tagline,
                                fontSize = 12.sp,
                                color = JaauKyaColors.Muted,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "${tpl.trip.dates} · ${tpl.trip.tasks.size} checks",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = JaauKyaColors.Charcoal,
                            )
                            CoralPillButton(
                                text = if (onUseFeaturedTrip != null) "Use this plan" else "Explore",
                                soft = true,
                                onClick = {
                                    if (onUseFeaturedTrip != null) {
                                        onUseFeaturedTrip(SeedRepository.createTripFromRegionTemplate(context, tpl.regionCode))
                                    } else if (reg != null) {
                                        onOpenRegion(reg)
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }
            }
        }

        // Single clean horizontal filter row
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            exploreFilters.forEach { label ->
                DarkFilterPill(label, activeFilter == label, { activeFilter = label })
            }
        }

        if (filteredRegions.isEmpty()) {
            Panel(containerColor = JaauKyaColors.PastelCream) {
                Text("No matching states or territories", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.height(6.dp))
                CoralPillButton(
                    text = "Show all regions",
                    soft = true,
                    onClick = {
                        query = ""
                        activeFilter = "All"
                        searchResult = null
                    },
                )
            }
        } else {
            val pastels = listOf(
                JaauKyaColors.PastelSky,
                JaauKyaColors.PastelMint,
                JaauKyaColors.PastelCream,
            )
            filteredRegions.chunked(2).forEachIndexed { rowIdx, pair ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    pair.forEachIndexed { colIdx, region ->
                        RegionGridCard(
                            region = region,
                            background = pastels[(rowIdx * 2 + colIdx) % pastels.size],
                            onOpen = { onOpenRegion(region) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun RegionGridCard(
    region: IndiaRegion,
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
        RegionVectorArt(
            region = region,
            modifier = Modifier.size(100.dp),
            borderWidth = 3.dp,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            text = region.name,
            fontSize = 15.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(2.dp))
        Text(
            text = "${region.capital} · ${if (region.type == "ut") "UT" else region.macroZone}",
            fontSize = 11.sp,
            color = JaauKyaColors.Muted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = "Best: ${region.bestMonths}",
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = JaauKyaColors.Charcoal,
            maxLines = 1,
            modifier = Modifier.padding(top = 3.dp),
        )
        Spacer(Modifier.height(10.dp))
        CoralPillButton(
            text = "Explore",
            onClick = onOpen,
            soft = true,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
