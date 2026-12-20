package com.jaaukya.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jaaukya.app.network.TripChatMember
import com.jaaukya.app.ui.*
import java.math.BigDecimal

@Composable
fun TripForm(
    t: Trip?,
    dismiss: () -> Unit,
    save: (Trip) -> Unit,
    delete: () -> Unit,
    userName: String = "",
    homeCity: String = "",
    companions: List<TripChatMember> = emptyList(),
    regions: List<IndiaRegion> = emptyList(),
    creating: Boolean = false,
    creationError: String = "",
    create: ((Trip, List<TripChatMember>) -> Unit)? = null,
) {
    var step by rememberSaveable(t?.id) { mutableIntStateOf(0) }
    var selectedCompanionIds by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    val creatingNew = t == null
    val firstName = userName.trim().substringBefore(' ').ifBlank { "traveller" }
    val steps = listOf("Where", "When", "Details", "Together")

    var regionCode by rememberSaveable(t?.id) { mutableStateOf(t?.regionCode.orEmpty()) }
    var regionExpanded by remember { mutableStateOf(false) }
    var destination by rememberSaveable(t?.id) { mutableStateOf(t?.destination.orEmpty()) }
    var title by rememberSaveable(t?.id) { mutableStateOf(t?.title.orEmpty()) }
    var origin by rememberSaveable(t?.id) { mutableStateOf(t?.origin ?: homeCity) }
    var dates by rememberSaveable(t?.id) { mutableStateOf(t?.dates.orEmpty()) }
    var reason by rememberSaveable(t?.id) { mutableStateOf(t?.reason.orEmpty()) }
    var category by rememberSaveable(t?.id) { mutableStateOf(t?.category?.ifBlank { "Nature" } ?: "Nature") }
    var budget by rememberSaveable(t?.id) {
        mutableStateOf(
            t?.budget?.takeIf { it > 0 }?.let { BigDecimal.valueOf(it, 2).stripTrailingZeros().toPlainString() }.orEmpty()
        )
    }
    var cover by rememberSaveable(t?.id) { mutableIntStateOf(t?.art ?: 0) }
    var attempted by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val paise = budget.trim().let { value ->
        when {
            value.isEmpty() -> 0L
            !value.matches(Regex("[0-9]{1,8}(\\.[0-9]{1,2})?")) -> null
            else -> runCatching { BigDecimal(value).movePointRight(2).longValueExact() }.getOrNull()
        }
    }

    if (deleting) {
        AlertDialog(
            onDismissRequest = { deleting = false },
            containerColor = JaauKyaColors.SurfaceWhite,
            shape = RoundedCornerShape(28.dp),
            title = { Text("Delete this trip?", fontWeight = FontWeight.Bold) },
            text = { Text("Its plans and family drafts will be removed from this device.") },
            confirmButton = {
                TextButton(onClick = delete) { Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { deleting = false }) { Text("Keep trip", color = JaauKyaColors.Muted) } },
        )
        return
    }

    Editor(
        title = if (creatingNew) "Plan a trip" else "Edit trip",
        onDismiss = { if (!creating) dismiss() },
        confirmLabel = when {
            creating -> "Creating…"
            !creatingNew -> "Save"
            step < steps.lastIndex -> "Continue"
            else -> "Create trip"
        },
        onSave = {
            if (!creating) {
                attempted = true
                val ready = when {
                    !creatingNew -> destination.isNotBlank() && paise != null
                    step == 0 -> destination.isNotBlank()
                    step == 2 -> paise != null
                    else -> true
                }
                if (ready && creatingNew && step < steps.lastIndex) {
                    step++
                    attempted = false
                } else if (ready && destination.isNotBlank() && paise != null) {
                    val place = destination.trim()
                    val candidate = (t ?: Trip()).copy(
                        title = title.trim().ifBlank { place },
                        destination = place,
                        origin = origin.trim(),
                        dates = dates.trim().ifBlank { if (creatingNew) "Flexible dates" else "" },
                        reason = reason.trim(),
                        budget = paise,
                        art = cover,
                        category = category,
                        regionCode = regionCode.takeIf { it.isNotBlank() },
                    )
                    if (creatingNew && create != null) {
                        create(candidate, companions.filter { it.userSub in selectedCompanionIds })
                    } else save(candidate)
                }
            }
        },
    ) {
        if (creatingNew) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                steps.forEachIndexed { index, label ->
                    Text(
                        label, modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp))
                            .border(1.dp, if (step == index) JaauKyaColors.Coral else JaauKyaColors.Canvas, RoundedCornerShape(12.dp))
                            .clickable(enabled = !creating && index < step) { step = index; attempted = false }
                            .padding(horizontal = 5.dp, vertical = 8.dp),
                        color = if (step == index) JaauKyaColors.Coral else JaauKyaColors.Muted,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (step == index) FontWeight.Bold else FontWeight.Normal,
                    )
                }
            }
            Text(
                when (step) {
                    0 -> "Hey $firstName, let’s plan your next trip."
                    1 -> "When do we leave?"
                    2 -> "Make the trip yours."
                    else -> "Who’s coming along?"
                },
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.ExtraBold,
                color = JaauKyaColors.Charcoal,
            )
            Text(
                when (step) {
                    0 -> "Let’s plan where you want to go."
                    1 -> "Pick your dates, or leave them flexible."
                    2 -> "Set a budget and add a little inspiration."
                    else -> "Select friends from your circle, or travel on your own. Selected people will receive access to your trip."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = JaauKyaColors.Muted,
            )
        }
        if (!creatingNew || step == 0) {
            OutlinedTextField(
                value = destination,
                onValueChange = { destination = it.take(80) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Destination") },
                shape = RoundedCornerShape(16.dp),
                singleLine = true,
                isError = attempted && destination.isBlank(),
                supportingText = if (attempted && destination.isBlank()) ({ Text("Enter a destination") }) else null,
            )
            OutlinedTextField(
                value = origin,
                onValueChange = { origin = it.take(80) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Leaving from") },
                shape = RoundedCornerShape(16.dp),
                singleLine = true,
            )
            OutlinedTextField(
                value = title,
                onValueChange = { title = it.take(80) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Trip name (optional)") },
                shape = RoundedCornerShape(16.dp),
                singleLine = true,
            )
            if (regions.isNotEmpty()) {
                Box(Modifier.fillMaxWidth()) {
                    OutlinedButton(onClick = { regionExpanded = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(regions.firstOrNull { it.code == regionCode }?.name ?: "Choose state or union territory (optional)")
                    }
                    DropdownMenu(expanded = regionExpanded, onDismissRequest = { regionExpanded = false }) {
                        DropdownMenuItem(text = { Text("Not decided") }, onClick = { regionCode = ""; regionExpanded = false })
                        regions.forEach { region ->
                            DropdownMenuItem(text = { Text(region.name) }, onClick = { regionCode = region.code; regionExpanded = false })
                        }
                    }
                }
            }
        }
        if (!creatingNew || step == 1) {
            OutlinedTextField(
                value = dates,
                onValueChange = { dates = it.take(80) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Travel dates") },
                placeholder = { Text("26–28 Dec") },
                shape = RoundedCornerShape(16.dp),
                singleLine = true,
            )
        }
        if (!creatingNew || step == 2) {
            OutlinedTextField(
                value = budget,
                onValueChange = { budget = it.take(11) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Budget per person (₹)") },
                shape = RoundedCornerShape(16.dp),
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                isError = attempted && paise == null,
                supportingText = if (attempted && paise == null) ({ Text("Enter a valid rupee amount") }) else null,
            )
            OutlinedTextField(
                value = reason,
                onValueChange = { reason = it.take(240) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Why this trip?") },
                shape = RoundedCornerShape(16.dp),
                minLines = 2,
                maxLines = 4,
            )
            Text("Category", style = MaterialTheme.typography.labelLarge, color = JaauKyaColors.Charcoal)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                tripCategories.drop(1).forEach { cat ->
                    DarkFilterPill(cat, category == cat, { category = cat })
                }
            }
            Text("Cover", style = MaterialTheme.typography.labelLarge, color = JaauKyaColors.Charcoal)
            Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("Snowy mountains", "Tropical beach", "Pink palace", "Hill railway").forEachIndexed { index, label ->
                    val shape = RoundedCornerShape(14.dp)
                    Image(
                        painter = painterResource(art(index)),
                        contentDescription = label,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 52.dp)
                            .aspectRatio(1f)
                            .clip(shape)
                            .border(
                                width = if (cover == index) 3.dp else 0.dp,
                                color = if (cover == index) JaauKyaColors.Coral else Color.Transparent,
                                shape = shape,
                            )
                            .selectable(selected = cover == index, role = Role.RadioButton, onClick = { cover = index }),
                    )
                }
            }
        }
        if (creatingNew && step == 3) {
            if (companions.isEmpty()) {
                Text("No connected friends yet. You can create your trip and invite friends from your circle later.", color = JaauKyaColors.Muted)
            } else {
                companions.forEach { friend ->
                    val selected = friend.userSub in selectedCompanionIds
                    Row(
                        modifier = Modifier.fillMaxWidth().toggleable(
                            value = selected, enabled = !creating, role = Role.Checkbox,
                            onValueChange = { checked ->
                                selectedCompanionIds = ArrayList(if (checked) selectedCompanionIds + friend.userSub else selectedCompanionIds.filterNot { it == friend.userSub })
                            },
                        ).padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(checked = selected, onCheckedChange = null, enabled = !creating)
                        Spacer(Modifier.width(10.dp))
                        Text(friend.name, color = JaauKyaColors.Charcoal)
                    }
                }
            }
            Text("Your trip is private until you invite someone. You can share a separate, limited plan with a dear one after setup.", style = MaterialTheme.typography.bodySmall, color = JaauKyaColors.Muted)
        }
        if (creatingNew && creationError.isNotBlank()) {
            Text(creationError, color = JaauKyaColors.StatusRed, style = MaterialTheme.typography.bodySmall)
        }
        if (creatingNew && step > 0 && !creating) {
            TextButton(onClick = { step--; attempted = false }) { Text("Back", color = JaauKyaColors.Charcoal) }
        }
        if (t != null) {
            TextButton(onClick = { deleting = true }) {
                Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold)
            }
        }
    }
}
