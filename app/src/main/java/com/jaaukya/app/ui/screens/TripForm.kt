package com.jaaukya.app.ui.screens

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.math.BigDecimal

@Composable
fun TripForm(
    t: Trip?,
    dismiss: () -> Unit,
    save: (Trip) -> Unit,
    delete: () -> Unit,
    firstName: String = "Friend",
    circle: List<CircleContact> = emptyList(),
    aws: AwsGatewayClient? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val isNew = t == null
    var step by rememberSaveable(t?.id) { mutableIntStateOf(0) }
    var destination by rememberSaveable(t?.id) { mutableStateOf(t?.destination.orEmpty()) }
    var origin by rememberSaveable(t?.id) { mutableStateOf(t?.origin.orEmpty()) }
    var destLat by rememberSaveable(t?.id) { mutableStateOf(t?.destinationCoords?.lat) }
    var destLng by rememberSaveable(t?.id) { mutableStateOf(t?.destinationCoords?.lng) }
    var startDate by rememberSaveable(t?.id) { mutableStateOf(t?.startDate) }
    var endDate by rememberSaveable(t?.id) { mutableStateOf(t?.endDate) }
    var reason by rememberSaveable(t?.id) { mutableStateOf(t?.reason.orEmpty()) }
    var category by rememberSaveable(t?.id) { mutableStateOf(t?.category?.ifBlank { "Winter" } ?: "Winter") }
    var budget by rememberSaveable(t?.id) {
        mutableStateOf(
            t?.budget?.takeIf { it > 0 }?.let { BigDecimal.valueOf(it, 2).stripTrailingZeros().toPlainString() }.orEmpty()
        )
    }
    var cover by rememberSaveable(t?.id) { mutableIntStateOf(t?.art ?: 0) }
    var selectedFriends by remember { mutableStateOf<Set<String>>(emptySet()) }
    var placeQuery by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var placeResults by remember { mutableStateOf<List<LocationSearchPlace>>(emptyList()) }
    var attempted by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    var createdTrip by remember { mutableStateOf<Trip?>(null) }

    val friends = remember(circle) {
        circle.filter { it.status == "active" && !it.contactSub.isNullOrBlank() && it.role == "traveler" && it.relation == "friend" }
    }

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
            text = { Text("Its plans and drafts will be removed.") },
            confirmButton = {
                TextButton(onClick = delete) { Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { deleting = false }) { Text("Keep trip", color = JaauKyaColors.Muted) } },
        )
        return
    }

    fun buildTrip(): Trip {
        val place = destination.trim()
        val coords = if (destLat != null && destLng != null) GeoCoords(destLat!!, destLng!!) else null
        val base = (t ?: Trip(tasks = listOf(
            Task("Where will we stay and what are the check-in rules?", "Stay"),
            Task("How will we get home and when do we leave?", "Return"),
            Task("Which costs still need a quote?", "Budget"),
            Task("When will we check in with family?", "Personal"),
        ))).copy(
            title = if (t != null && place == t.destination) t.title else place,
            destination = place,
            origin = origin.trim(),
            originCoords = t?.takeIf { it.origin == origin.trim() }?.originCoords,
            reason = reason.trim(),
            budget = paise ?: 0L,
            art = cover,
            category = category,
            destinationCoords = coords,
        )
        val a = isoToDate(startDate)
        val b = isoToDate(endDate)
        val dated = if (a != null && b != null) base.withDates(a, b) else base
        return if (isNew && selectedFriends.isNotEmpty()) {
            val additions = friends.filter { it.contactSub in selectedFriends }
                .map { Member(name = it.displayName, going = true, consent = false, userSub = it.contactSub) }
            dated.copy(members = dated.members + additions)
        } else dated
    }

    val stepTitles = listOf(
        "Hey $firstName, let's plan your next trip.",
        "When are you heading out?",
        "Pin a place on your trip map",
        "Who's joining you?",
        "Keep someone who cares in the loop",
    )
    val stepSubtitles = listOf(
        "Ready for another adventure? Choose where you want to go.",
        "Pick your dates and keep spending comfortable.",
        "Search a destination or stay so everyone can see distances & check-ins.",
        "Add friends from your circle — or invite them later anytime.",
        "Share your plan with a guardian or dear one who won't be coming, for calm updates and peace of mind.",
    )

    Editor(
        title = if (!isNew) "Edit trip" else if (step == 4) "All set!" else "Step ${step + 1} of 5",
        onDismiss = dismiss,
        confirmLabel = when {
            !isNew -> "Save"
            step == 4 -> "Open trip"
            step == 3 -> "Create trip"
            else -> "Next"
        },
        onSave = {
            if (!isNew) {
                attempted = true
                if (destination.isNotBlank() && paise != null) save(buildTrip())
                return@Editor
            }
            when (step) {
                0 -> {
                    attempted = true
                    if (destination.isNotBlank()) step = 1
                }
                1 -> {
                    attempted = true
                    if (paise != null) step = 2
                }
                2 -> step = 3
                3 -> {
                    val built = buildTrip()
                    createdTrip = built
                    step = 4
                }
                4 -> save(createdTrip ?: buildTrip())
            }
        },
    ) {
        if (isNew) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(5) { idx ->
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(4.dp)
                            .clip(CircleShape)
                            .background(if (idx <= step) JaauKyaColors.Coral else JaauKyaColors.Divider),
                    )
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(stepTitles[step], fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text(stepSubtitles[step], fontSize = 12.sp, color = JaauKyaColors.Muted)
            Spacer(Modifier.height(6.dp))
        }

        when {
            !isNew || step == 0 -> {
                OutlinedTextField(
                    value = destination,
                    onValueChange = { destination = it.take(80); destLat = null; destLng = null },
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
                Text("Category", style = MaterialTheme.typography.labelLarge, color = JaauKyaColors.Charcoal)
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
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
                                .border(if (cover == index) 3.dp else 0.dp, if (cover == index) JaauKyaColors.Coral else Color.Transparent, shape)
                                .selectable(selected = cover == index, role = Role.RadioButton, onClick = { cover = index }),
                        )
                    }
                }
            }
        }

        if (!isNew || step == 1) {
            DateRangeField(startDate, endDate) { a, b -> startDate = a.toString(); endDate = b.toString() }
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
        }

        if (isNew && step == 2) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = placeQuery.ifBlank { destination },
                    onValueChange = { placeQuery = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Search place…") },
                    singleLine = true,
                    shape = CircleShape,
                )
                if (aws != null) {
                    CoralPillButton(
                        text = if (searching) "…" else "Search",
                        onClick = {
                            val q = placeQuery.ifBlank { destination }.trim()
                            if (q.length < 2 || searching) return@CoralPillButton
                            searching = true
                            scope.launch {
                                aws.searchLocationPlaces(q).onSuccess { placeResults = it }
                                searching = false
                            }
                        },
                    )
                }
            }
            if (destLat != null && destLng != null) {
                StatusPill("Pinned on trip map", JaauKyaColors.PastelMint, JaauKyaColors.StatusGreen)
            }
            placeResults.forEach { place ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = JaauKyaColors.Canvas,
                    modifier = Modifier.fillMaxWidth().clickable {
                        destination = place.name.take(80)
                        destLat = place.latitude
                        destLng = place.longitude
                    },
                ) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.LocationOn, null, tint = JaauKyaColors.Coral, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text(place.name, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text(place.address.ifBlank { place.city }, fontSize = 11.sp, color = JaauKyaColors.Muted)
                        }
                    }
                }
            }
        }

        if (isNew && step == 3) {
            if (friends.isEmpty()) {
                Text("Add friends in Profile → Circle anytime to invite them later.", fontSize = 13.sp, color = JaauKyaColors.Muted)
            } else {
                friends.forEach { f ->
                    val sub = f.contactSub!!
                    val checked = sub in selectedFriends
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (checked) JaauKyaColors.PastelCream else JaauKyaColors.Canvas,
                        modifier = Modifier.fillMaxWidth().clickable {
                            selectedFriends = if (checked) selectedFriends - sub else selectedFriends + sub
                        },
                    ) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = checked, onCheckedChange = {
                                selectedFriends = if (checked) selectedFriends - sub else selectedFriends + sub
                            })
                            Text(f.displayName, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                }
            }
        }

        if (isNew && step == 4) {
            val summary = createdTrip ?: buildTrip()
            val msg = "Hey! I'm planning a trip to ${summary.destination}${if (summary.dates.isNotBlank()) " (${summary.dates})" else ""} on Jaau Kya?. I wanted to keep you in the loop so you always know our plan, stays, and check-ins. 💛"
            Panel(containerColor = JaauKyaColors.PastelSky, cornerRadius = 20.dp, padding = 16.dp) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    Box(
                        modifier = Modifier.size(56.dp).clip(CircleShape).background(JaauKyaColors.SurfaceWhite),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Rounded.Favorite, null, tint = JaauKyaColors.Coral, modifier = Modifier.size(28.dp))
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(msg, fontSize = 13.sp, color = JaauKyaColors.Charcoal, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(12.dp))
                    CoralPillButton(
                        text = "Share with a dear one",
                        leadingIcon = Icons.Rounded.Share,
                        onClick = { AndroidIntegrations.shareSpotOrTrip(context, msg, chooserTitle = "Share with a dear one") },
                    )
                }
            }
        }

        if (isNew && step in 1..3) {
            TextButton(onClick = { step -= 1 }) { Text("← Back", color = JaauKyaColors.Muted) }
        }
        if (t != null) {
            TextButton(onClick = { deleting = true }) {
                Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold)
            }
        }
    }
}
