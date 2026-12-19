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
import com.jaaukya.app.network.AwsSession
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

fun art(index: Int) = listOf(
    R.drawable.trip0,
    R.drawable.trip1,
    R.drawable.trip2,
    R.drawable.trip3,
).getOrElse(index) { R.drawable.trip0 }

@Composable
fun JaauKya(
    initialTripId: String = "",
    initialTab: Int = 0,
    openFamilyDeckOnStart: Boolean = false,
) {
    val context = LocalContext.current
    val store = remember { TripStore(context) }
    val aws = remember { AwsGatewayClient(context) }
    val scope = rememberCoroutineScope()

    var trips by remember { mutableStateOf(store.load()) }
    var selectedTripId by rememberSaveable { mutableStateOf(initialTripId) }
    var activeTab by rememberSaveable { mutableIntStateOf(initialTab) }
    var editingTrip by rememberSaveable { mutableStateOf(false) }
    var showAccountSheet by rememberSaveable { mutableStateOf(false) }
    var awsSession by remember { mutableStateOf(aws.currentSession()) }
    var syncNotice by remember { mutableStateOf("") }

    val currentTrip = trips.find { it.id == selectedTripId }

    fun saveAll(next: List<Trip>) {
        store.save(next)
        trips = next
    }

    fun updateTrip(next: Trip) {
        saveAll(trips.map { if (it.id == next.id) next else it })
        if (awsSession != null && aws.isConfigured) {
            scope.launch {
                aws.saveTripOptimistic(next).onSuccess { synced ->
                    saveAll(trips.map { if (it.id == synced.id) synced else it })
                }.onFailure { err ->
                    syncNotice = err.message ?: "Saved locally"
                }
            }
        }
    }

    fun goHome() {
        selectedTripId = ""
        activeTab = 0
    }

    BackHandler(currentTrip != null) {
        if (activeTab == 0) goHome() else activeTab = 0
    }

    JaauKyaTheme {
        Scaffold(
            containerColor = JaauKyaColors.Canvas,
            bottomBar = {
                if (currentTrip == null) {
                    HomeBottomBar(
                        onNewTrip = { editingTrip = true },
                        onAccount = { showAccountSheet = true },
                    )
                } else {
                    TripBottomBar(
                        selectedTab = activeTab,
                        onSelectTab = { activeTab = it },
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
                if (currentTrip == null) {
                    TripShelf(
                        trips = trips,
                        awsConnected = awsSession != null && aws.isConfigured,
                        userName = awsSession?.name ?: "Aanya",
                        onOpenTrip = { trip ->
                            selectedTripId = trip.id
                            activeTab = 0
                        },
                        onCreateTrip = { editingTrip = true },
                        onOpenAccount = { showAccountSheet = true },
                    )
                } else {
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
            }
        }

        if (editingTrip) {
            TripForm(
                t = currentTrip,
                dismiss = { editingTrip = false },
                save = { next ->
                    if (currentTrip == null) saveAll(listOf(next) + trips) else updateTrip(next)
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
            AwsAccountDialog(
                aws = aws,
                session = awsSession,
                onDismiss = { showAccountSheet = false },
                onSignedIn = { nextSession ->
                    awsSession = nextSession
                    scope.launch {
                        aws.fetchTrips().onSuccess { remote ->
                            if (remote.isNotEmpty()) saveAll(remote)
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
    onNewTrip: () -> Unit,
    onAccount: () -> Unit,
) {
    Surface(
        color = JaauKyaColors.SurfaceWhite,
        shadowElevation = 6.dp,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BottomTabItem(Icons.Rounded.Home, "Home", selected = true, onClick = {})
            BottomTabItem(Icons.Rounded.AddCircleOutline, "New Trip", selected = false, onClick = onNewTrip)
            BottomTabItem(Icons.Rounded.CloudQueue, "AWS Sync", selected = false, onClick = onAccount)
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

@Composable
private fun AwsAccountDialog(
    aws: AwsGatewayClient,
    session: AwsSession?,
    onDismiss: () -> Unit,
    onSignedIn: (AwsSession) -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf("") }
    var busy by rememberSaveable { mutableStateOf(false) }

    Editor(
        title = if (session != null) "AWS Account" else "AWS Cognito Sync",
        onDismiss = onDismiss,
        confirmLabel = if (session != null) "Sign out" else if (aws.isConfigured) "Sign in" else "Done",
        onSave = {
            if (session != null) {
                onSignOut()
            } else if (!aws.isConfigured) {
                onDismiss()
            } else {
                busy = true
                error = ""
                scope.launch {
                    aws.signInCognito(email, password)
                        .onSuccess { onSignedIn(it) }
                        .onFailure { error = it.message ?: "Sign-in failed" }
                    busy = false
                }
            }
        },
    ) {
        StatusPill(
            text = if (session != null) "Connected · ${aws.awsRegion}" else if (aws.isConfigured) "Ready to sign in" else "Local Demo Mode",
            backgroundColor = if (session != null) JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
            contentColor = if (session != null) JaauKyaColors.StatusGreen else JaauKyaColors.StatusAmber,
        )
        if (session != null) {
            Text(session.email, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Text("Region: ${aws.awsRegion}", fontSize = 13.sp, color = JaauKyaColors.Muted)
        } else if (aws.isConfigured) {
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Password") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
            if (error.isNotBlank()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        } else {
            Text(
                "Add JAAUKYA_API_BASE_URL and JAAUKYA_COGNITO_CLIENT_ID to local.properties after running cdk deploy.",
                fontSize = 13.sp,
                color = JaauKyaColors.Muted,
            )
        }
    }
}
