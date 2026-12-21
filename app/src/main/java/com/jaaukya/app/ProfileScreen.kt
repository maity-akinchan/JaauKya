package com.jaaukya.app

import kotlinx.coroutines.launch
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
import androidx.compose.ui.platform.LocalContext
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
    session: AwsSession,
    statusNotice: String,
    onSaveProfile: (UserProfile) -> Unit,
    onAddCircleContact: (displayName: String, email: String?, phone: String?, relation: String, role: String) -> Unit,
    onUpdateContact: (String, String, Boolean) -> Unit,
    onRemoveCircleContact: (String) -> Unit,
    onOpenAdminPortal: (() -> Unit)? = null,
    onSignOut: () -> Unit,
    onOpenPhotos: () -> Unit,
    modifier: Modifier = Modifier,
    aws: com.jaaukya.app.network.AwsGatewayClient,
    onConnected: () -> Unit,
    onInvite: (() -> Unit)? = null,
    onRedeem: ((String) -> Unit)? = null,
) {
    val context = LocalContext.current
    var editingProfile by rememberSaveable { mutableStateOf(false) }
    var displayName by rememberSaveable(profile.displayName) { mutableStateOf(profile.displayName.ifBlank { "Traveler" }) }
    var homeCity by rememberSaveable(profile.homeCity) { mutableStateOf(profile.homeCity) }
    var role by rememberSaveable(profile.role) { mutableStateOf(profile.role) }
    var homeRegionCode by rememberSaveable(profile.homeRegionCode) { mutableStateOf(profile.homeRegionCode.orEmpty()) }
    var language by rememberSaveable(profile.preferredLanguage) { mutableStateOf(profile.preferredLanguage) }
    var bio by rememberSaveable(profile.userSub, profile.bio) { mutableStateOf(profile.bio) }
    var theme by rememberSaveable(profile.userSub, profile.theme) { mutableStateOf(profile.theme) }
    var showRegionMenu by remember { mutableStateOf(false) }

    val blockScope = rememberCoroutineScope()
    var blockVersion by remember { mutableIntStateOf(0) }
    var blocking by remember { mutableStateOf<String?>(null) }
    var blockError by remember { mutableStateOf(false) }
    blocking?.let { peer ->
        AlertDialog(onDismissRequest = { blocking = null }, title = { Text("Block person?") },
            text = { Text("Removes both Circle entries and stops DMs. Shared groups and trips remain.") },
            confirmButton = { TextButton(onClick = {
                blocking = null
                blockScope.launch {
                    aws.circleActivity("block", mapOf("peer" to peer)).onSuccess {
                        blockError = false
                        blockVersion++
                        onConnected()
                    }.onFailure { blockError = true }
                }
            }) { Text("Block") } },
            dismissButton = { TextButton(onClick = { blocking = null }) { Text("Cancel") } })
    }
    var removing by remember { mutableStateOf<CircleContact?>(null) }
    removing?.let { contact ->
        AlertDialog(onDismissRequest = { removing = null },
            title = { Text("Remove ${contact.displayName}?") },
            text = { Text("This removes both Circle entries. Manage trip and family access separately.") },
            confirmButton = { TextButton(onClick = { removing = null; onRemoveCircleContact(contact.connectionId) }) { Text("Remove") } },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("Cancel") } })
    }
    var inviteCode by rememberSaveable { mutableStateOf("") }
    var showAddContact by rememberSaveable { mutableStateOf(false) }
    var newContactName by rememberSaveable { mutableStateOf("") }
    var newContactEmail by rememberSaveable { mutableStateOf("") }
    var newContactPhone by rememberSaveable { mutableStateOf("") }
    var newContactRelation by rememberSaveable { mutableStateOf("friend") }
    var newContactRole by rememberSaveable { mutableStateOf("traveler") }
    var contactError by rememberSaveable { mutableStateOf("") }

    val pickCircleContact = rememberContactPicker { picked ->
        newContactName = picked.displayName
        newContactPhone = picked.phone.orEmpty()
        contactError = ""
    }

    val selectedRegion = regions.firstOrNull { it.code == homeRegionCode }

    fun persistProfile(
        nextRole: String = role,
        nextLanguage: String = language,
        nextName: String = displayName,
        nextCity: String = homeCity,
        nextRegionCode: String = homeRegionCode,
    ) {
        onSaveProfile(
            profile.copy(
                displayName = nextName.trim().ifBlank { "Traveler" },
                role = nextRole,
                homeCity = nextCity.trim(),
                homeRegionCode = nextRegionCode.ifBlank { null },
                preferredLanguage = nextLanguage,
                bio = if (editingProfile) bio.trim() else profile.bio,
                theme = if (editingProfile) theme else profile.theme,
                onboardingCompleted = true,
                updatedAt = now(),
            )
        )
    }

    Column(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Compact Profile Summary Card
        Panel(containerColor = JaauKyaColors.PastelSky) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primaryContainer),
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
                        text = "${when {
                            session.isAdmin -> "Admin"
                            role == "parent" -> "Guardian"
                            else -> "Traveler"
                        }} · ${homeCity.ifBlank { selectedRegion?.name ?: "India" }}",
                        fontSize = 13.sp,
                        color = JaauKyaColors.Muted,
                    )
                    Text(
                        text = session.email,
                        fontSize = 11.sp,
                        color = JaauKyaColors.Muted,
                    )
                }
                CircleIconButton(
                    icon = Icons.Rounded.Edit,
                    contentDescription = "Edit profile",
                    onClick = { editingProfile = true },
                )
            }
            if (profile.bio.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(profile.bio, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (session.isAdmin && onOpenAdminPortal != null) {
                    CoralPillButton(
                        text = "Admin Portal",
                        leadingIcon = Icons.Rounded.AdminPanelSettings,
                        onClick = onOpenAdminPortal,
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    CoralPillButton(
                        text = "Edit profile",
                        soft = true,
                        onClick = { editingProfile = true },
                        modifier = Modifier.weight(1f),
                    )
                }
                CoralPillButton(text = "Sign out", soft = session.isAdmin, onClick = onSignOut)
            }
        }

        CoralPillButton("My photos", onOpenPhotos, Modifier.fillMaxWidth(), soft = true,
            leadingIcon = Icons.Rounded.PhotoLibrary)

        if (statusNotice.isNotBlank()) {
            StatusPill(
                text = statusNotice,
                backgroundColor = JaauKyaColors.PastelMint,
                contentColor = JaauKyaColors.StatusGreen,
            )
        }

        // Family & Friends Circle — immediately visible above the fold
        Panel(containerColor = JaauKyaColors.PastelCream) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("My Circle", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                    Text("${circle.size} in your circle", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
                if (onInvite == null) CircleIconButton(
                    icon = Icons.Rounded.PersonAdd,
                    contentDescription = "Add circle contact",
                    containerColor = MaterialTheme.colorScheme.primary,
                    iconTint = JaauKyaColors.SurfaceWhite,
                    onClick = { showAddContact = true },
                )
            }
            Spacer(Modifier.height(10.dp))
            PushControl(aws,session.sub)
            if (blockError) Text("Couldn’t block this account.")
            if (profile.mobileVerified) key(blockVersion) { CircleInbox(aws,onConnected) }
            if (onInvite != null && onRedeem != null) {
                CoralPillButton("Share invitation", onInvite, Modifier.fillMaxWidth())
                OutlinedTextField(
                    value = inviteCode, onValueChange = { inviteCode = it },
                    label = { Text("Invite link or code") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                TextButton(onClick = { onRedeem(inviteCode.trim().substringAfter("#invite=").substringBefore("&")); inviteCode = "" }, enabled = inviteCode.isNotBlank()) {
                    Text("Accept invitation")
                }
                Text("One person can accept each invitation within seven days. No trip details are shared.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                Spacer(Modifier.height(10.dp))
            }
            if (circle.isEmpty()) {
                Text("Share an invitation to connect.", fontSize = 13.sp, color = JaauKyaColors.Muted)
            } else {
                Text("Friends see Friends posts. Close friends are preselected for new posts. Share family reviews separately from each trip.", style = MaterialTheme.typography.bodySmall)
                var category by remember { mutableStateOf("All") }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("All","Friends","Close friends","Family").forEach { label ->
                        FilterChip(category == label, { category = label }, label = { Text(label) })
                    }
                }
                val visible = circle.filter { when (category) {
                    "Friends" -> it.relation == "friend"
                    "Close friends" -> it.closeFriend
                    "Family" -> it.relation in listOf("guardian","parent","sibling")
                    else -> true
                } }
                if (visible.isEmpty()) Text("No contacts in this group yet.")
                visible.forEach { contact ->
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
                            var expanded by remember(contact.connectionId) { mutableStateOf(false) }
                            Text(contact.displayName, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                            Text(
                                listOfNotNull(
                                    if (contact.status != "active") "Unlinked" else null,
                                    contact.phone ?: contact.email,
                                ).joinToString(" · "),
                                fontSize = 11.sp,
                                color = JaauKyaColors.Muted,
                            )
                            Box {
                                TextButton(onClick = { expanded = true }) {
                                    Text(if (contact.closeFriend) "★ Close friend ▾" else contact.relation.replaceFirstChar { it.uppercase() } + " ▾")
                                }
                                DropdownMenu(expanded, { expanded = false }) {
                                    if (contact.contactSub != null) DropdownMenuItem(text = { Text("Block person") }, onClick = {
                                        expanded = false
                                        blocking = contact.contactSub
                                    })
                                    (circleRelations + "close friend").forEach { label ->
                                        DropdownMenuItem(text = { Text(label.replaceFirstChar { it.uppercase() }) }, onClick = {
                                            expanded = false
                                            val close = label == "close friend"
                                            onUpdateContact(contact.connectionId, if (close) "friend" else label, close)
                                        })
                                    }
                                }
                            }
                        }
                        if (!contact.phone.isNullOrBlank()) {
                            IconButton(onClick = { AndroidIntegrations.openDialer(context, contact.phone) }) {
                                Icon(Icons.Rounded.Call, "Call ${contact.displayName}", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(19.dp))
                            }
                            IconButton(onClick = { AndroidIntegrations.openSms(context, contact.phone, "Hi from Jaau Kya?!") }) {
                                Icon(Icons.Rounded.Sms, "Message ${contact.displayName}", tint = JaauKyaColors.Charcoal, modifier = Modifier.size(19.dp))
                            }
                        }
                        IconButton(onClick = { removing = contact }) {
                            Icon(Icons.Rounded.DeleteOutline, "Remove ${contact.displayName}", tint = JaauKyaColors.Muted)
                        }
                    }
                }
            }
        }

        // Compact Preferences (Language)
        Panel {
            Text("Preferences", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            if (session.isAdmin) {
                Spacer(Modifier.height(10.dp))
                StatusPill("Admin access active", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
            }
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                supportedLanguages.forEach { (code, label) ->
                    DarkFilterPill(label, language == code, {
                        language = code
                        persistProfile(nextLanguage = code)
                    })
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    if (editingProfile) {
        Editor(
            title = "Edit profile",
            onDismiss = {
                bio = profile.bio
                theme = profile.theme
                displayName = profile.displayName
                homeCity = profile.homeCity
                homeRegionCode = profile.homeRegionCode.orEmpty()
                editingProfile = false
            },
            confirmLabel = "Save",
            onSave = {
                persistProfile()
                editingProfile = false
            },
        ) {
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it.take(80) },
                label = { Text("Display name") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = bio,
                onValueChange = { bio = it.take(160) },
                label = { Text("Travel bio") },
                placeholder = { Text("Weekend hikes and old bookstores") },
                supportingText = { Text("${bio.length}/160") },
                maxLines = 4,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Text("Colour theme", fontWeight = FontWeight.Bold)
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("sunset", "forest", "ocean").forEach { key ->
                    JaauKyaTheme(key) {
                        FilterChip(
                            selected = theme == key,
                            onClick = { theme = key },
                            label = { Text(key.replaceFirstChar { it.uppercase() }) },
                            leadingIcon = {
                                Box(Modifier.size(16.dp).background(MaterialTheme.colorScheme.primary, CircleShape))
                            },
                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MaterialTheme.colorScheme.primaryContainer),
                        )
                    }
                }
            }
            OutlinedTextField(
                value = homeCity,
                onValueChange = { homeCity = it.take(80) },
                label = { Text("Home city") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Box {
                OutlinedButton(
                    onClick = { showRegionMenu = true },
                    shape = CircleShape,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("State / UT", Modifier.weight(1f), color = JaauKyaColors.Muted)
                    Text(selectedRegion?.name ?: "Select", color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
                    Icon(Icons.Rounded.ArrowDropDown, null, tint = JaauKyaColors.Charcoal)
                }
                DropdownMenu(
                    expanded = showRegionMenu,
                    onDismissRequest = { showRegionMenu = false },
                    modifier = Modifier.heightIn(max = 300.dp),
                ) {
                    regions.forEach { reg ->
                        DropdownMenuItem(
                            text = { Text(reg.name) },
                            onClick = {
                                homeRegionCode = reg.code
                                showRegionMenu = false
                            },
                        )
                    }
                }
            }
        }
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
                        newContactPhone.trim().takeIf { it.isNotBlank() },
                        newContactRelation,
                        newContactRole,
                    )
                    newContactName = ""
                    newContactEmail = ""
                    newContactPhone = ""
                    contactError = ""
                    showAddContact = false
                }
            },
        ) {
            CoralPillButton(
                text = "Pick from contacts",
                leadingIcon = Icons.Rounded.Contacts,
                soft = true,
                onClick = pickCircleContact,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = newContactName,
                onValueChange = { newContactName = it.take(80); contactError = "" },
                label = { Text("Name") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = newContactPhone,
                onValueChange = { newContactPhone = it.take(24) },
                label = { Text("Phone (optional)") },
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
            if (contactError.isNotBlank()) Text(contactError, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        }
    }
}
