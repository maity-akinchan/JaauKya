package com.jaaukya.app

import androidx.activity.compose.BackHandler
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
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
) {
    val context = LocalContext.current
    val store = remember { TripStore(context) }
    val profileStore = remember { LocalProfileStore(context) }
    val aws = remember { AwsGatewayClient(context) }
    val scope = rememberCoroutineScope()

    val regions = remember { SeedRepository.regions(context) }

    var trips by remember { mutableStateOf(store.load()) }
    var profile by remember { mutableStateOf(profileStore.loadProfile()) }
    var circle by remember { mutableStateOf(profileStore.loadCircle()) }

    var selectedTripId by rememberSaveable { mutableStateOf(initialTripId) }
    var selectedRegionCode by rememberSaveable { mutableStateOf("") }
    var homeTab by rememberSaveable { mutableIntStateOf(initialHomeTab) } // 0: Trips, 1: Explore, 2: Community, 3: Profile
    var activeTab by rememberSaveable { mutableIntStateOf(initialTab) }

    var editingTrip by rememberSaveable { mutableStateOf(openNewTripOnStart) }
    var showAccountSheet by rememberSaveable { mutableStateOf(false) }
    var awsSession by remember { mutableStateOf(aws.currentSession()) }
    var syncNotice by remember { mutableStateOf("") }
    var localDataVersion by remember { mutableIntStateOf(0) }

    val currentTrip = trips.find { it.id == selectedTripId }
    val currentRegion = regions.find { it.code == selectedRegionCode }
    val isSignedIn = awsSession != null && aws.isConfigured

    fun saveAll(next: List<Trip>) {
        store.save(next)
        trips = next
    }

    fun updateTrip(next: Trip) {
        saveAll(trips.map { if (it.id == next.id) next else it })
        if (isSignedIn) {
            scope.launch {
                aws.saveTripOptimistic(next).onSuccess { synced ->
                    saveAll(trips.map { if (it.id == synced.id) synced else it })
                    syncNotice = ""
                }.onFailure { err ->
                    syncNotice = err.message ?: "Saved on this device"
                }
            }
        }
    }

    fun saveUserProfile(next: UserProfile) {
        profile = next
        profileStore.saveProfile(next)
        if (isSignedIn) {
            scope.launch {
                aws.saveProfile(next)
                    .onSuccess { synced ->
                        profile = synced
                        profileStore.saveProfile(synced)
                        syncNotice = "Profile saved"
                    }
                    .onFailure {
                        syncNotice = "Saved on this device"
                    }
            }
        } else {
            syncNotice = "Profile saved on this device"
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

    JaauKyaTheme {
        if (!profile.onboardingCompleted) {
            Surface(
                modifier = Modifier.fillMaxSize(),
                color = JaauKyaColors.Canvas,
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .safeDrawingPadding(),
                    contentAlignment = Alignment.TopCenter,
                ) {
                    OnboardingScreen(
                        initialProfile = profile,
                        initialCircle = circle,
                        regions = regions,
                        onCompleteGuest = { completedProfile, initialContacts ->
                            profile = completedProfile
                            profileStore.saveProfile(completedProfile)
                            circle = initialContacts
                            profileStore.saveCircle(initialContacts)
                        },
                        onOpenSignIn = { draftProfile, initialContacts ->
                            profile = draftProfile
                            profileStore.saveProfile(draftProfile)
                            circle = initialContacts
                            profileStore.saveCircle(initialContacts)
                            showAccountSheet = true
                        },
                    )
                }
            }
        } else {
            Scaffold(
                containerColor = JaauKyaColors.Canvas,
                bottomBar = {
                    when {
                        currentTrip != null -> TripBottomBar(
                            selectedTab = activeTab,
                            onSelectTab = { activeTab = it },
                        )
                        currentRegion != null -> {}
                        else -> HomeBottomBar(
                            selectedTab = homeTab,
                            onSelectTab = { homeTab = it },
                        )
                    }
                },
            ) { pad ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(JaauKyaColors.Canvas)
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
                                                onBack = ::goHome,
                                                onEditTrip = { editingTrip = true },
                                                onUpdate = ::updateTrip,
                                                onNavigateTab = { activeTab = it },
                                            )
                                            1 -> Column(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .verticalScroll(rememberScrollState())
                                                    .padding(horizontal = 20.dp)
                                                    .padding(bottom = 28.dp),
                                                verticalArrangement = Arrangement.spacedBy(14.dp),
                                            ) {
                                                PlanScreen(currentTrip, ::updateTrip)
                                            }
                                            2 -> Column(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .verticalScroll(rememberScrollState())
                                                    .padding(horizontal = 20.dp)
                                                    .padding(bottom = 28.dp),
                                                verticalArrangement = Arrangement.spacedBy(14.dp),
                                            ) {
                                                Checks(currentTrip, ::updateTrip)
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
                                                    update = ::updateTrip,
                                                    openFirstDeckOnStart = openFamilyDeckOnStart,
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
                                profile = profile,
                                profileStore = profileStore,
                                aws = aws,
                                isSignedIn = isSignedIn,
                                onBack = { selectedRegionCode = "" },
                                onUseTemplateTrip = { cloned ->
                                    val updated = listOf(cloned) + trips
                                    saveAll(updated)
                                    if (isSignedIn) {
                                        scope.launch {
                                            aws.saveTripOptimistic(cloned).onSuccess { synced ->
                                                saveAll(trips.map { if (it.id == synced.id) synced else it })
                                            }
                                        }
                                    }
                                    selectedRegionCode = ""
                                    selectedTripId = cloned.id
                                    activeTab = 1
                                },
                                onLocalDataChanged = { localDataVersion++ },
                            )
                        }

                        else -> {
                            when (homeTab) {
                                0 -> TripShelf(
                                    trips = trips,
                                    isSignedIn = isSignedIn,
                                    userName = profile.displayName.ifBlank { awsSession?.name ?: "Aanya" },
                                    homeCity = profile.homeCity,
                                    regions = regions,
                                    onOpenTrip = { trip ->
                                        selectedTripId = trip.id
                                        activeTab = 0
                                    },
                                    onCreateTrip = { editingTrip = true },
                                    onOpenProfile = { homeTab = 3 },
                                    onExploreRegions = { homeTab = 1 },
                                )
                                1 -> ExploreScreen(
                                    regions = regions,
                                    localSpots = remember(localDataVersion) { profileStore.loadLocalSpots() },
                                    localThreads = remember(localDataVersion) { profileStore.loadLocalThreads() },
                                    aws = aws,
                                    isSignedIn = isSignedIn,
                                    onOpenRegion = { reg -> selectedRegionCode = reg.code },
                                )
                                2 -> CommunityHubScreen(
                                    regions = regions,
                                    profile = profile,
                                    profileStore = profileStore,
                                    aws = aws,
                                    isSignedIn = isSignedIn,
                                    onOpenRegion = { reg -> selectedRegionCode = reg.code },
                                    onLocalDataChanged = { localDataVersion++ },
                                )
                                3 -> ProfileScreen(
                                    profile = profile,
                                    circle = circle,
                                    regions = regions,
                                    session = awsSession,
                                    statusNotice = syncNotice,
                                    onSaveProfile = ::saveUserProfile,
                                    onAddCircleContact = { name, email, phone, relation, role ->
                                        val localContact = CircleContact(
                                            displayName = name,
                                            email = email,
                                            phone = phone,
                                            relation = relation,
                                            role = role,
                                        )
                                        val updated = circle + localContact
                                        circle = updated
                                        profileStore.saveCircle(updated)
                                        if (isSignedIn) {
                                            scope.launch {
                                                aws.addCircleContact(name, email, relation, role)
                                                    .onSuccess { remote ->
                                                        val synced = updated.map {
                                                            if (it.connectionId == localContact.connectionId) {
                                                                remote.copy(phone = phone)
                                                            } else it
                                                        }
                                                        circle = synced
                                                        profileStore.saveCircle(synced)
                                                    }
                                                    .onFailure { err ->
                                                        syncNotice = err.message ?: "Couldn't save your changes, try again later"
                                                    }
                                            }
                                        }
                                    },
                                    onRemoveCircleContact = { id ->
                                        val updated = circle.filterNot { it.connectionId == id }
                                        circle = updated
                                        profileStore.saveCircle(updated)
                                        if (isSignedIn) {
                                            scope.launch {
                                                aws.removeCircleContact(id).onFailure { err ->
                                                    syncNotice = err.message ?: "Couldn't save your changes, try again later"
                                                }
                                            }
                                        }
                                    },
                                    onOpenAccountDialog = { showAccountSheet = true },
                                    onSignOut = {
                                        aws.signOut()
                                        awsSession = null
                                        syncNotice = "Signed out"
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        if (editingTrip) {
            TripForm(
                t = currentTrip,
                dismiss = { editingTrip = false },
                save = { next ->
                    if (currentTrip == null) {
                        saveAll(listOf(next) + trips)
                        if (isSignedIn) {
                            scope.launch {
                                aws.saveTripOptimistic(next)
                                    .onSuccess { synced ->
                                        saveAll(trips.map { if (it.id == synced.id) synced else it })
                                    }
                                    .onFailure { err ->
                                        syncNotice = err.message ?: "Saved on this device"
                                    }
                            }
                        }
                    } else {
                        updateTrip(next)
                    }
                    editingTrip = false
                    selectedTripId = next.id
                },
                delete = {
                    saveAll(trips.filterNot { it.id == selectedTripId })
                    editingTrip = false
                    goHome()
                },
            )
        }

        if (showAccountSheet) {
            AccountAuthDialog(
                aws = aws,
                session = awsSession,
                defaultDisplayName = profile.displayName,
                onDismiss = { showAccountSheet = false },
                onSignedIn = { nextSession ->
                    awsSession = nextSession
                    val localDraft = profile.copy(
                        email = nextSession.email,
                        displayName = profile.displayName.ifBlank { nextSession.name },
                        onboardingCompleted = true,
                    )
                    val localContacts = circle
                    profile = localDraft
                    profileStore.saveProfile(localDraft)
                    scope.launch {
                        aws.fetchProfile()
                            .onSuccess { remoteProf ->
                                if (remoteProf.onboardingCompleted && remoteProf.displayName.isNotBlank()) {
                                    profile = remoteProf
                                    profileStore.saveProfile(remoteProf)
                                } else {
                                    aws.saveProfile(localDraft).onSuccess { savedProf ->
                                        profile = savedProf
                                        profileStore.saveProfile(savedProf)
                                    }
                                }
                            }
                            .onFailure {
                                aws.saveProfile(localDraft).onSuccess { savedProf ->
                                    profile = savedProf
                                    profileStore.saveProfile(savedProf)
                                }
                            }

                        aws.fetchCircle().onSuccess { remoteCircle ->
                            if (remoteCircle.isNotEmpty()) {
                                circle = remoteCircle
                                profileStore.saveCircle(remoteCircle)
                            } else if (localContacts.isNotEmpty()) {
                                val syncedContacts = mutableListOf<CircleContact>()
                                localContacts.forEach { contact ->
                                    aws.addCircleContact(
                                        displayName = contact.displayName,
                                        email = contact.email,
                                        relation = contact.relation,
                                        role = contact.role,
                                    ).onSuccess { syncedContacts += it }
                                }
                                if (syncedContacts.isNotEmpty()) {
                                    circle = syncedContacts
                                    profileStore.saveCircle(syncedContacts)
                                }
                            }
                        }

                        aws.fetchTrips().onSuccess { remoteTrips ->
                            if (remoteTrips.isNotEmpty()) saveAll(remoteTrips)
                        }
                    }
                    showAccountSheet = false
                },
                onSignOut = {
                    aws.signOut()
                    awsSession = null
                    showAccountSheet = false
                },
            )
        }
    }
}

@Composable
private fun HomeBottomBar(
    selectedTab: Int,
    onSelectTab: (Int) -> Unit,
) {
    val entries = listOf(
        "Trips" to Icons.Rounded.Home,
        "Explore" to Icons.Rounded.Explore,
        "Community" to Icons.Rounded.Forum,
        "Profile" to Icons.Rounded.Person,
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
                .padding(horizontal = 10.dp, vertical = 10.dp),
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
private fun TripBottomBar(
    selectedTab: Int,
    onSelectTab: (Int) -> Unit,
) {
    val entries = listOf(
        "Trip" to Icons.Rounded.Explore,
        "Plan" to Icons.Rounded.Route,
        "Checks" to Icons.Rounded.Checklist,
        "Family" to Icons.Rounded.Favorite,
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
) {
    val tint = if (selected) JaauKyaColors.Coral else JaauKyaColors.Muted
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(23.dp))
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = tint,
        )
        Box(
            modifier = Modifier
                .size(4.dp)
                .clip(CircleShape)
                .background(if (selected) JaauKyaColors.Coral else Color.Transparent),
        )
    }
}
