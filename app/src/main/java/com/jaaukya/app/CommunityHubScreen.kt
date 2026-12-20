package com.jaaukya.app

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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

@Composable
fun CommunityHubScreen(
    regions: List<IndiaRegion>,
    profile: UserProfile,
    profileStore: LocalProfileStore,
    aws: AwsGatewayClient,
    isSignedIn: Boolean,
    onOpenRegion: (IndiaRegion) -> Unit,
    onLocalDataChanged: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var filterType by rememberSaveable { mutableStateOf("all") }
    var selectedRegionCode by rememberSaveable { mutableStateOf("ALL") }
    var showRegionMenu by remember { mutableStateOf(false) }
    var showNewPost by rememberSaveable { mutableStateOf(false) }
    var activeThread by remember { mutableStateOf<CommunityThread?>(null) }
    var statusNotice by remember { mutableStateOf("") }

    var remoteThreads by remember { mutableStateOf<List<CommunityThread>>(emptyList()) }

    val targetRegion = remember(selectedRegionCode, regions, profile) {
        regions.firstOrNull { it.code == selectedRegionCode }
            ?: regions.firstOrNull { it.code == profile.homeRegionCode }
            ?: regions.first()
    }

    LaunchedEffect(selectedRegionCode, targetRegion.code) {
        val codeToFetch = if (selectedRegionCode == "ALL") targetRegion.code else selectedRegionCode
        aws.fetchRegionThreads(codeToFetch)
            .onSuccess { fetched ->
                remoteThreads = (fetched + remoteThreads).distinctBy { it.id }
                statusNotice = ""
            }
            .onFailure { err ->
                statusNotice = err.message ?: "Unable to fetch, try again later"
            }
    }

    val allThreads = remember(remoteThreads) {
        val base = SeedRepository.allThreads(context, emptyList(), emptyMap())
        (remoteThreads + base).distinctBy { it.id }
    }

    val filtered = remember(allThreads, filterType, selectedRegionCode) {
        allThreads.filter { thread ->
            val matchesType = filterType == "all" || thread.postType == filterType
            val matchesRegion = selectedRegionCode == "ALL" || thread.regionCode.equals(selectedRegionCode, ignoreCase = true)
            matchesType && matchesRegion
        }
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    text = "Community",
                    fontSize = 24.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
                Text(
                    text = if (selectedRegionCode == "ALL") "All 36 regions"
                    else regions.firstOrNull { it.code == selectedRegionCode }?.name ?: selectedRegionCode,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = JaauKyaColors.Coral,
                    modifier = Modifier.clickable { showRegionMenu = true },
                )
            }
            Box {
                CircleIconButton(
                    icon = Icons.Rounded.FilterList,
                    contentDescription = "Filter by state",
                    onClick = { showRegionMenu = true },
                )
                DropdownMenu(
                    expanded = showRegionMenu,
                    onDismissRequest = { showRegionMenu = false },
                    modifier = Modifier.heightIn(max = 320.dp),
                ) {
                    DropdownMenuItem(
                        text = { Text("All 36 regions") },
                        onClick = { selectedRegionCode = "ALL"; showRegionMenu = false },
                    )
                    regions.forEach { reg ->
                        DropdownMenuItem(
                            text = { Text(reg.name) },
                            onClick = { selectedRegionCode = reg.code; showRegionMenu = false },
                        )
                    }
                }
            }
            Spacer(Modifier.width(8.dp))
            CircleIconButton(
                icon = Icons.Rounded.Add,
                contentDescription = "New post",
                containerColor = JaauKyaColors.Coral,
                iconTint = JaauKyaColors.SurfaceWhite,
                onClick = { showNewPost = true },
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            DarkFilterPill("All (${allThreads.size})", filterType == "all", { filterType = "all" })
            DarkFilterPill("Local Tips", filterType == "tip", { filterType = "tip" })
            DarkFilterPill("Highlights", filterType == "spot_highlight", { filterType = "spot_highlight" })
            DarkFilterPill("Discussions", filterType == "discussion", { filterType = "discussion" })
        }

        if (statusNotice.isNotBlank()) {
            StatusPill(statusNotice, JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
        }

        filtered.take(40).forEach { thread ->
            val reg = regions.firstOrNull { it.code == thread.regionCode }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                CommunityThreadCard(
                    thread = thread,
                    regionName = reg?.name ?: thread.regionCode,
                    onOpen = { activeThread = thread },
                    onReport = {
                        scope.launch {
                            aws.submitReport(
                                CreateReportRequest(
                                    targetType = "thread",
                                    targetId = thread.id,
                                    regionCode = thread.regionCode,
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
                if (reg != null) {
                    Text(
                        text = "Explore ${reg.name} ›",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Coral,
                        modifier = Modifier
                            .padding(start = 8.dp)
                            .clickable { onOpenRegion(reg) },
                    )
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    if (showNewPost) {
        AddThreadDialog(
            region = targetRegion,
            profile = profile,
            aws = aws,
            isSignedIn = isSignedIn,
            onDismiss = { showNewPost = false },
            onCreated = { created ->
                remoteThreads = (listOf(created) + remoteThreads).distinctBy { it.id }
                onLocalDataChanged()
                showNewPost = false
            },
        )
    }

    activeThread?.let { thread ->
        ThreadCommentsDialog(
            thread = thread,
            profile = profile,
            localComments = emptyList(),
            aws = aws,
            isSignedIn = isSignedIn,
            onDismiss = { activeThread = null },
            onCommentAdded = {
                remoteThreads = remoteThreads.map {
                    if (it.id == thread.id) it.copy(commentCount = it.commentCount + 1) else it
                }
                onLocalDataChanged()
            },
        )
    }
}
