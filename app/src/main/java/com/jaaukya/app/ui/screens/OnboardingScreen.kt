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
import androidx.compose.animation.AnimatedContent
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private const val TOTAL_ONBOARDING_STEPS = 4

@Composable
fun OnboardingScreen(
    initialProfile: UserProfile,
    initialCircle: List<CircleContact>,
    regions: List<IndiaRegion>,
    isAdmin: Boolean = false,
    busy: Boolean = false,
    errorMessage: String = "",
    onCompleteSetup: (UserProfile, List<CircleContact>) -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var step by rememberSaveable { mutableIntStateOf(0) }
    var role by rememberSaveable {
        mutableStateOf(
            when {
                isAdmin -> "admin"
                initialProfile.role == "parent" -> "parent"
                else -> "traveler"
            }
        )
    }
    var displayName by rememberSaveable { mutableStateOf(initialProfile.displayName) }
    var homeCity by rememberSaveable { mutableStateOf(initialProfile.homeCity) }
    var homeRegionCode by rememberSaveable { mutableStateOf(initialProfile.homeRegionCode ?: "IN-DL") }
    var language by rememberSaveable { mutableStateOf(initialProfile.preferredLanguage.ifBlank { "en-IN" }) }
    var circle by remember { mutableStateOf(initialCircle) }

    var contactName by rememberSaveable { mutableStateOf("") }
    var contactRelation by rememberSaveable { mutableStateOf("friend") }
    var showRegionPicker by remember { mutableStateOf(false) }
    val haptic = LocalHapticFeedback.current
    val pickContact = rememberContactPicker { picked ->
        if (circle.none { it.displayName.equals(picked.displayName, ignoreCase = true) }) {
            circle = circle + CircleContact(
                displayName = picked.displayName,
                phone = picked.phone,
                relation = contactRelation,
                role = if (contactRelation == "parent" || contactRelation == "guardian") "parent" else "traveler",
            )
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        }
    }

    val selectedRegion = regions.firstOrNull { it.code == homeRegionCode } ?: regions.firstOrNull()

    fun buildProfile(): UserProfile = initialProfile.copy(
        displayName = displayName.trim().ifBlank { "Member" },
        role = if (isAdmin) "admin" else if (role == "parent") "parent" else "traveler",
        homeCity = homeCity.trim().ifBlank { selectedRegion?.capital ?: "" },
        homeRegionCode = selectedRegion?.code,
        preferredLanguage = language,
        onboardingCompleted = true,
        updatedAt = now(),
    )

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .background(JaauKyaColors.Canvas)
            .padding(horizontal = 24.dp, vertical = 18.dp),
    ) {
        // Minimal top navigation: Back (when step > 0), step indicator dots, and Sign out
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (step > 0) {
                CircleIconButton(
                    icon = Icons.Rounded.ArrowBackIosNew,
                    contentDescription = "Previous step",
                    onClick = { step = (step - 1).coerceAtLeast(0) },
                )
            } else {
                Spacer(Modifier.size(42.dp))
            }

            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(TOTAL_ONBOARDING_STEPS) { idx ->
                    val active = idx == step
                    Box(
                        modifier = Modifier
                            .height(6.dp)
                            .width(if (active) 24.dp else 8.dp)
                            .clip(CircleShape)
                            .background(
                                when {
                                    active -> JaauKyaColors.Coral
                                    idx < step -> JaauKyaColors.Charcoal
                                    else -> JaauKyaColors.Divider
                                }
                            ),
                    )
                }
            }

            TextButton(onClick = onSignOut) {
                Text("Sign out", color = JaauKyaColors.Muted, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            }
        }

        if (errorMessage.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            StatusPill(errorMessage, JaauKyaColors.CoralSoft, JaauKyaColors.CoralDeep)
        }
        if (busy) {
            Spacer(Modifier.height(6.dp))
            LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
        }

        // Focused single-task step content
        AnimatedContent(
            targetState = step,
            label = "onboardingStep",
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) { currentStep ->
            when (currentStep) {
                0 -> WelcomeStep()
                1 -> RoleStep(
                    selectedRole = role,
                    onSelectRole = { role = it },
                )
                2 -> AboutYouStep(
                    displayName = displayName,
                    onDisplayNameChange = { displayName = it.take(80) },
                    homeCity = homeCity,
                    onHomeCityChange = { homeCity = it.take(80) },
                    selectedRegion = selectedRegion,
                    regions = regions,
                    showRegionPicker = showRegionPicker,
                    onToggleRegionPicker = { showRegionPicker = it },
                    onSelectRegion = { reg ->
                        homeRegionCode = reg.code
                        if (homeCity.isBlank()) homeCity = reg.capital
                        showRegionPicker = false
                    },
                    language = language,
                    onSelectLanguage = { language = it },
                )
                else -> CircleStep(
                    circle = circle,
                    contactName = contactName,
                    onContactNameChange = { contactName = it.take(60) },
                    contactRelation = contactRelation,
                    onSelectRelation = { contactRelation = it },
                    onAddContact = {
                        val trimmed = contactName.trim()
                        if (trimmed.isNotBlank()) {
                            circle = circle + CircleContact(
                                displayName = trimmed,
                                relation = contactRelation,
                                role = if (contactRelation == "parent" || contactRelation == "guardian") "parent" else "traveler",
                            )
                            contactName = ""
                        }
                    },
                    onRemoveContact = { id ->
                        circle = circle.filterNot { it.connectionId == id }
                    },
                    onPickFromContacts = pickContact,
                )
            }
        }

        // Clean bottom action area (persists directly to backend; zero guest bypass)
        Spacer(Modifier.height(12.dp))
        when (step) {
            0 -> {
                CoralPillButton(
                    text = "Get started",
                    onClick = { step = if (isAdmin) 2 else 1 },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            1, 2 -> {
                CoralPillButton(
                    text = "Continue",
                    onClick = { step += 1 },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            else -> {
                CoralPillButton(
                    text = if (busy) "Saving profile…" else "Finish setup",
                    leadingIcon = Icons.Rounded.CheckCircle,
                    onClick = { if (!busy) onCompleteSetup(buildProfile(), circle) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun WelcomeStep() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(34.dp))
                .background(JaauKyaColors.PastelSky)
                .padding(horizontal = 36.dp, vertical = 28.dp),
            contentAlignment = Alignment.Center,
        ) {
            ArchedArt(
                artRes = R.drawable.region_himachal_pradesh,
                contentDescription = "Indian travel illustration",
                modifier = Modifier.size(196.dp),
                borderWidth = 5.dp,
            )
            Image(
                painter = painterResource(R.drawable.ic_jaaukya_logo),
                contentDescription = "Jaau Kya?",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .size(52.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .border(3.dp, JaauKyaColors.SurfaceWhite, RoundedCornerShape(16.dp)),
            )
        }
        Spacer(Modifier.height(28.dp))
        Text(
            text = "Welcome to Jaau Kya?",
            fontSize = 28.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = "Plan with friends. Share with family.",
            fontSize = 15.sp,
            fontWeight = FontWeight.Medium,
            color = JaauKyaColors.Muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(22.dp))
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        ) {
            StatusPill("36 Regions", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
            StatusPill("Trip Plans", JaauKyaColors.PastelMint, JaauKyaColors.StatusGreen)
            StatusPill("Family Deck", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
        }
    }
}

@Composable
private fun RoleStep(
    selectedRole: String,
    onSelectRole: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = "How are you joining?",
            fontSize = 26.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = "Switch anytime from the home screen.",
            fontSize = 14.sp,
            color = JaauKyaColors.Muted,
        )
        Spacer(Modifier.height(24.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            RoleCard(
                title = "Traveler",
                subtitle = "Plan trips & spots",
                icon = Icons.Rounded.Backpack,
                selected = selectedRole == "traveler",
                onClick = { onSelectRole("traveler") },
                modifier = Modifier.weight(1f),
            )
            RoleCard(
                title = "Guardian / Dear one",
                subtitle = "Review & explore",
                icon = Icons.Rounded.Favorite,
                selected = selectedRole == "parent",
                onClick = { onSelectRole("parent") },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AboutYouStep(
    displayName: String,
    onDisplayNameChange: (String) -> Unit,
    homeCity: String,
    onHomeCityChange: (String) -> Unit,
    selectedRegion: IndiaRegion?,
    regions: List<IndiaRegion>,
    showRegionPicker: Boolean,
    onToggleRegionPicker: (Boolean) -> Unit,
    onSelectRegion: (IndiaRegion) -> Unit,
    language: String,
    onSelectLanguage: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "A little about you",
            fontSize = 26.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
        )
        Text(
            text = "Used for your trip cards and home city.",
            fontSize = 14.sp,
            color = JaauKyaColors.Muted,
        )
        Spacer(Modifier.height(4.dp))
        Panel {
            OutlinedTextField(
                value = displayName,
                onValueChange = onDisplayNameChange,
                label = { Text("Your name") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = homeCity,
                onValueChange = onHomeCityChange,
                label = { Text("Home city") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))
            Box {
                OutlinedButton(
                    onClick = { onToggleRegionPicker(true) },
                    shape = CircleShape,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("State / UT", Modifier.weight(1f), color = JaauKyaColors.Muted)
                    Text(
                        text = selectedRegion?.name ?: "Select",
                        color = JaauKyaColors.Charcoal,
                        fontWeight = FontWeight.Bold,
                    )
                    Icon(Icons.Rounded.ArrowDropDown, null, tint = JaauKyaColors.Charcoal)
                }
                DropdownMenu(
                    expanded = showRegionPicker,
                    onDismissRequest = { onToggleRegionPicker(false) },
                    modifier = Modifier.heightIn(max = 300.dp),
                ) {
                    regions.forEach { reg ->
                        DropdownMenuItem(
                            text = { Text(reg.name) },
                            onClick = { onSelectRegion(reg) },
                        )
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
            Text("Language", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                supportedLanguages.forEach { (code, label) ->
                    DarkFilterPill(label, language == code, { onSelectLanguage(code) })
                }
            }
        }
    }
}

@Composable
private fun CircleStep(
    circle: List<CircleContact>,
    contactName: String,
    onContactNameChange: (String) -> Unit,
    contactRelation: String,
    onSelectRelation: (String) -> Unit,
    onAddContact: () -> Unit,
    onRemoveContact: (String) -> Unit,
    onPickFromContacts: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "Your circle",
            fontSize = 26.sp,
            fontWeight = FontWeight.ExtraBold,
            color = JaauKyaColors.Charcoal,
        )
        Text(
            text = "Save contacts now. Connect later in My Circle.",
            fontSize = 14.sp,
            color = JaauKyaColors.Muted,
        )
        CoralPillButton(
            text = "Pick from contacts",
            leadingIcon = Icons.Rounded.Contacts,
            soft = true,
            onClick = onPickFromContacts,
        )
        Panel(containerColor = JaauKyaColors.PastelCream) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = contactName,
                    onValueChange = onContactNameChange,
                    label = { Text("Name (e.g. Mum, Riya)") },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1f),
                )
                CircleIconButton(
                    icon = Icons.Rounded.Add,
                    contentDescription = "Add to circle",
                    containerColor = JaauKyaColors.Coral,
                    iconTint = JaauKyaColors.SurfaceWhite,
                    onClick = onAddContact,
                )
            }
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                circleRelations.forEach { rel ->
                    DarkFilterPill(
                        label = rel.replaceFirstChar { it.uppercase() },
                        selected = contactRelation == rel,
                        onClick = { onSelectRelation(rel) },
                    )
                }
            }
            if (circle.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                circle.forEach { contact ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(JaauKyaColors.SurfaceWhite)
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(contact.displayName, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal, fontSize = 14.sp)
                            Text(contact.relation.replaceFirstChar { it.uppercase() }, fontSize = 11.sp, color = JaauKyaColors.Muted)
                        }
                        IconButton(onClick = { onRemoveContact(contact.connectionId) }) {
                            Icon(Icons.Rounded.Close, "Remove ${contact.displayName}", tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoleCard(
    title: String,
    subtitle: String,
    icon: ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.heightIn(min = 148.dp),
        shape = RoundedCornerShape(26.dp),
        color = if (selected) JaauKyaColors.Charcoal else JaauKyaColors.SurfaceWhite,
    ) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(if (selected) JaauKyaColors.Coral.copy(alpha = 0.2f) else JaauKyaColors.PastelSky),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    icon,
                    contentDescription = null,
                    tint = if (selected) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
                    modifier = Modifier.size(22.dp),
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = title,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 17.sp,
                    color = if (selected) JaauKyaColors.SurfaceWhite else JaauKyaColors.Charcoal,
                )
                Text(
                    text = subtitle,
                    fontSize = 12.sp,
                    color = if (selected) JaauKyaColors.SurfaceWhite.copy(alpha = 0.78f) else JaauKyaColors.Muted,
                )
            }
        }
    }
}
