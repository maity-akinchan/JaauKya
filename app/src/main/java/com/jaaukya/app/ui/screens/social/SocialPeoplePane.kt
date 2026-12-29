package com.jaaukya.app.ui.screens.social

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Share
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
import kotlinx.coroutines.launch

@Composable
internal fun ColumnScope.SocialPeoplePane(
    aws: AwsGatewayClient,
    circle: List<CircleContact>,
    onConnected: () -> Unit,
    onInvite: (() -> Unit)?,
    onRedeem: ((String) -> Unit)?,
    onUpdateContact: ((String, String, Boolean) -> Unit)?,
    onRemoveCircleContact: ((String) -> Unit)?,
    onError: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var peopleCategory by rememberSaveable { mutableStateOf("All") }
    var inviteCode by rememberSaveable { mutableStateOf("") }
    var blockVersion by remember { mutableIntStateOf(0) }
    var blockingPeer by remember { mutableStateOf<String?>(null) }
    var removingContact by remember { mutableStateOf<CircleContact?>(null) }

    blockingPeer?.let { peer ->
        AlertDialog(
            onDismissRequest = { blockingPeer = null },
            title = { Text("Block person?") },
            text = { Text("Removes both Circle entries and stops DMs. Shared groups and trips remain.") },
            confirmButton = {
                TextButton(onClick = {
                    blockingPeer = null
                    scope.launch {
                        aws.circleActivity("block", mapOf("peer" to peer)).onSuccess {
                            blockVersion++
                            onConnected()
                        }.onFailure { onError("Couldn’t block this account.") }
                    }
                }) { Text("Block", color = JaauKyaColors.StatusRed) }
            },
            dismissButton = { TextButton(onClick = { blockingPeer = null }) { Text("Cancel") } },
        )
    }

    removingContact?.let { contact ->
        AlertDialog(
            onDismissRequest = { removingContact = null },
            title = { Text("Remove ${contact.displayName}?") },
            text = { Text("This removes both Circle entries. Trip access is managed separately.") },
            confirmButton = {
                TextButton(onClick = {
                    removingContact = null
                    onRemoveCircleContact?.invoke(contact.connectionId)
                }) { Text("Remove", color = JaauKyaColors.StatusRed) }
            },
            dismissButton = { TextButton(onClick = { removingContact = null }) { Text("Cancel") } },
        )
    }

    Column(
        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
            key(blockVersion) { CircleInbox(aws, onConnected) }
        }
        if (onInvite != null && onRedeem != null) {
            Panel(containerColor = JaauKyaColors.PastelCream) {
                Text("Invite friends & family", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                Spacer(Modifier.height(8.dp))
                CoralPillButton("Share invitation link", onInvite, Modifier.fillMaxWidth(), leadingIcon = Icons.Rounded.Share)
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = inviteCode,
                        onValueChange = { inviteCode = it },
                        placeholder = { Text("Paste invite link or code") },
                        singleLine = true,
                        shape = CircleShape,
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = {
                            onRedeem(inviteCode.trim().substringAfter("#invite=").substringBefore("&"))
                            inviteCode = ""
                        },
                        enabled = inviteCode.isNotBlank(),
                        shape = CircleShape,
                    ) { Text("Join") }
                }
            }
        }
        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
            Text("Your Circle", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(6.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("All", "Friends", "Close friends", "Family").forEach { label ->
                    FilterChip(peopleCategory == label, { peopleCategory = label }, label = { Text(label) })
                }
            }
            Spacer(Modifier.height(6.dp))
            val visibleCircle = circle.filter {
                when (peopleCategory) {
                    "Friends" -> it.relation == "friend"
                    "Close friends" -> it.closeFriend
                    "Family" -> it.relation in listOf("guardian", "parent", "sibling")
                    else -> true
                }
            }
            if (visibleCircle.isEmpty()) {
                Text("No connections in this group yet.", fontSize = 13.sp, color = JaauKyaColors.Muted, modifier = Modifier.padding(vertical = 8.dp))
            }
            visibleCircle.forEach { contact ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(JaauKyaColors.Canvas)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ChatDpAvatar(
                        label = contact.displayName,
                        seed = contact.contactSub ?: contact.connectionId,
                        kind = "direct",
                        avatarUrl = contact.avatarUrl,
                        size = 38.dp,
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        var relMenu by remember(contact.connectionId) { mutableStateOf(false) }
                        Text(contact.displayName, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                        Box {
                            Text(
                                if (contact.closeFriend) "★ Close friend ▾" else "${contact.relation.replaceFirstChar { it.uppercase() }} ▾",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = JaauKyaColors.Coral,
                                modifier = Modifier.clickable { relMenu = true }.padding(vertical = 2.dp),
                            )
                            DropdownMenu(relMenu, { relMenu = false }) {
                                if (contact.contactSub != null) {
                                    DropdownMenuItem(
                                        text = { Text("Block person") },
                                        onClick = {
                                            relMenu = false
                                            blockingPeer = contact.contactSub
                                        },
                                    )
                                }
                                (circleRelations + "close friend").forEach { label ->
                                    DropdownMenuItem(
                                        text = { Text(label.replaceFirstChar { it.uppercase() }) },
                                        onClick = {
                                            relMenu = false
                                            val close = label == "close friend"
                                            onUpdateContact?.invoke(contact.connectionId, if (close) "friend" else label, close)
                                        },
                                    )
                                }
                            }
                        }
                    }
                    if (!contact.phone.isNullOrBlank()) {
                        IconButton(onClick = { AndroidIntegrations.openDialer(context, contact.phone) }) {
                            Icon(Icons.Rounded.Call, "Call", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                        }
                    }
                    IconButton(onClick = { removingContact = contact }) {
                        Icon(Icons.Rounded.DeleteOutline, "Remove", tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}
