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
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AdminPortalScreen(
    aws: AwsGatewayClient,
    session: AwsSession,
    regions: List<IndiaRegion>,
    onSessionExpired: () -> Unit,
    onRefreshRegions: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    if (!session.isAdmin) {
        FailClosedGateScreen(
            icon = Icons.Rounded.AdminPanelSettings,
            title = "Admin Access Required",
            message = "Admin access is required to open this control portal.",
            primaryLabel = "Sign out",
            onPrimary = onSessionExpired,
            modifier = modifier,
        )
        return
    }

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var activeTab by rememberSaveable { mutableIntStateOf(0) } // 0 Overview, 1 Moderation, 2 Users, 3 Curate, 4 Posters, 5 Audit
    var loading by remember { mutableStateOf(true) }
    var posterRegionCode by rememberSaveable { mutableStateOf(regions.firstOrNull()?.code ?: "IN-HP") }
    var posterBusy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var reason by rememberSaveable { mutableStateOf("") }

    var overview by remember { mutableStateOf<AdminOverviewResponse?>(null) }
    var moderation by remember { mutableStateOf(AdminModerationResponse()) }
    var users by remember { mutableStateOf<List<UserProfile>>(emptyList()) }
    var audits by remember { mutableStateOf<List<AdminAuditEntry>>(emptyList()) }

    // Curate Spot form state
    var curateRegion by rememberSaveable { mutableStateOf(regions.firstOrNull()?.code ?: "IN-HP") }
    var curateCategory by rememberSaveable { mutableStateOf("monument") }
    var curateName by rememberSaveable { mutableStateOf("") }
    var curateCity by rememberSaveable { mutableStateOf("") }
    var curateAddress by rememberSaveable { mutableStateOf("") }
    var curateSummary by rememberSaveable { mutableStateOf("") }

    fun refreshAll() {
        loading = true
        error = ""
        scope.launch {
            val ovRes = aws.fetchAdminOverview()
            val modRes = aws.fetchAdminModeration()
            val usrRes = aws.fetchAdminUsers()
            val audRes = aws.fetchAdminAudit()
            ovRes.onSuccess { overview = it }
            modRes.onSuccess { moderation = it }
            usrRes.onSuccess { users = it }
            audRes.onSuccess { audits = it }
            val firstFailure = listOf(ovRes, modRes, usrRes, audRes).firstNotNullOfOrNull { it.exceptionOrNull() }
            if (firstFailure != null) {
                error = firstFailure.message ?: "Unable to load admin portal, try again later"
            }
            loading = false
        }
    }

    LaunchedEffect(session.sub) { refreshAll() }

    fun effectiveReason(fallback: String): String =
        reason.trim().takeIf { it.length >= 3 } ?: fallback

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Dark Admin Header Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(28.dp))
                .background(JaauKyaColors.Charcoal)
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(JaauKyaColors.Coral),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Rounded.AdminPanelSettings,
                            contentDescription = "Admin",
                            tint = Color.White,
                        )
                    }
                    Column {
                        Text(
                            text = "Admin Control Portal",
                            fontSize = 19.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = Color.White,
                        )
                        Text(
                            text = "Governance, moderation & audit log",
                            fontSize = 11.sp,
                            color = Color.White.copy(alpha = 0.72f),
                        )
                    }
                }
                IconButton(onClick = ::refreshAll) {
                    Icon(Icons.Rounded.Refresh, contentDescription = "Refresh", tint = Color.White)
                }
            }

            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val tabs = listOf(
                    "Overview",
                    "Moderation (${overview?.metrics?.openReports ?: 0})",
                    "Users (${overview?.metrics?.totalUsers ?: users.size})",
                    "Curate",
                    "Posters",
                    "Audit",
                )
                tabs.forEachIndexed { index, label ->
                    Surface(
                        onClick = { activeTab = index },
                        shape = RoundedCornerShape(999.dp),
                        color = if (activeTab == index) JaauKyaColors.Coral else Color.White.copy(alpha = 0.14f),
                    ) {
                        Text(
                            text = label,
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                }
            }
        }

        if (loading) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }
        if (error.isNotBlank()) {
            StatusPill(error, JaauKyaColors.CoralSoft, JaauKyaColors.CoralDeep)
        }
        if (notice.isNotBlank()) {
            StatusPill(notice, JaauKyaColors.PastelMint, JaauKyaColors.StatusGreen)
        }

        if (activeTab == 1 || activeTab == 2) {
            OutlinedTextField(
                value = reason,
                onValueChange = { reason = it },
                label = { Text("Audit reason (logged on every action)") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        when (activeTab) {
            0 -> {
                val m = overview?.metrics ?: AdminMetrics()
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    AdminMetricCard("Active users", "${m.activeUsers}", JaauKyaColors.PastelSky, Modifier.weight(1f))
                    AdminMetricCard("Suspended", "${m.suspendedUsers}", JaauKyaColors.CoralSoft, Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    AdminMetricCard("Trips", "${m.totalTrips}", JaauKyaColors.PastelMint, Modifier.weight(1f))
                    AdminMetricCard("Open reports", "${m.openReports}", JaauKyaColors.PastelCream, Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    AdminMetricCard("Spots (hidden)", "${m.totalSpots} (${m.hiddenSpots})", JaauKyaColors.SurfaceWhite, Modifier.weight(1f))
                    AdminMetricCard("Threads (hidden)", "${m.totalThreads} (${m.hiddenThreads})", JaauKyaColors.SurfaceWhite, Modifier.weight(1f))
                }

                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text("Recent Audit Trail", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Spacer(Modifier.height(6.dp))
                    val recent = overview?.recentAudit.orEmpty()
                    if (recent.isEmpty()) {
                        Text("No admin actions recorded yet.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                    } else {
                        recent.take(6).forEach { entry ->
                            AuditRow(entry)
                        }
                    }
                }
            }

            1 -> {
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text(
                        "User Reports (${moderation.reports.size})",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Spacer(Modifier.height(8.dp))
                    if (moderation.reports.isEmpty()) {
                        Text("No reports in the moderation queue.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                    } else {
                        moderation.reports.forEach { rep ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 6.dp)
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(JaauKyaColors.Canvas)
                                    .padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                StatusPill(
                                    "${rep.targetType.uppercase()} · ${rep.status}",
                                    JaauKyaColors.CoralSoft,
                                    JaauKyaColors.CoralDeep,
                                )
                                Text(rep.reason, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                Text(
                                    "Target: ${rep.targetId} · Reported by ${rep.reporterName}",
                                    fontSize = 12.sp,
                                    color = JaauKyaColors.Muted,
                                )
                                if (rep.status == "open") {
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        listOf("approve", "hide", "remove", "dismiss").forEach { act ->
                                            DarkFilterPill(
                                                label = act.replaceFirstChar { it.uppercase() },
                                                selected = act == "hide" || act == "remove",
                                                onClick = {
                                                    scope.launch {
                                                        aws.resolveAdminReport(
                                                            rep.reportId,
                                                            AdminModerateContentRequest(act, effectiveReason("Admin $act on report")),
                                                        ).onSuccess {
                                                            notice = "Report updated ($act)"
                                                            refreshAll()
                                                        }.onFailure { err ->
                                                            error = err.message ?: "Action failed"
                                                        }
                                                    }
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (moderation.spots.isNotEmpty() || moderation.threads.isNotEmpty()) {
                    Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                        Text("Community Content", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                        Spacer(Modifier.height(8.dp))
                        moderation.spots.take(10).forEach { spot ->
                            val isActive = spot.moderationStatus == "active"
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(spot.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("${spot.regionCode} · ${spot.moderationStatus}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                                }
                                DarkFilterPill(
                                    label = if (isActive) "Hide" else "Restore",
                                    selected = isActive,
                                    onClick = {
                                        val act = if (isActive) "hide" else "restore"
                                        scope.launch {
                                            aws.moderateAdminContent(
                                                "spot",
                                                spot.id,
                                                AdminModerateContentRequest(act, effectiveReason("Admin $act spot")),
                                            ).onSuccess {
                                                notice = "Spot ${act}d"
                                                refreshAll()
                                            }.onFailure { error = it.message ?: "Failed" }
                                        }
                                    },
                                )
                            }
                        }
                        moderation.threads.take(10).forEach { th ->
                            val isActive = th.moderationStatus == "active"
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(th.title, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("${th.regionCode} · ${th.moderationStatus}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                                }
                                DarkFilterPill(
                                    label = if (isActive) "Hide" else "Restore",
                                    selected = isActive,
                                    onClick = {
                                        val act = if (isActive) "hide" else "restore"
                                        scope.launch {
                                            aws.moderateAdminContent(
                                                "thread",
                                                th.id,
                                                AdminModerateContentRequest(act, effectiveReason("Admin $act thread")),
                                            ).onSuccess {
                                                notice = "Thread ${act}d"
                                                refreshAll()
                                            }.onFailure { error = it.message ?: "Failed" }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }

            2 -> {
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text(
                        "Accounts & Roles (${users.size})",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Spacer(Modifier.height(8.dp))
                    users.forEach { user ->
                        val isSelf = user.userSub == session.sub
                        val suspended = user.isSuspended
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 6.dp)
                                .clip(RoundedCornerShape(18.dp))
                                .background(JaauKyaColors.Canvas)
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(user.displayName.ifBlank { user.email }, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                StatusPill(
                                    text = user.role.replaceFirstChar { it.uppercase() },
                                    backgroundColor = JaauKyaColors.PastelSky,
                                    contentColor = JaauKyaColors.Charcoal,
                                )
                                StatusPill(
                                    text = if (suspended) "Suspended" else "Active",
                                    backgroundColor = if (suspended) JaauKyaColors.CoralSoft else JaauKyaColors.PastelMint,
                                    contentColor = if (suspended) JaauKyaColors.CoralDeep else JaauKyaColors.StatusGreen,
                                )
                            }
                            Text(user.email.ifBlank { user.userSub }, fontSize = 12.sp, color = JaauKyaColors.Muted)
                            if (!isSelf) {
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    listOf("traveler", "parent", "admin").forEach { nextRole ->
                                        DarkFilterPill(
                                            label = nextRole.replaceFirstChar { it.uppercase() },
                                            selected = user.role == nextRole,
                                            onClick = {
                                                if (user.role == nextRole) return@DarkFilterPill
                                                scope.launch {
                                                    aws.updateAdminUser(
                                                        user.userSub,
                                                        AdminUpdateUserRequest(
                                                            role = nextRole,
                                                            reason = effectiveReason("Admin set role to $nextRole"),
                                                        ),
                                                    ).onSuccess {
                                                        notice = "Updated ${user.displayName} role to $nextRole"
                                                        refreshAll()
                                                    }.onFailure { error = it.message ?: "Update failed" }
                                                }
                                            },
                                        )
                                    }
                                    DarkFilterPill(
                                        label = if (suspended) "Reactivate" else "Suspend",
                                        selected = !suspended,
                                        onClick = {
                                            val nextStatus = if (suspended) "active" else "suspended"
                                            scope.launch {
                                                aws.updateAdminUser(
                                                    user.userSub,
                                                    AdminUpdateUserRequest(
                                                        accountStatus = nextStatus,
                                                        reason = effectiveReason("Admin set status to $nextStatus"),
                                                    ),
                                                ).onSuccess {
                                                    notice = "${user.displayName} marked $nextStatus"
                                                    refreshAll()
                                                }.onFailure { error = it.message ?: "Update failed" }
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }

            3 -> {
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text("Publish Official Curated Spot", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Text(
                        "Starts with 0 ratings and 0 saves until real users review it.",
                        fontSize = 12.sp,
                        color = JaauKyaColors.Muted,
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        regions.take(12).forEach { reg ->
                            DarkFilterPill(reg.name, curateRegion == reg.code, { curateRegion = reg.code })
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        spotCategories.filterNot { it.first == "all" }.forEach { (key, label) ->
                            DarkFilterPill(label, curateCategory == key, { curateCategory = key })
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = curateName,
                        onValueChange = { curateName = it },
                        label = { Text("Spot name") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = curateCity,
                        onValueChange = { curateCity = it },
                        label = { Text("City / Town") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = curateAddress,
                        onValueChange = { curateAddress = it },
                        label = { Text("Address (optional)") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = curateSummary,
                        onValueChange = { curateSummary = it },
                        label = { Text("Factual summary") },
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(12.dp))
                    CoralPillButton(
                        text = "Publish curated spot",
                        leadingIcon = Icons.Rounded.AddLocationAlt,
                        onClick = {
                            if (curateName.isBlank() || curateCity.isBlank() || curateSummary.isBlank()) {
                                error = "Enter spot name, city, and summary."
                                return@CoralPillButton
                            }
                            scope.launch {
                                aws.createAdminCuratedSpot(
                                    AdminCurateSpotRequest(
                                        regionCode = curateRegion,
                                        name = curateName.trim(),
                                        category = curateCategory,
                                        city = curateCity.trim(),
                                        address = curateAddress.trim(),
                                        summary = curateSummary.trim(),
                                        tags = listOf(curateCategory),
                                    ),
                                ).onSuccess {
                                    curateName = ""
                                    curateCity = ""
                                    curateAddress = ""
                                    curateSummary = ""
                                    notice = "Published official curated spot."
                                    refreshAll()
                                }.onFailure { error = it.message ?: "Couldn't publish spot" }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            4 -> {
                val selectedRegion = regions.firstOrNull { it.code == posterRegionCode } ?: regions.firstOrNull()
                val posterPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
                    if (uri != null && selectedRegion != null) {
                        posterBusy = true
                        error = ""
                        notice = ""
                        scope.launch {
                            PhotoPersistenceHelper.copyPickedUri(context, uri)
                                .onSuccess { (_, bytes) ->
                                    val presigned = aws.presignMedia(
                                        scope = "region",
                                        targetId = selectedRegion.code,
                                        contentType = "image/jpeg",
                                        fileSizeBytes = bytes.size,
                                        fileName = "${selectedRegion.slug}.jpg",
                                    ).getOrElse { err ->
                                        error = err.message ?: "Unable to prepare poster upload"
                                        posterBusy = false
                                        return@launch
                                    }
                                    aws.uploadPhotoBytes(presigned.uploadUrl, "image/jpeg", bytes)
                                        .onFailure { err ->
                                            error = err.message ?: "Unable to upload poster"
                                            posterBusy = false
                                            return@launch
                                        }
                                    aws.updateAdminRegionPoster(
                                        regionCode = selectedRegion.code,
                                        posterMediaId = presigned.mediaId,
                                        reason = effectiveReason("Updated custom poster art for ${selectedRegion.name}"),
                                    ).onSuccess {
                                        notice = "Updated poster art for ${selectedRegion.name}."
                                        onRefreshRegions?.invoke()
                                        refreshAll()
                                    }.onFailure { err ->
                                        error = err.message ?: "Couldn't save poster art"
                                    }
                                }
                                .onFailure { err -> error = err.message ?: "Unable to read selected image" }
                            posterBusy = false
                        }
                    }
                }
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text(
                        "State & UT Poster Art (All ${regions.size})",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text(
                        "Configure custom cover artwork for any Indian state or union territory.",
                        fontSize = 12.sp,
                        color = JaauKyaColors.Muted,
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        regions.forEach { reg ->
                            DarkFilterPill(
                                label = reg.name,
                                selected = posterRegionCode == reg.code,
                                onClick = { posterRegionCode = reg.code },
                            )
                        }
                    }
                    if (selectedRegion != null) {
                        Spacer(Modifier.height(12.dp))
                        RegionVectorArt(
                            region = selectedRegion,
                            circular = false,
                            cornerRadius = 20.dp,
                            borderWidth = 0.dp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(180.dp),
                        )
                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = "${selectedRegion.name} (${selectedRegion.code}) · ${if (selectedRegion.customPosterUrl != null) "Custom poster active" else "Default artwork"}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = JaauKyaColors.Charcoal,
                        )
                        if (posterBusy) {
                            Spacer(Modifier.height(8.dp))
                            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
                        }
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            CoralPillButton(
                                text = "Upload custom poster",
                                leadingIcon = Icons.Rounded.PhotoLibrary,
                                onClick = {
                                    if (!posterBusy) {
                                        posterPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            )
                            if (selectedRegion.customPosterUrl != null) {
                                CoralPillButton(
                                    text = "Reset",
                                    soft = true,
                                    onClick = {
                                        if (posterBusy) return@CoralPillButton
                                        posterBusy = true
                                        scope.launch {
                                            aws.updateAdminRegionPoster(
                                                regionCode = selectedRegion.code,
                                                posterMediaId = null,
                                                reason = effectiveReason("Reset poster art for ${selectedRegion.name} to default"),
                                            ).onSuccess {
                                                notice = "Reset ${selectedRegion.name} poster to default artwork."
                                                onRefreshRegions?.invoke()
                                                refreshAll()
                                            }.onFailure { err -> error = err.message ?: "Couldn't reset poster" }
                                            posterBusy = false
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }

            5 -> {
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Text(
                        "Immutable Audit Log (${audits.size})",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Spacer(Modifier.height(8.dp))
                    if (audits.isEmpty()) {
                        Text("No audit entries yet.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                    } else {
                        audits.forEach { AuditRow(it) }
                    }
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun AdminMetricCard(
    label: String,
    value: String,
    containerColor: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(22.dp))
            .background(containerColor)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
        Text(value, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
    }
}

@Composable
private fun AuditRow(entry: AdminAuditEntry) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(JaauKyaColors.Canvas)
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(entry.action, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Text(
            "${entry.actorName} · ${entry.targetType}/${entry.targetId}",
            fontSize = 11.sp,
            color = JaauKyaColors.Muted,
        )
        Text(entry.reason, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
    }
}
