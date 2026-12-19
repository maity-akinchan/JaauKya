package com.jaaukya.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.border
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jaaukya.app.ui.*
import java.math.BigDecimal

@Composable
fun TripForm(t: Trip?, dismiss: () -> Unit, save: (Trip) -> Unit, delete: () -> Unit) {
    var destination by rememberSaveable(t?.id) { mutableStateOf(t?.destination.orEmpty()) }
    var origin by rememberSaveable(t?.id) { mutableStateOf(t?.origin.orEmpty()) }
    var dates by rememberSaveable(t?.id) { mutableStateOf(t?.dates.orEmpty()) }
    var reason by rememberSaveable(t?.id) { mutableStateOf(t?.reason.orEmpty()) }
    var category by rememberSaveable(t?.id) { mutableStateOf(t?.category?.ifBlank { "Winter" } ?: "Winter") }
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

    Editor(title = if (t == null) "New trip" else "Edit trip", onDismiss = dismiss, onSave = {
        attempted = true
        if (destination.isNotBlank() && paise != null) {
            val place = destination.trim()
            save(
                (t ?: Trip()).copy(
                    title = if (t != null && place == t.destination) t.title else place,
                    destination = place,
                    origin = origin.trim(),
                    dates = dates.trim(),
                    reason = reason.trim(),
                    budget = paise,
                    art = cover,
                    category = category,
                )
            )
        }
    }) {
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
            value = dates,
            onValueChange = { dates = it.take(80) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Travel dates") },
            placeholder = { Text("26–28 Dec") },
            shape = RoundedCornerShape(16.dp),
            singleLine = true,
        )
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
        if (t != null) {
            TextButton(onClick = { deleting = true }) {
                Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold)
            }
        }
    }
}
