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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsSession
import com.jaaukya.app.ui.*

@Composable
fun ProfileScreen(
    profile: UserProfile,
    circle: List<CircleContact>,
    regions: List<IndiaRegion>,
    session: AwsSession?,
    statusNotice: String,
    onSaveProfile: (UserProfile) -> Unit,
    onAddCircleContact: (displayName: String, email: String?, relation: String, role: String) -> Unit,
    onRemoveCircleContact: (String) -> Unit,
    onOpenAccountDialog: () -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var displayName by rememberSaveable(profile.displayName) { mutableStateOf(profile.displayName.ifBlank { "Traveler" }) }
    var homeCity by rememberSaveable(profile.homeCity) { mutableStateOf(profile.homeCity) }
    var role by rememberSaveable(profile.role) { mutableStateOf(profile.role) }
    var homeRegionCode by rememberSaveable(profile.homeRegionCode) { mutableStateOf(profile.homeRegionCode ?: "IN-DL") }
    var language by rememberSaveable(profile.preferredLanguage) { mutableStateOf(profile.preferredLanguage) }
    var showRegionMenu by remember { mutableStateOf(false) }

    var showAddContact by rememberSaveable { mutableStateOf(false) }
    var newContactName by rememberSaveable { mutableStateOf("") }
    var newContactEmail by rememberSaveable { mutableStateOf("") }
    var newContactRelation by rememberSaveable { mutableStateOf("friend") }
    var newContactRole by rememberSaveable { mutableStateOf("traveler") }
    var contactError by rememberSaveable { mutableStateOf("") }

    val selectedRegion = regions.firstOrNull { it.code == homeRegionCode }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Header card
        Panel(containerColor = JaauKyaColors.PastelSky) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(CircleShape)
                        .background(JaauKyaColors.CoralSoft),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = displayName.take(1).uppercase().ifBlank { "J" },
                        fontSize = 22.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        text = displayName.ifBlank { "Traveler" },
                        fontSize = 22.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text(
                        text = "Role: ${if (role == "parent") "Parent" else "Traveler"} · ${homeCity.ifBlank { selectedRegion?.name ?: "India" }}",
                        fontSize = 13.sp,
                        color = JaauKyaColors.Muted,
                    )
                }
                StatusPill(
                    text = if (session != null) "Signed in" else "Guest preview",
                    backgroundColor = if (session != null) JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
                    contentColor = if (session != null) JaauKyaColors.StatusGreen else JaauKyaColors.StatusAmber,
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (session != null) {
                    CoralPillButton(
                        text = "Account (${session.email.substringBefore('@')})",
                        soft = true,
                        onClick = onOpenAccountDialog,
                        modifier = Modifier.weight(1f),
                    )
                    CoralPillButton(
                        text = "Sign out",
                        onClick = onSignOut,
                    )
                } else {
                    CoralPillButton(
                        text = "Sign in or create account",
                        leadingIcon = Icons.Rounded.Person,
                        onClick = onOpenAccountDialog,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        if (statusNotice.isNotBlank()) {
            StatusPill(
                text = statusNotice,
                backgroundColor = JaauKyaColors.PastelMint,
                contentColor = JaauKyaColors.StatusGreen,
            )
        }

        // Edit Profile & Role
        Panel {
            Text("Profile settings", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text("Switch between Traveler and Parent anytime. Both roles have full access to Explore, Spots, and Community.", fontSize = 12.sp, color = JaauKyaColors.Muted)
            Spacer(Modifier.height(10.dp))

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DarkFilterPill("Traveler", role == "traveler", { role = "traveler" })
                DarkFilterPill("Parent", role == "parent", { role = "parent" })
            }
            Spacer(Modifier.height(12.dp))

            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it.take(80) },
                label = { Text("Display name") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = homeCity,
                onValueChange = { homeCity = it.take(80) },
                label = { Text("Home city") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            Box {
                OutlinedButton(
                    onClick = { showRegionMenu = true },
                    shape = CircleShape,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Home state / UT", Modifier.weight(1f), color = JaauKyaColors.Muted)
                    Text(selectedRegion?.name ?: "Select", color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
                    Icon(Icons.Rounded.ArrowDropDown, null, tint = JaauKyaColors.Charcoal)
                }
                DropdownMenu(
                    expanded = showRegionMenu,
                    onDismissRequest = { showRegionMenu = false },
                    modifier = Modifier.heightIn(max = 320.dp),
                ) {
                    regions.forEach { reg ->
                        DropdownMenuItem(
                            text = { Text("${reg.name} (${reg.type.uppercase()})") },
                            onClick = {
                                homeRegionCode = reg.code
                                showRegionMenu = false
                            },
                        )
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Text("Preferred language", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                supportedLanguages.forEach { (code, label) ->
                    DarkFilterPill(label, language == code, { language = code })
                }
            }
            Spacer(Modifier.height(14.dp))
            CoralPillButton(
                text = "Save profile",
                leadingIcon = Icons.Rounded.Check,
                onClick = {
                    onSaveProfile(
                        profile.copy(
                            displayName = displayName.trim().ifBlank { "Traveler" },
                            role = role,
                            homeCity = homeCity.trim(),
                            homeRegionCode = homeRegionCode,
                            preferredLanguage = language,
                            onboardingCompleted = true,
                            updatedAt = now(),
                        )
                    )
                },
                modifier = Modifier.fillMaxWidth(),
            )
        }

        // Family & Friends Circle
        Panel(containerColor = JaauKyaColors.PastelCream) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Family & Friends circle", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Text("${circle.size} connected people", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
                CircleIconButton(
                    icon = Icons.Rounded.PersonAdd,
                    contentDescription = "Add circle contact",
                    containerColor = JaauKyaColors.Coral,
                    iconTint = JaauKyaColors.SurfaceWhite,
                    onClick = { showAddContact = true },
                )
            }
            Spacer(Modifier.height(10.dp))
            if (circle.isEmpty()) {
                Text("No contacts yet. Add family members or travel friends.", fontSize = 13.sp, color = JaauKyaColors.Muted)
            } else {
                circle.forEach { contact ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(JaauKyaColors.SurfaceWhite)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(JaauKyaColors.PastelSky),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = contact.displayName.take(1).uppercase(),
                                fontWeight = FontWeight.ExtraBold,
                                color = JaauKyaColors.Charcoal,
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(contact.displayName, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                            Text(
                                listOfNotNull(
                                    contact.relation.replaceFirstChar { it.uppercase() },
                                    contact.role.replaceFirstChar { it.uppercase() },
                                    contact.email,
                                ).joinToString(" · "),
                                fontSize = 11.sp,
                                color = JaauKyaColors.Muted,
                            )
                        }
                        IconButton(onClick = { onRemoveCircleContact(contact.connectionId) }) {
                            Icon(Icons.Rounded.DeleteOutline, "Remove ${contact.displayName}", tint = JaauKyaColors.Muted)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    if (showAddContact) {
        Editor(
            title = "Add to circle",
            onDismiss = { showAddContact = false; contactError = "" },
            confirmLabel = "Add",
            onSave = {
                if (newContactName.isBlank()) {
                    contactError = "Enter a name"
                } else {
                    onAddCircleContact(
                        newContactName.trim(),
                        newContactEmail.trim().takeIf { it.isNotBlank() },
                        newContactRelation,
                        newContactRole,
                    )
                    newContactName = ""
                    newContactEmail = ""
                    contactError = ""
                    showAddContact = false
                }
            },
        ) {
            OutlinedTextField(
                value = newContactName,
                onValueChange = { newContactName = it.take(80); contactError = "" },
                label = { Text("Name") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = newContactEmail,
                onValueChange = { newContactEmail = it.take(120) },
                label = { Text("Email (optional)") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Text("Relation", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                circleRelations.forEach { rel ->
                    DarkFilterPill(
                        label = rel.replaceFirstChar { it.uppercase() },
                        selected = newContactRelation == rel,
                        onClick = {
                            newContactRelation = rel
                            if (rel == "parent" || rel == "guardian") newContactRole = "parent"
                        },
                    )
                }
            }
            Text("Role", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DarkFilterPill("Traveler", newContactRole == "traveler", { newContactRole = "traveler" })
                DarkFilterPill("Parent", newContactRole == "parent", { newContactRole = "parent" })
            }
            if (contactError.isNotBlank()) Text(contactError, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        }
    }
}
