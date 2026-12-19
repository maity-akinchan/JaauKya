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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.ui.*

@Composable
fun OnboardingScreen(
    initialProfile: UserProfile,
    initialCircle: List<CircleContact>,
    regions: List<IndiaRegion>,
    onCompleteGuest: (UserProfile, List<CircleContact>) -> Unit,
    onOpenSignIn: (UserProfile, List<CircleContact>) -> Unit,
    modifier: Modifier = Modifier,
) {
    var role by rememberSaveable { mutableStateOf(initialProfile.role.ifBlank { "traveler" }) }
    var displayName by rememberSaveable { mutableStateOf(initialProfile.displayName.ifBlank { "Aanya" }) }
    var homeCity by rememberSaveable { mutableStateOf(initialProfile.homeCity.ifBlank { "Delhi" }) }
    var homeRegionCode by rememberSaveable { mutableStateOf(initialProfile.homeRegionCode ?: "IN-DL") }
    var language by rememberSaveable { mutableStateOf(initialProfile.preferredLanguage.ifBlank { "en-IN" }) }
    var circle by remember { mutableStateOf(initialCircle) }

    var contactName by rememberSaveable { mutableStateOf("") }
    var contactRelation by rememberSaveable { mutableStateOf("friend") }
    var showRegionPicker by remember { mutableStateOf(false) }

    val selectedRegion = regions.firstOrNull { it.code == homeRegionCode } ?: regions.firstOrNull()

    fun buildProfile(): UserProfile = initialProfile.copy(
        displayName = displayName.trim().ifBlank { "Traveler" },
        role = role,
        homeCity = homeCity.trim().ifBlank { selectedRegion?.capital ?: "India" },
        homeRegionCode = selectedRegion?.code,
        preferredLanguage = language,
        onboardingCompleted = true,
        updatedAt = now(),
    )

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Hero header matching reference pastel illustration aesthetic
        Panel(containerColor = JaauKyaColors.PastelSky) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Image(
                    painter = painterResource(R.drawable.ic_jaaukya_logo),
                    contentDescription = "Jaau Kya?",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(54.dp)
                        .clip(RoundedCornerShape(16.dp)),
                )
                Column(Modifier.weight(1f)) {
                    StatusPill(
                        text = "Explore all 28 States & 8 UTs",
                        backgroundColor = JaauKyaColors.SurfaceWhite,
                        contentColor = JaauKyaColors.CoralDeep,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = "Welcome to Jaau Kya?",
                        fontSize = 24.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                    )
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(
                text = "Plan group trips, browse regional spots across India, and keep family in the loop with calm, verified updates.",
                fontSize = 13.sp,
                color = JaauKyaColors.Muted,
            )
            if (selectedRegion != null) {
                Spacer(Modifier.height(12.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    RegionVectorArt(
                        region = selectedRegion,
                        modifier = Modifier.size(64.dp),
                        borderWidth = 3.dp,
                    )
                    Column(Modifier.weight(1f)) {
                        Text("Your home base", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
                        Text(selectedRegion.name, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                        Text(selectedRegion.tagline, fontSize = 12.sp, color = JaauKyaColors.Muted, maxLines = 2)
                    }
                }
            }
        }

        // Role selection
        Panel {
            Text("How are you joining?", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text("Both Travelers and Parents can explore regions, rate spots, and join community threads.", fontSize = 12.sp, color = JaauKyaColors.Muted)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RoleCard(
                    title = "Traveler",
                    subtitle = "Plan trips & share spots",
                    icon = Icons.Rounded.Backpack,
                    selected = role == "traveler",
                    onClick = { role = "traveler" },
                    modifier = Modifier.weight(1f),
                )
                RoleCard(
                    title = "Parent",
                    subtitle = "Review plans & join community",
                    icon = Icons.Rounded.Favorite,
                    selected = role == "parent",
                    onClick = { role = "parent" },
                    modifier = Modifier.weight(1f),
                )
            }
        }

        // Profile details
        Panel {
            Text("Your details", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(10.dp))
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
                    onClick = { showRegionPicker = true },
                    shape = CircleShape,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Home state / UT", Modifier.weight(1f), color = JaauKyaColors.Muted)
                    Text(selectedRegion?.name ?: "Select", color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
                    Icon(Icons.Rounded.ArrowDropDown, null, tint = JaauKyaColors.Charcoal)
                }
                DropdownMenu(
                    expanded = showRegionPicker,
                    onDismissRequest = { showRegionPicker = false },
                    modifier = Modifier.heightIn(max = 320.dp),
                ) {
                    regions.forEach { reg ->
                        DropdownMenuItem(
                            text = { Text("${reg.name} (${reg.type.uppercase()})") },
                            onClick = {
                                homeRegionCode = reg.code
                                if (homeCity.isBlank()) homeCity = reg.capital
                                showRegionPicker = false
                            },
                        )
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Text("Preferred language", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                supportedLanguages.forEach { (code, label) ->
                    DarkFilterPill(label, language == code, { language = code })
                }
            }
        }

        // Initial Family & Friends circle
        Panel(containerColor = JaauKyaColors.PastelCream) {
            Text("Family & Friends circle", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text("Add people you travel with or update along the way.", fontSize = 12.sp, color = JaauKyaColors.Muted)
            Spacer(Modifier.height(10.dp))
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
                        Text("${contact.relation.replaceFirstChar { it.uppercase() }} · ${contact.role.replaceFirstChar { it.uppercase() }}", fontSize = 11.sp, color = JaauKyaColors.Muted)
                    }
                    IconButton(onClick = { circle = circle.filterNot { it.connectionId == contact.connectionId } }) {
                        Icon(Icons.Rounded.Close, "Remove ${contact.displayName}", tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = contactName,
                    onValueChange = { contactName = it.take(60) },
                    label = { Text("Add friend or parent") },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1f),
                )
                CircleIconButton(
                    icon = Icons.Rounded.Add,
                    contentDescription = "Add to circle",
                    containerColor = JaauKyaColors.Coral,
                    iconTint = JaauKyaColors.SurfaceWhite,
                    onClick = {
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
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                circleRelations.forEach { rel ->
                    DarkFilterPill(
                        label = rel.replaceFirstChar { it.uppercase() },
                        selected = contactRelation == rel,
                        onClick = { contactRelation = rel },
                    )
                }
            }
        }

        // Actions
        CoralPillButton(
            text = "Continue as guest",
            leadingIcon = Icons.Rounded.Explore,
            onClick = { onCompleteGuest(buildProfile(), circle) },
            modifier = Modifier.fillMaxWidth(),
        )
        CoralPillButton(
            text = "Sign in or create account",
            soft = true,
            leadingIcon = Icons.Rounded.Person,
            onClick = { onOpenSignIn(buildProfile(), circle) },
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(10.dp))
    }
}

@Composable
private fun RoleCard(
    title: String,
    subtitle: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(20.dp),
        color = if (selected) JaauKyaColors.Charcoal else JaauKyaColors.SearchFill,
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                icon,
                contentDescription = null,
                tint = if (selected) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
                modifier = Modifier.size(22.dp),
            )
            Text(
                text = title,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 15.sp,
                color = if (selected) JaauKyaColors.SurfaceWhite else JaauKyaColors.Charcoal,
            )
            Text(
                text = subtitle,
                fontSize = 11.sp,
                color = if (selected) JaauKyaColors.SurfaceWhite.copy(alpha = 0.8f) else JaauKyaColors.Muted,
            )
        }
    }
}
