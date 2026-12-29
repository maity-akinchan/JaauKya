package com.jaaukya.app

import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

fun art(index: Int) = listOf(
    R.drawable.trip0,
    R.drawable.trip1,
    R.drawable.trip2,
    R.drawable.trip3,
).getOrElse(index.coerceIn(0, 3)) { R.drawable.trip0 }

@Composable
fun JaauKya(
    initialTripId: String = "",
    initialTab: Int = 0,
    initialHomeTab: Int = 0,
    openNewTripOnStart: Boolean = false,
    openFamilyDeckOnStart: Boolean = false,
    gatewayOverride: AwsGatewayClient? = null,
) {
    val context = LocalContext.current
    val profileStore = remember { LocalProfileStore(context) }
    val aws = remember(gatewayOverride) { gatewayOverride ?: AwsGatewayClient(context) }
    val scope = rememberCoroutineScope()

    var regions by remember { mutableStateOf(SeedRepository.regions(context)) }

    var awsSession by remember { mutableStateOf(aws.currentSession()) }
    var profile by remember { mutableStateOf<UserProfile?>(null) }
    var trips by remember { mutableStateOf<List<Trip>>(emptyList()) }
    var familyProposals by remember { mutableStateOf<List<InboxProposal>>(emptyList()) }
    var circle by remember { mutableStateOf<List<CircleContact>>(emptyList()) }

    var loadingBackend by remember { mutableStateOf(false) }
    var switchingModeTarget by remember { mutableStateOf<String?>(null) }
    var backendError by remember { mutableStateOf("") }
    var suspendedMessage by remember { mutableStateOf("") }
    var authError by remember { mutableStateOf("") }
    var syncNotice by remember { mutableStateOf("") }
    var onboardingBusy by remember { mutableStateOf(false) }
    var onboardingError by remember { mutableStateOf("") }

    var selectedTripId by rememberSaveable { mutableStateOf(initialTripId) }
    var selectedRegionCode by rememberSaveable { mutableStateOf("") }
    var homeTab by rememberSaveable { mutableIntStateOf(initialHomeTab) }
    var activeTab by rememberSaveable { mutableIntStateOf(initialTab) }
    var editingTrip by rememberSaveable { mutableStateOf(openNewTripOnStart) }
    var localDataVersion by remember { mutableIntStateOf(0) }

    val currentTrip = trips.find { it.id == selectedTripId }
    val currentRegion = regions.find { it.code == selectedRegionCode }

    fun handleSignOut(reason: String = "") {
        aws.signOut()
        awsSession = null
        profile = null
        trips = emptyList()
        familyProposals = emptyList()
        circle = emptyList()
        selectedTripId = ""
        selectedRegionCode = ""
        editingTrip = false
        backendError = ""
        suspendedMessage = ""
        syncNotice = ""
        authError = reason
        switchingModeTarget = null
    }

    fun handleApiFailure(err: Throwable, fallback: String): String {
        val apiErr = err as? ConsumerApiException
        if (apiErr?.statusCode == 401 || apiErr?.errorCode == "UNAUTHORIZED") {
            handleSignOut("Please sign in to continue.")
            return "Please sign in to continue."
        }
        if (apiErr?.errorCode == "ACCOUNT_SUSPENDED") {
            suspendedMessage = apiErr.message ?: "Your account has been suspended. Please contact support."
            return suspendedMessage
        }
        return err.message ?: fallback
    }

    fun hydrateFromBackend(active: AwsSession) {
        loadingBackend = true
        backendError = ""
        suspendedMessage = ""
        scope.launch {
            val profileRes = aws.fetchProfile()
            val remoteProfile = profileRes.getOrElse { err ->
                val msg = handleApiFailure(err, "Unable to connect right now. Please try again later.")
                if (awsSession != null && suspendedMessage.isBlank()) {
                    backendError = msg
                }
                loadingBackend = false
                return@launch
            }

            profile = remoteProfile
            val circleRes = aws.fetchCircle()
            circleRes.onSuccess { circle = it }
            aws.fetchRegions().onSuccess { remoteRegs ->
                if (remoteRegs.isNotEmpty()) regions = remoteRegs
            }

            val isParentOnly = remoteProfile.isParent && !active.isAdmin
            if (isParentOnly) {
                aws.fetchFamilyInbox()
                    .onSuccess { familyProposals = it }
                    .onFailure { err -> syncNotice = handleApiFailure(err, "Unable to fetch, try again later") }
                trips = emptyList()
            } else {
                aws.fetchTrips()
                    .onSuccess { trips = it }
                    .onFailure { err -> syncNotice = handleApiFailure(err, "Unable to fetch, try again later") }
            }
            loadingBackend = false
        }
    }

    LaunchedEffect(awsSession?.idToken, aws.isConfigured) {
        val active = awsSession
        if (aws.isConfigured && active != null && !active.isExpired()) {
            hydrateFromBackend(active)
        }
    }

    fun updateTrip(next: Trip) {
        syncNotice = ""
        scope.launch {
            aws.saveTripOptimistic(next)
                .onSuccess { synced ->
                    trips = trips.map { if (it.id == synced.id) synced else it }
                }
                .onFailure { err ->
                    syncNotice = handleApiFailure(err, "Couldn't save your changes, try again later")
                }
        }
    }

    fun createNewTrip(candidate: Trip, openTab: Int = 0, inviteSelected: Boolean = false) {
        syncNotice = ""
        scope.launch {
            val payload = candidate.copy(id = newId(), revision = 0)
            aws.createTrip(payload)
                .onSuccess { created ->
                    trips = listOf(created) + trips.filterNot { it.id == created.id }
                    editingTrip = false
                    selectedRegionCode = ""
                    selectedTripId = created.id
                    activeTab = openTab
                    if (inviteSelected) {
                        val failed = candidate.members.distinctBy { it.userSub }.mapNotNull { person ->
                            val sub = person.userSub ?: return@mapNotNull null
                            if (sub == awsSession?.sub) return@mapNotNull null
                            val member = com.jaaukya.app.data.network.TripChatMember(sub, person.name)
                            if (aws.changeTripAccess(created.id, member, true).isFailure) person.name else null
                        }
                        if (failed.isNotEmpty()) syncNotice = "Trip saved. Retry in chat for " + failed.joinToString()
                    }
                }
                .onFailure { err ->
                    syncNotice = handleApiFailure(err, "Couldn't save your changes, try again later")
                }
        }
    }

    fun deleteActiveTrip(tripId: String) {
        syncNotice = ""
        scope.launch {
            aws.deleteTrip(tripId)
                .onSuccess {
                    trips = trips.filterNot { it.id == tripId }
                    editingTrip = false
                    selectedTripId = ""
                    activeTab = 0
                }
                .onFailure { err ->
                    syncNotice = handleApiFailure(err, "Couldn't delete this trip right now, try again later")
                }
        }
    }

    fun updateCircleLabels(id: String, relation: String, close: Boolean) {
        scope.launch {
            aws.updateCircleLabels(id, relation, close)
                .onSuccess { updated -> circle = circle.map { if (it.connectionId == id) updated else it } }
                .onFailure { syncNotice = handleApiFailure(it, "Couldn’t update contact.") }
        }
    }

    fun saveUserProfile(next: UserProfile) {
        syncNotice = ""
        scope.launch {
            aws.saveProfile(next)
                .onSuccess { synced ->
                    profile = synced
                    syncNotice = "Profile saved"
                    val active = awsSession
                    if (active != null) {
                        if (synced.isParent && !active.isAdmin) {
                            aws.fetchFamilyInbox().onSuccess { familyProposals = it }
                        } else {
                            aws.fetchTrips().onSuccess { trips = it }
                        }
                    }
                }
                .onFailure { err ->
                    syncNotice = handleApiFailure(err, "Couldn't save your changes, try again later")
                }
        }
    }

    fun switchMode(nextRole: String) {
        val active = awsSession ?: return
        val current = profile ?: return
        if (active.isAdmin || switchingModeTarget != null) return
        val normalized = if (nextRole.equals("parent", ignoreCase = true)) "parent" else "traveler"
        if (current.role == normalized) return
        switchingModeTarget = normalized
        syncNotice = ""
        selectedTripId = ""
        selectedRegionCode = ""
        homeTab = 0
        scope.launch {
            val startedAt = System.currentTimeMillis()
            val updated = current.copy(
                role = normalized,
                onboardingCompleted = true,
                updatedAt = now(),
            )
            val result = aws.saveProfile(updated)
            result.onSuccess { synced ->
                profile = synced
                if (synced.isParent) {
                    aws.fetchFamilyInbox().onSuccess { familyProposals = it }
                    trips = emptyList()
                } else {
                    aws.fetchTrips().onSuccess { trips = it }
                }
            }.onFailure { err ->
                syncNotice = handleApiFailure(err, "Couldn't switch mode right now, try again later")
            }
            val elapsed = System.currentTimeMillis() - startedAt
            val remaining = (950L - elapsed).coerceAtLeast(0L)
            if (remaining > 0L) delay(remaining)
            switchingModeTarget = null
        }
    }

    fun goHome() {
        selectedTripId = ""
        selectedRegionCode = ""
        activeTab = 0
    }

    BackHandler(currentTrip != null || currentRegion != null) {
        when {
            currentTrip != null && activeTab != 0 -> activeTab = 0
            currentTrip != null -> selectedTripId = ""
            currentRegion != null -> selectedRegionCode = ""
        }
    }

    JaauKyaTheme(profile?.theme ?: "sunset") {
        val activeSession = awsSession
        val activeProfile = profile

        when {
            // Gate 1: No backend configured -> Fail closed
            !aws.isConfigured -> {
                FailClosedGateScreen(
                    icon = Icons.Rounded.CloudOff,
                    title = "Service Unavailable",
                    message = "Jaau Kya? is currently unavailable. Please try again later.",
                    primaryLabel = "Try again",
                    onPrimary = {
                        // Re-check configuration / session state
                        awsSession = aws.currentSession()
                    },
                )
            }

            // Gate 2: Not authenticated -> Full-screen mandatory login
            activeSession == null || activeSession.isExpired() -> {
                AuthGateScreen(
                    aws = aws,
                    initialError = authError,
                    onSignedIn = { nextSession ->
                        authError = ""
                        awsSession = nextSession
                    },
                )
            }

            // Gate 3: Account suspended
            suspendedMessage.isNotBlank() -> {
                FailClosedGateScreen(
                    icon = Icons.Rounded.Block,
                    title = "Account Suspended",
                    message = suspendedMessage,
                    primaryLabel = "Sign out",
                    onPrimary = { handleSignOut() },
                )
            }

            // Gate 4: Backend unreachable -> Fail closed (no fake local fallback)
            backendError.isNotBlank() -> {
                FailClosedGateScreen(
                    icon = Icons.Rounded.WifiOff,
                    title = "Unable to Connect",
                    message = backendError,
                    primaryLabel = "Retry",
                    onPrimary = { hydrateFromBackend(activeSession) },
                    secondaryLabel = "Sign out",
                    onSecondary = { handleSignOut() },
                )
            }

            // Gate 5: Hydrating verified backend profile
            loadingBackend || activeProfile == null -> {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                            Text("Verifying your account…", fontSize = 14.sp, color = JaauKyaColors.Muted)
                        }
                    }
                }
            }

            // Gate 5b: Short mode-switch transition screen
            switchingModeTarget != null -> {
                ModeSwitchScreen(isGuardianMode = switchingModeTarget == "parent")
            }

            // Gate 6: Mandatory post-login onboarding persisted directly to backend
            !activeProfile.onboardingCompleted -> {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background,
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .safeDrawingPadding(),
                        contentAlignment = Alignment.TopCenter,
                    ) {
                        OnboardingScreen(
                            initialProfile = activeProfile.copy(
                                displayName = activeProfile.displayName.ifBlank { activeSession.name },
                                email = activeProfile.email.ifBlank { activeSession.email },
                            ),
                            initialCircle = circle,
                            regions = regions,
                            isAdmin = activeSession.isAdmin,
                            busy = onboardingBusy,
                            errorMessage = onboardingError,
                            onCompleteSetup = { completedProfile, initialContacts ->
                                onboardingBusy = true
                                onboardingError = ""
                                scope.launch {
                                    val savedProfileRes = aws.saveProfile(completedProfile)
                                    val savedProfile = savedProfileRes.getOrElse { err ->
                                        onboardingError = handleApiFailure(err, "Couldn't save your profile right now.")
                                        onboardingBusy = false
                                        return@launch
                                    }
                                    val syncedContacts = mutableListOf<CircleContact>()
                                    initialContacts.forEach { contact ->
                                        aws.addCircleContact(
                                            displayName = contact.displayName,
                                            email = contact.email,
                                            phone = contact.phone,
                                            relation = contact.relation,
                                            role = contact.role,
                                        ).onSuccess { syncedContacts += it }
                                    }
                                    profile = savedProfile
                                    if (syncedContacts.isNotEmpty()) circle = syncedContacts
                                    onboardingBusy = false
                                    hydrateFromBackend(activeSession)
                                }
                            },
                            onSignOut = { handleSignOut() },
                        )
                    }
                }
            }

            // Verified & Onboarded Workspace (Role-Aware)
            else -> {
                RefreshPush(aws,activeSession.sub)
                var showNotices by remember(activeSession.sub) { mutableStateOf(false) }
                if (showNotices) AlertDialog(onDismissRequest = { showNotices = false },
                    title = { Text("Notifications") },
                    text = {
                        Column(Modifier.verticalScroll(rememberScrollState())) {
                            PushControl(aws,activeSession.sub)
                            var activity by remember { mutableStateOf<CircleActivity?>(null) }
                            var failed by remember { mutableStateOf(false) }
                            LaunchedEffect(Unit) {
                                aws.circleActivity("list").onSuccess { activity = it }.onFailure { failed = true }
                            }
                            val alerts = activity
                            if (failed) Text("Couldn’t load updates.")
                            else if (alerts == null) LinearProgressIndicator()
                            else {
                                val incoming = alerts.requests.count { it.incoming }
                                if (incoming > 0) Text("$incoming pending requests")
                                if (incoming == 0 && alerts.alerts.isEmpty()) Text("You’re caught up")
                                alerts.alerts.forEach { Text(it.text,Modifier.padding(vertical=8.dp)); HorizontalDivider() }
                            }
                        }
                    },
                    confirmButton = { TextButton(onClick = { showNotices=false; homeTab=if(activeSession.isAdmin) 5 else 4 }) { Text("My Circle") } },
                    dismissButton = { TextButton(onClick = { showNotices=false }) { Text("Close") } })
                val isAdmin = activeSession.isAdmin
                val isParentOnly = activeProfile.isParent && !isAdmin
                val maxHomeTab = if (isAdmin) 5 else 4
                val safeHomeTab = homeTab.coerceIn(0, maxHomeTab)

                val windowFocused = androidx.compose.ui.platform.LocalWindowInfo.current.isWindowFocused
                LaunchedEffect(activeSession.sub, safeHomeTab, windowFocused) {
                    if (windowFocused && safeHomeTab == maxHomeTab) {
                        val previous = circle
                        aws.fetchCircle().onSuccess { latest ->
                            if (circle == previous) {
                                circle = latest
                                if (latest.any { added -> previous.none { it.connectionId == added.connectionId } })
                                    syncNotice = "New connection in your Circle"
                            }
                        }
                    }
                }
                var inConversation by remember(activeSession.sub) { mutableStateOf(false) }
                var openMyPhotos by remember(activeSession.sub) { mutableStateOf(false) }
                Scaffold(
                    containerColor = MaterialTheme.colorScheme.background,
                    bottomBar = {
                        when {
                            currentTrip != null && activeTab == 4 -> Unit
                            currentTrip == null && safeHomeTab == 3 && inConversation -> Unit
                            currentTrip != null -> TripBottomBar(
                                selectedTab = activeTab,
                                onSelectTab = { activeTab = it },
                            )
                            currentRegion != null -> {}
                            else -> HomeBottomBar(
                                selectedTab = safeHomeTab,
                                isParentOnly = isParentOnly,
                                isAdmin = isAdmin,
                                onSelectTab = { openMyPhotos = false; homeTab = it },
                            )
                        }
                    },
                ) { pad ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(MaterialTheme.colorScheme.background)
                            .padding(pad),
                        contentAlignment = Alignment.TopCenter,
                    ) {
                        when {
                            currentTrip != null -> {
                                key(currentTrip.id) {
                                    Column(
                                        modifier = Modifier
                                            .widthIn(max = 640.dp)
                                            .fillMaxSize(),
                                    ) {
                                        if (activeTab != 0) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(horizontal = 16.dp, vertical = 10.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                            ) {
                                                CircleIconButton(
                                                    icon = Icons.Rounded.ArrowBackIosNew,
                                                    contentDescription = "All trips",
                                                    onClick = ::goHome,
                                                )
                                                Column(Modifier.weight(1f)) {
                                                    Text(
                                                        text = currentTrip.title,
                                                        fontSize = 20.sp,
                                                        fontWeight = FontWeight.ExtraBold,
                                                        color = JaauKyaColors.Charcoal,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                    )
                                                    Text(
                                                        text = listOf(currentTrip.origin, currentTrip.destination)
                                                            .filter(String::isNotBlank)
                                                            .joinToString(" → ")
                                                            .ifBlank { currentTrip.dates },
                                                        fontSize = 12.sp,
                                                        color = JaauKyaColors.Muted,
                                                        maxLines = 1,
                                                    )
                                                }
                                                CircleIconButton(
                                                    icon = Icons.Rounded.Edit,
                                                    contentDescription = "Edit trip",
                                                    onClick = { editingTrip = true },
                                                )
                                            }
                                        }
                                        if (syncNotice.isNotBlank()) {
                                            Text(
                                                text = syncNotice,
                                                color = JaauKyaColors.StatusAmber,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
                                            )
                                        }
                                        key(activeTab) {
                                            when (activeTab) {
                                                0 -> TripDetailScreen(
                                                    trip = currentTrip,
                                                    region = regions.firstOrNull { it.code == currentTrip.regionCode },
                                                    aws = aws,
                                                    onBack = ::goHome,
                                                    onEditTrip = { editingTrip = true },
                                                    onUpdate = ::updateTrip,
                                                    onNavigateTab = { activeTab = it },
                                                    onInvite = {
                                                        scope.launch {
                                                            aws.createCircleInvite().onSuccess { code ->
                                                                val invitation = AndroidIntegrations.referralLink(invite = code)
                                                                val intent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                                                                    type = "text/plain"
                                                                    putExtra(android.content.Intent.EXTRA_TEXT, "Connect on Jaau Kya? to plan \"${currentTrip.title}\" together. $invitation")
                                                                }
                                                                context.startActivity(android.content.Intent.createChooser(intent, "Invite a friend"))
                                                            }.onFailure { syncNotice = handleApiFailure(it, "Couldn’t create invite.") }
                                                        }
                                                    },
                                                )
                                                1 -> Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .verticalScroll(rememberScrollState())
                                                        .padding(horizontal = 20.dp)
                                                        .padding(bottom = 28.dp),
                                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                                ) {
                                                    PlanScreen(currentTrip, ::updateTrip, aws = aws)
                                                }
                                                2 -> Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .verticalScroll(rememberScrollState())
                                                        .padding(horizontal = 20.dp)
                                                        .padding(bottom = 28.dp),
                                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                                ) {
                                                    Checks(currentTrip) { next ->
                                                        val answered = next.tasks.singleOrNull { task ->
                                                            val before = currentTrip.tasks.find { it.id == task.id }
                                                            before != null && task.answers.size == before.answers.size + 1
                                                        }
                                                        if (answered == null) updateTrip(next)
                                                        else scope.launch {
                                                            aws.recordCheck(currentTrip, answered.id, answered.answers.last())
                                                                .onSuccess { saved ->
                                                                    trips = trips.map { if (it.id == saved.id && it.revision < saved.revision) saved else it }
                                                                }
                                                                .onFailure { syncNotice = handleApiFailure(it, "Couldn’t save answer.") }
                                                        }
                                                    }
                                                }
                                                4 -> key(activeSession.sub, currentTrip.id) {
                                                    TripChatScreen(
                                                        trip = currentTrip, aws = aws, circle = circle,
                                                        userSub = activeSession.sub, language = activeProfile.preferredLanguage,
                                                        onAccessLost = { error ->
                                                            handleApiFailure(error, "Trip unavailable.")
                                                            trips = trips.filterNot { it.id == currentTrip.id }
                                                            editingTrip = false
                                                            goHome()
                                                        },
                                                        onApplyPlan = ::updateTrip,
                                                    )
                                                }
                                                3 -> Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .verticalScroll(rememberScrollState())
                                                        .padding(horizontal = 20.dp)
                                                        .padding(bottom = 28.dp),
                                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                                ) {
                                                    Family(
                                                        t = currentTrip,
                                                        aws = aws,
                                                        openFirstDeckOnStart = openFamilyDeckOnStart,
                                                        circle = circle,
                                                        onReload = { latest ->
                                                            trips = trips.map { if (it.id == latest.id && it.revision <= latest.revision) latest else it }
                                                        },
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            currentRegion != null -> {
                                RegionDetailScreen(
                                    region = currentRegion,
                                    profile = activeProfile,
                                    profileStore = profileStore,
                                    aws = aws,
                                    isSignedIn = true,
                                    onBack = { selectedRegionCode = "" },
                                    onUseTemplateTrip = { cloned ->
                                        if (isParentOnly) {
                                            syncNotice = "Switch to Traveller Mode from the home screen to create trips."
                                        } else {
                                            createNewTrip(cloned, openTab = 1)
                                        }
                                    },
                                    onLocalDataChanged = { localDataVersion++ },
                                )
                            }

                            else -> {
                                val profileTabIndex = if (isAdmin) 5 else 4
                                when (safeHomeTab) {
                                    0 -> if (isParentOnly) {
                                        ParentInboxScreen(
                                            userName = activeProfile.displayName.ifBlank { activeSession.name },
                                            avatarUrl = activeProfile.avatarUrl,
                                            proposals = familyProposals,
                                            aws = aws,
                                            onExploreRegions = { homeTab = 1 },
                                            onOpenProfile = { homeTab = profileTabIndex },
                                            onOpenNotices = { showNotices = true },
                                            onRefresh = { hydrateFromBackend(activeSession) },
                                            onSwitchMode = if (isAdmin) null else ({ switchMode(it) }),
                                        )
                                    } else {
                                        TripShelf(
                                            isParentMode = false,
                                            onSwitchMode = if (isAdmin) null else ({ switchMode(it) }),
                                            trips = trips,
                                            isSignedIn = true,
                                            userName = activeProfile.displayName.ifBlank { activeSession.name },
                                            homeCity = activeProfile.homeCity,
                                            aws = aws,
                                            openNearby = { selectedRegionCode = it },
                                            regions = regions,
                                            onOpenTrip = { trip ->
                                                selectedTripId = trip.id
                                                activeTab = 0
                                            },
                                            onCreateTrip = { editingTrip = true },
                                            onOpenProfile = { homeTab = profileTabIndex },
                                            onExploreRegions = { homeTab = 1 },
                                            onOpenNotices = { showNotices = true },
                                            avatarUrl = activeProfile.avatarUrl,
                                        )
                                    }
                                    1 -> ExploreScreen(
                                        regions = regions,
                                        localSpots = emptyList(),
                                        localThreads = emptyList(),
                                        aws = aws,
                                        isSignedIn = true,
                                        onOpenRegion = { reg -> selectedRegionCode = reg.code },
                                        onUseFeaturedTrip = if (isParentOnly) null else ({ cloned -> createNewTrip(cloned, openTab = 1) }),
                                        onStartCustomTrip = if (isParentOnly) null else ({ editingTrip = true }),
                                    )
                                    2 -> GalleryScreen(
                                        openMyPhotos = openMyPhotos,
                                        regions = regions,
                                        profile = activeProfile,
                                        circle = circle,
                                        trips = trips,
                                        aws = aws,
                                    )
                                    3 -> SocialScreen(
                                        isTraveler = !isParentOnly,
                                        onOpenCircle = { homeTab = profileTabIndex },
                                        onConversation = { inConversation = it },
                                        aws = aws,
                                        self = activeSession.sub,
                                        circle = circle,
                                        trips = trips,
                                        onFailure = { handleApiFailure(it, "Couldn’t load chats.") },
                                        onClose = {
                                            homeTab = 0
                                            scope.launch {
                                                aws.fetchTrips().onSuccess { trips = it }
                                                    .onFailure { syncNotice = handleApiFailure(it, "Couldn’t refresh trips.") }
                                            }
                                        },
                                        onOpenTrip = { trip ->
                                            trips = listOf(trip) + trips.filterNot { it.id == trip.id }
                                            selectedTripId = trip.id
                                            activeTab = 0
                                        },
                                        language = activeProfile.preferredLanguage,
                                        onUpdateTrip = ::updateTrip,
                                        onConnected = {
                                            scope.launch { aws.fetchCircle().onSuccess { circle = it } }
                                        },
                                        onInvite = {
                                            scope.launch {
                                                aws.createCircleInvite().onSuccess { code ->
                                                    val invitation = AndroidIntegrations.referralLink(invite = code)
                                                    val intent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                                                        type = "text/plain"
                                                        putExtra(android.content.Intent.EXTRA_TEXT, "Join my travel circle on Jaau Kya? $invitation")
                                                    }
                                                    context.startActivity(android.content.Intent.createChooser(intent, "Share invitation"))
                                                }.onFailure { syncNotice = handleApiFailure(it, "Couldn’t create invite.") }
                                            }
                                        },
                                        onRedeem = { code ->
                                            scope.launch {
                                                aws.redeemCircleInvite(code).onSuccess {
                                                    aws.fetchCircle().onSuccess { circle = it }
                                                }.onFailure { syncNotice = handleApiFailure(it, "Invite unavailable.") }
                                            }
                                        },
                                        onUpdateContact = { id, rel, close ->
                                            scope.launch {
                                                aws.updateCircleLabels(id, rel, close).onSuccess { saved ->
                                                    circle = circle.map { if (it.connectionId == saved.connectionId) saved else it }
                                                }.onFailure { syncNotice = handleApiFailure(it, "Couldn’t update contact.") }
                                            }
                                        },
                                        onRemoveCircleContact = { connectionId ->
                                            scope.launch {
                                                aws.removeCircleContact(connectionId).onSuccess {
                                                    circle = circle.filterNot { it.connectionId == connectionId }
                                                }.onFailure { syncNotice = handleApiFailure(it, "Couldn’t remove contact.") }
                                            }
                                        },
                                    )
                                    4, 5 -> if (isAdmin && safeHomeTab == 4) {
                                        AdminPortalScreen(
                                            aws = aws,
                                            session = activeSession,
                                            regions = regions,
                                            onSessionExpired = { handleSignOut("Please sign in to continue.") },
                                            onRefreshRegions = {
                                                scope.launch {
                                                    aws.fetchRegions().onSuccess { remoteRegs ->
                                                        if (remoteRegs.isNotEmpty()) regions = remoteRegs
                                                    }
                                                }
                                            },
                                        )
                                    } else {
                                        ProfileScreen(
                                            profile = activeProfile,
                                            circle = circle,
                                            regions = regions,
                                            session = activeSession,
                                            statusNotice = syncNotice,
                                            onOpenPhotos = { openMyPhotos = true; homeTab = 2 },
                                            onOpenConnect = { homeTab = 3 },
                                            aws = aws,
                                            onConnected = {
                                                scope.launch { aws.fetchCircle().onSuccess { circle = it } }
                                            },
                                            onInvite = {
                                                scope.launch {
                                                    aws.createCircleInvite().onSuccess { code ->
                                                        val invitation = AndroidIntegrations.referralLink(invite = code)
                                                        val intent = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                                                            type = "text/plain"
                                                            putExtra(android.content.Intent.EXTRA_TEXT, "Join my travel circle on Jaau Kya? $invitation")
                                                        }
                                                        context.startActivity(android.content.Intent.createChooser(intent, "Share invitation"))
                                                    }.onFailure { syncNotice = handleApiFailure(it, "Couldn’t create invite.") }
                                                }
                                            },
                                            onRedeem = { code ->
                                                scope.launch {
                                                    aws.redeemCircleInvite(code).onSuccess {
                                                        aws.fetchCircle().onSuccess { remote -> circle = remote }
                                                        syncNotice = "You are now connected."
                                                    }.onFailure { syncNotice = handleApiFailure(it, "This invitation is invalid or expired.") }
                                                }
                                            },
                                            onSaveProfile = ::saveUserProfile,
                                            onAddCircleContact = { name, email, phone, relation, role ->
                                                scope.launch {
                                                    aws.addCircleContact(name, email, phone, relation, role)
                                                        .onSuccess { remote ->
                                                            circle = listOf(remote.copy(phone = remote.phone ?: phone)) + circle
                                                            syncNotice = ""
                                                        }
                                                        .onFailure { err ->
                                                            syncNotice = handleApiFailure(err, "Couldn't save your changes, try again later")
                                                        }
                                                }
                                            },
                                            onUpdateContact = ::updateCircleLabels,
                                            onRemoveCircleContact = { id ->
                                                scope.launch {
                                                    aws.removeCircleContact(id)
                                                        .onSuccess { circle = circle.filterNot { it.connectionId == id } }
                                                        .onFailure { err ->
                                                            syncNotice = handleApiFailure(err, "Couldn't save your changes, try again later")
                                                        }
                                                }
                                            },
                                            onOpenAdminPortal = if (isAdmin) ({ homeTab = 4 }) else null,
                                            onSignOut = { handleSignOut() },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                if (editingTrip && !isParentOnly && currentTrip != null) {
                    TripPlannerDialog(
                        trip = currentTrip,
                        aws = aws,
                        onUpdate = { next -> updateTrip(next) },
                        onClose = { editingTrip = false },
                        onDelete = {
                            if (selectedTripId.isNotBlank()) deleteActiveTrip(selectedTripId) else editingTrip = false
                        },
                    )
                } else if (editingTrip && !isParentOnly) {
                    TripForm(
                        t = currentTrip,
                        dismiss = { editingTrip = false },
                        firstName = activeProfile.displayName.ifBlank { activeSession.name }.substringBefore(" ").ifBlank { "Friend" },
                        circle = circle,
                        aws = aws,
                        save = { next ->
                            if (currentTrip == null) {
                                createNewTrip(next, openTab = 0, inviteSelected = true)
                            } else {
                                updateTrip(next)
                                editingTrip = false
                            }
                        },
                        delete = {
                            if (selectedTripId.isNotBlank()) {
                                deleteActiveTrip(selectedTripId)
                            } else {
                                editingTrip = false
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun ParentInboxScreen(
    aws: AwsGatewayClient,
    userName: String,
    avatarUrl: String? = null,
    proposals: List<InboxProposal>,
    onExploreRegions: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenNotices: () -> Unit = {},
    onRefresh: () -> Unit,
    onSwitchMode: ((String) -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    var opening by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<FamilyReview?>(null) }
    selected?.let { review ->
        FamilySwipeDeckDialog(review, aws = aws, onClose = { selected = null })
    }
    Column(
        modifier = Modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Panel(containerColor = JaauKyaColors.PastelSky) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        text = "Hi, $userName",
                        fontSize = 24.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text(
                        text = "Guardian & Dear Ones Inbox",
                        fontSize = 13.sp,
                        color = JaauKyaColors.Muted,
                    )
                }
                if (onSwitchMode != null) {
                    ModeToggleSwitch(
                        isGuardianMode = true,
                        onToggle = { onSwitchMode("traveler") },
                    )
                    Spacer(Modifier.width(8.dp))
                }
                CircleIconButton(Icons.Rounded.Notifications, "Notifications", onClick = onOpenNotices)
                Spacer(Modifier.width(8.dp))
                CircleIconButton(Icons.Rounded.Refresh, "Refresh inbox", onClick = onRefresh)
                Spacer(Modifier.width(8.dp))
                Surface(
                    onClick = onOpenProfile,
                    modifier = Modifier.size(40.dp),
                    shape = CircleShape,
                    color = JaauKyaColors.CoralSoft,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (avatarUrl?.startsWith("https://") == true) {
                            GalleryPhoto(avatarUrl, userName, Modifier.fillMaxSize(), thumbnail = true)
                        } else {
                            Text(userName.take(1).uppercase().ifBlank { "J" }, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                        }
                    }
                }
            }
        }

        if (proposals.isEmpty()) {
            Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                Text("No shared family proposals yet", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.height(6.dp))
                Text(
                    "When someone in your family shares a trip proposal with your email, it will appear here for review.",
                    fontSize = 13.sp,
                    color = JaauKyaColors.Muted,
                )
                Spacer(Modifier.height(12.dp))
                CoralPillButton(
                    text = "Explore India regions",
                    leadingIcon = Icons.Rounded.Explore,
                    onClick = onExploreRegions,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        } else {
            if (problem.isNotBlank()) Text(problem)
            proposals.forEach { prop ->
                Panel(containerColor = JaauKyaColors.SurfaceWhite) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusPill("v${prop.latestVersion}", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
                        StatusPill("${prop.openQuestions} open checks", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(prop.title, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Text("${prop.origin} → ${prop.destination} · ${prop.dates}", fontSize = 13.sp, color = JaauKyaColors.Muted)
                    Text("${prop.travelerCount} travelers · Shared for ${prop.recipient}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                    Button(enabled = !opening, onClick = {
                        opening = true
                        problem = ""
                        scope.launch {
                            aws.fetchFamilyVersion(prop.tripId, prop.latestVersion)
                                .onSuccess { selected = it }
                                .onFailure { problem = it.message ?: "Couldn’t open this deck." }
                            opening = false
                        }
                    }) { Text("Review & give feedback") }
                }
            }
        }
    }
}

@Composable
private fun HomeBottomBar(
    selectedTab: Int,
    isParentOnly: Boolean,
    isAdmin: Boolean,
    onSelectTab: (Int) -> Unit,
) {
    val entries = buildList {
        add(if (isParentOnly) "Family" to Icons.Rounded.Favorite else "Home" to Icons.Rounded.Home)
        add("Explore" to Icons.Rounded.Explore)
        add("Stories" to Icons.Rounded.PhotoLibrary)
        add("Connect" to Icons.Rounded.People)
        if (isAdmin) {
            add("Admin" to Icons.Rounded.AdminPanelSettings)
        }
        add("Profile" to Icons.Rounded.Person)
    }
    Surface(
        color = JaauKyaColors.SurfaceWhite,
        shadowElevation = 6.dp,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 6.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            entries.forEachIndexed { idx, (label, icon) ->
                BottomTabItem(
                    icon = icon,
                    label = label,
                    selected = selectedTab == idx,
                    onClick = { onSelectTab(idx) },
                    compact = true,
                )
            }
        }
    }
}

@Composable
private fun TripBottomBar(
    selectedTab: Int,
    onSelectTab: (Int) -> Unit,
) {
    val entries = listOf(
        "Trip" to Icons.Rounded.Explore,
        "Plan" to Icons.Rounded.Route,
        "Checks" to Icons.Rounded.Checklist,
        "Family" to Icons.Rounded.Favorite,
        "Chat" to Icons.Rounded.ChatBubbleOutline,
    )
    Surface(
        color = JaauKyaColors.SurfaceWhite,
        shadowElevation = 6.dp,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            entries.forEachIndexed { idx, (label, icon) ->
                BottomTabItem(
                    icon = icon,
                    label = label,
                    selected = selectedTab == idx,
                    onClick = { onSelectTab(idx) },
                )
            }
        }
    }
}

@Composable
private fun BottomTabItem(
    icon: ImageVector,
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    compact: Boolean = false,
) {
    val tint = if (selected) MaterialTheme.colorScheme.primary else JaauKyaColors.Muted
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = if (compact) 4.dp else 10.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(22.dp))
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = tint,
            maxLines = 1,
        )
        Box(
            modifier = Modifier
                .size(4.dp)
                .clip(CircleShape)
                .background(if (selected) MaterialTheme.colorScheme.primary else Color.Transparent),
        )
    }
}

@Composable
internal fun ModeToggleSwitch(
    isGuardianMode: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val label = if (isGuardianMode) "Switch to Traveller Mode" else "Switch to Guardian Mode"
    val travelerBg by animateColorAsState(
        targetValue = if (!isGuardianMode) MaterialTheme.colorScheme.primary else Color.Transparent,
        animationSpec = tween(200),
        label = "travelerModeBg",
    )
    val guardianBg by animateColorAsState(
        targetValue = if (isGuardianMode) JaauKyaColors.Charcoal else Color.Transparent,
        animationSpec = tween(200),
        label = "guardianModeBg",
    )
    val travelerTint by animateColorAsState(
        targetValue = if (!isGuardianMode) Color.White else JaauKyaColors.Muted,
        animationSpec = tween(200),
        label = "travelerModeTint",
    )
    val guardianTint by animateColorAsState(
        targetValue = if (isGuardianMode) Color.White else JaauKyaColors.Muted,
        animationSpec = tween(200),
        label = "guardianModeTint",
    )
    Surface(
        modifier = modifier
            .height(40.dp)
            .semantics { contentDescription = label }
            .clip(CircleShape)
            .clickable(role = Role.Switch, onClick = onToggle),
        shape = CircleShape,
        color = JaauKyaColors.SurfaceWhite,
        border = BorderStroke(1.dp, JaauKyaColors.Divider),
        shadowElevation = 1.dp,
    ) {
        Row(
            modifier = Modifier.padding(3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(travelerBg),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Backpack,
                    contentDescription = null,
                    tint = travelerTint,
                    modifier = Modifier.size(17.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(guardianBg),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Shield,
                    contentDescription = null,
                    tint = guardianTint,
                    modifier = Modifier.size(17.dp),
                )
            }
        }
    }
}

@Composable
private fun ModeSwitchScreen(isGuardianMode: Boolean) {
    val bgColor = if (isGuardianMode) JaauKyaColors.PastelSky else JaauKyaColors.PastelCream
    val haloColor = if (isGuardianMode) JaauKyaColors.SurfaceWhite.copy(alpha = 0.85f) else MaterialTheme.colorScheme.primaryContainer
    val badgeColor = if (isGuardianMode) JaauKyaColors.Charcoal else MaterialTheme.colorScheme.primary
    val icon = if (isGuardianMode) Icons.Rounded.Shield else Icons.Rounded.Backpack
    val title = if (isGuardianMode) "Guardian Mode" else "Traveller Mode"
    val subtitle = if (isGuardianMode) {
        "Preparing your family review inbox…"
    } else {
        "Preparing your trips and plans…"
    }

    Surface(Modifier.fillMaxSize(), color = bgColor) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding()
                .padding(32.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(116.dp)
                        .clip(CircleShape)
                        .background(haloColor),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(80.dp)
                            .clip(CircleShape)
                            .background(badgeColor),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = title,
                            tint = Color.White,
                            modifier = Modifier.size(40.dp),
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    text = title,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
                Text(
                    text = subtitle,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                    color = JaauKyaColors.Muted,
                )
                Spacer(Modifier.height(8.dp))
                CircularProgressIndicator(
                    color = badgeColor,
                    strokeWidth = 3.dp,
                    modifier = Modifier.size(28.dp),
                )
            }
        }
    }
}
