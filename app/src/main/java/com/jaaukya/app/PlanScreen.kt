package com.jaaukya.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch
import java.math.BigDecimal

@Composable
fun PlanScreen(t: Trip, update: (Trip) -> Unit, aws: AwsGatewayClient? = null) {
    val scope = rememberCoroutineScope()
    val plan = t.plan
    var edit by rememberSaveable(t.id, t.selected) { mutableStateOf("") }
    var index by rememberSaveable(t.id, t.selected) { mutableIntStateOf(0) }
    var showSplitInline by rememberSaveable(t.id, t.selected) { mutableStateOf(false) }
    var compareIndex by rememberSaveable(t.id, t.selected) { mutableIntStateOf(-1) }
    var enriching by remember(t.id, t.selected) { mutableStateOf(false) }
    var enrichResult by remember(t.id, t.selected) { mutableStateOf<EnrichPlaceResponse?>(null) }
    var enrichNotice by remember(t.id, t.selected) { mutableStateOf("") }
    val close = { edit = "" }
    val save: (Plan) -> Unit = { update(t.withPlan(it)); close() }

    // Option switcher pills (Dark Charcoal active pill matching reference mockup)
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier
                .weight(1f)
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            t.options.forEachIndexed { i, p ->
                DarkFilterPill(
                    label = p.name,
                    selected = t.selected == i,
                    onClick = {
                        if (i == t.selected) {
                            compareIndex = -1
                            edit = "plan"
                        } else {
                            compareIndex = if (compareIndex == i) -1 else i
                        }
                    },
                )
            }
        }
        CircleIconButton(
            icon = Icons.Rounded.Add,
            contentDescription = "Add plan option",
            onClick = { edit = "copy" },
            containerColor = JaauKyaColors.CoralSoft,
            iconTint = JaauKyaColors.Charcoal,
        )
    }

    // Inline Option Comparison Card (replaces AlertDialog)
    if (compareIndex in t.options.indices && compareIndex != t.selected) {
        val alt = t.choose(compareIndex)
        val diff = alt.diff(t)
        Panel(containerColor = JaauKyaColors.SurfaceWhite) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("What changes?", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Coral)
                    Text("${plan.name} → ${alt.plan.name}", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = JaauKyaColors.Charcoal)
                }
                IconButton(onClick = { compareIndex = -1 }, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Rounded.Close, contentDescription = "Close comparison", tint = JaauKyaColors.Muted)
                }
            }
            Spacer(Modifier.height(6.dp))
            StatusPill(
                text = "${t.cost.perHead()} → ${alt.cost.perHead()} each",
                backgroundColor = JaauKyaColors.PastelSky,
                contentColor = JaauKyaColors.Charcoal,
            )
            if (alt.cost.missing.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                Text(
                    "Pending quotes · ${alt.cost.missing.joinToString()}",
                    fontSize = 12.sp,
                    color = JaauKyaColors.StatusAmber,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            if (diff.again.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(JaauKyaColors.PastelCream)
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("Check again", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.StatusAmber, fontSize = 13.sp)
                    diff.again.forEach { Text("↻  $it", fontSize = 13.sp, color = JaauKyaColors.Charcoal) }
                }
            }
            if (diff.still.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(JaauKyaColors.PastelMint)
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text("Still applies", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.StatusGreen, fontSize = 13.sp)
                    diff.still.forEach { Text("✓  $it", fontSize = 13.sp, color = JaauKyaColors.Charcoal) }
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CoralPillButton(
                    text = "Use ${alt.plan.name}",
                    onClick = { update(alt); compareIndex = -1 },
                    modifier = Modifier.weight(1f),
                )
                CoralPillButton(
                    text = "Keep current",
                    soft = true,
                    onClick = { compareIndex = -1 },
                )
            }
        }
    }

    // Active Option Summary Card
    Panel(containerColor = JaauKyaColors.PastelSky, onClick = { edit = "plan" }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = plan.name,
                modifier = Modifier.weight(1f),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 20.sp,
                color = JaauKyaColors.Charcoal,
            )
            StatusPill(
                text = "Edit",
                backgroundColor = JaauKyaColors.SurfaceWhite,
                contentColor = JaauKyaColors.Charcoal,
                icon = Icons.Rounded.Edit,
            )
        }
        Spacer(Modifier.height(10.dp))
        PlanLine(
            icon = Icons.Rounded.Hotel,
            title = plan.stay.ifBlank { "Add a stay" },
            subtitle = buildString {
                append("${plan.rooms} ${if (plan.rooms == 1) "room" else "rooms"} · ${plan.nights} ${if (plan.nights == 1) "night" else "nights"}")
                if (plan.backupStay.isNotBlank()) append("\nPlan B stay · ${plan.backupStay}")
            },
        )
        PlanLine(
            icon = Icons.Rounded.Landscape,
            title = plan.outing.ifBlank { "Add an outing" },
            subtitle = plan.backup.takeIf { it.isNotBlank() }?.let { "Plan B · $it" },
        )
        PlanLine(
            icon = Icons.Rounded.DirectionsBus,
            title = plan.bus.ifBlank { "Add return travel" },
            subtitle = listOfNotNull(
                plan.departure.takeIf { it.isNotBlank() }?.let { "Leaves at $it" },
                plan.backupRoute.takeIf { it.isNotBlank() }?.let { "Backup route · $it" },
            ).joinToString(" · ").takeIf { it.isNotBlank() },
        )
        if (aws != null && plan.stay.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CoralPillButton(
                    text = if (enriching) "Checking reviews…" else "Fetch public reviews",
                    leadingIcon = Icons.Rounded.TravelExplore,
                    soft = true,
                    onClick = {
                        if (enriching) return@CoralPillButton
                        enriching = true
                        enrichNotice = ""
                        scope.launch {
                            aws.enrichPlace(plan.stay, t.destination, t.regionCode, "stay")
                                .onSuccess { res ->
                                    enrichResult = res
                                    enrichNotice = res.notice.orEmpty()
                                }
                                .onFailure { err ->
                                    enrichNotice = err.message ?: "Unable to fetch public reviews right now."
                                }
                            enriching = false
                        }
                    },
                )
            }
        }
        enrichResult?.let { res ->
            Spacer(Modifier.height(8.dp))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(JaauKyaColors.SurfaceWhite)
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text("Public review notes · ${res.name}", fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
                if (res.summary.isNotBlank()) {
                    Text(res.summary, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                }
                res.reviewLinks.take(2).forEach { link ->
                    Text("• ${link.title}", fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 1)
                }
            }
        }
        if (enrichNotice.isNotBlank()) {
            Spacer(Modifier.height(4.dp))
            Text(enrichNotice, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
        }
        if ((plan.shortBy ?: 0) > 0) {
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(JaauKyaColors.PastelCream)
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Rounded.Schedule, null, tint = JaauKyaColors.StatusAmber, modifier = Modifier.size(18.dp))
                Text(
                    text = "Short by ${plan.shortBy} min · Finish by ${plan.latestEnd}",
                    color = JaauKyaColors.StatusAmber,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                )
            }
        }
    }

    // Itinerary
    PlanHeader("Itinerary", "Add stop") { index = -1; edit = "stop" }
    if (plan.itinerary.isEmpty()) {
        Panel(onClick = { index = -1; edit = "stop" }) {
            Text("＋  Add your first stop", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold)
        }
    }
    plan.itinerary.withIndex().groupBy { it.value.day }.toSortedMap().forEach { (day, stops) ->
        Panel {
            StatusPill(
                text = "DAY $day",
                backgroundColor = JaauKyaColors.PastelCream,
                contentColor = JaauKyaColors.CoralDeep,
            )
            Spacer(Modifier.height(6.dp))
            stops.sortedBy { it.value.time.padStart(5, '0') }.forEach { (i, stop) ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { index = i; edit = "stop" }
                        .heightIn(min = 46.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(stop.time, Modifier.widthIn(min = 56.dp), color = JaauKyaColors.Muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Box(Modifier.padding(horizontal = 10.dp).size(8.dp).background(JaauKyaColors.Coral, CircleShape))
                    Text(stop.title, Modifier.weight(1f), color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Icon(Icons.Rounded.ChevronRight, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }

    // Quoted Costs
    PlanHeader("Quoted costs", "Add quote") { index = -1; edit = "price" }
    Panel {
        PriceSummary(t)
        plan.prices.forEachIndexed { i, price ->
            HorizontalDivider(color = JaauKyaColors.Divider)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { index = i; edit = "price" }
                    .padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(price.label, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                    Text(
                        listOfNotNull(price.unit, price.date.takeIf { it.isNotBlank() }).joinToString(" · "),
                        color = JaauKyaColors.Muted,
                        fontSize = 12.sp,
                    )
                }
                val known = t.amount(price) != null
                Text(
                    text = if (known) money(price.amount!!) else "Check quote",
                    color = if (known) JaauKyaColors.Charcoal else JaauKyaColors.StatusAmber,
                    fontWeight = FontWeight.ExtraBold,
                )
            }
        }
        if (t.people.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            CoralPillButton(
                text = if (showSplitInline) "Hide everyone’s share" else "Everyone’s share",
                onClick = { showSplitInline = !showSplitInline },
                soft = true,
            )
            if (showSplitInline) {
                Spacer(Modifier.height(8.dp))
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(JaauKyaColors.Canvas)
                        .padding(12.dp),
                ) {
                    t.cost.shares.forEachIndexed { i, share ->
                        Row(Modifier.padding(vertical = 4.dp)) {
                            Text(t.people[i].name, Modifier.weight(1f), fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                            Text(money(share), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                        }
                    }
                }
            }
        }
    }

    when (edit) {
        "plan", "copy" -> {
            val copying = edit == "copy"
            val base = if (copying) plan.copy(name = "Option ${t.options.size + 1}") else plan
            EditPlan(base, close, aws, t.destination, t.regionCode) { adjusted ->
                val initial = if (copying) t.copy(options = t.options + base, selected = t.options.size) else t
                update(initial.withPlan(adjusted))
                close()
            }
        }
        "stop" -> EditStop(plan, index, close, aws, t.destination, t.regionCode, save)
        "price" -> EditPrice(t, index, close, save)
    }
}

private fun Cost.perHead() = shares.firstOrNull()?.let { money(it) + if (missing.isEmpty()) "" else "+" } ?: "—"

@Composable
private fun PriceSummary(trip: Trip) {
    val c = trip.cost
    Text("${c.perHead()} each", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
    Text("${money(c.total)} known total · ${trip.people.size} travelers", color = JaauKyaColors.Muted, fontSize = 13.sp)
    if (c.missing.isNotEmpty()) {
        Spacer(Modifier.height(4.dp))
        Text("Pending · ${c.missing.joinToString()}", fontSize = 12.sp, color = JaauKyaColors.StatusAmber, fontWeight = FontWeight.SemiBold)
    }
    if (trip.budget > 0 && (c.shares.maxOrNull() ?: 0) > trip.budget) {
        Text("Above ${money(trip.budget)} target", color = JaauKyaColors.StatusRed, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
    Spacer(Modifier.height(10.dp))
}

@Composable
private fun PlanHeader(title: String, action: String, onAdd: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal, fontSize = 19.sp)
        Text(
            text = "+ $action",
            color = JaauKyaColors.Coral,
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            modifier = Modifier
                .clip(CircleShape)
                .clickable(onClick = onAdd)
                .padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun PlanLine(icon: ImageVector, title: String, subtitle: String?) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(CircleShape)
                .background(JaauKyaColors.SurfaceWhite),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, null, modifier = Modifier.size(19.dp), tint = JaauKyaColors.Coral)
        }
        Column(Modifier.padding(start = 12.dp)) {
            Text(title, color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            if (!subtitle.isNullOrBlank()) Text(subtitle, fontSize = 12.sp, color = JaauKyaColors.Muted)
        }
    }
}

private fun String.validClock() = matches(Regex("([01]?[0-9]|2[0-3]):[0-5][0-9]"))

@Composable
private fun PlanInput(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    keyboard: KeyboardType = KeyboardType.Text,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = modifier.fillMaxWidth(),
        label = { Text(label) },
        singleLine = true,
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
    )
}

@Composable
private fun EditPlan(
    p: Plan,
    close: () -> Unit,
    aws: AwsGatewayClient?,
    destination: String,
    regionCode: String?,
    save: (Plan) -> Unit,
) {
    var name by rememberSaveable { mutableStateOf(p.name) }
    var stay by rememberSaveable { mutableStateOf(p.stay) }
    var stayPin by remember { mutableStateOf(p.places.firstOrNull { it.category == "stay" && it.name == p.stay }) }
    var backupStay by rememberSaveable { mutableStateOf(p.backupStay) }
    var backupStayPin by remember { mutableStateOf(p.places.firstOrNull { it.category == "backup_stay" && it.name == p.backupStay }) }
    var rooms by rememberSaveable { mutableStateOf(p.rooms.toString()) }
    var nights by rememberSaveable { mutableStateOf(p.nights.toString()) }
    var outing by rememberSaveable { mutableStateOf(p.outing) }
    var backup by rememberSaveable { mutableStateOf(p.backup) }
    var bus by rememberSaveable { mutableStateOf(p.bus) }
    var backupRoute by rememberSaveable { mutableStateOf(p.backupRoute) }
    var departure by rememberSaveable { mutableStateOf(p.departure) }
    var end by rememberSaveable { mutableStateOf(p.end) }
    var transfer by rememberSaveable { mutableStateOf(p.transfer.toString()) }
    var buffer by rememberSaveable { mutableStateOf(p.buffer.toString()) }
    var error by rememberSaveable { mutableStateOf("") }
    Editor("Plan details", close, {
        error = when {
            name.isBlank() -> "Give this option a name."
            rooms.toIntOrNull() !in 1..999 || nights.toIntOrNull() !in 1..999 -> "Enter 1–999 rooms and nights."
            listOf(end, departure).any { it.isNotBlank() && !it.validClock() } -> "Use 24-hour times, e.g. 16:30."
            transfer.toIntOrNull() !in 0..720 || buffer.toIntOrNull() !in 0..720 -> "Allow 0–720 minutes for each."
            else -> ""
        }
        if (error.isEmpty()) {
            save(
                p.copy(
                    name = name.trim(),
                    stay = stay.trim(),
                    backupStay = backupStay.trim(),
                    places = p.places.filterNot {
                        (it.category == "stay" && it.name == p.stay) ||
                        (it.category == "backup_stay" && it.name == p.backupStay)
                    } + listOfNotNull(stayPin, backupStayPin),
                    rooms = rooms.toInt(),
                    nights = nights.toInt(),
                    outing = outing.trim(),
                    backup = backup.trim(),
                    bus = bus.trim(),
                    backupRoute = backupRoute.trim(),
                    departure = departure.trim(),
                    end = end.trim(),
                    transfer = transfer.toInt(),
                    buffer = buffer.toInt(),
                )
            )
        }
    }) {
        PlanInput("Option name", name) { name = it }
        PlanInput("Stay", stay) { stay = it; stayPin = null }
        if (aws != null) PlacePinPicker(aws, stay, destination, regionCode, "hotel",
            stayPin?.latitude?.let { lat -> stayPin?.longitude?.let { lng -> Coordinates(lat, lng) } }) { result ->
                stay = result.name
                stayPin = result.toPlaceAttachment("stay")
            }
        PlanInput("Plan B stay (optional backup)", backupStay) { backupStay = it; backupStayPin = null }
        if (aws != null) PlacePinPicker(aws, backupStay, destination, regionCode, "hotel",
            backupStayPin?.latitude?.let { lat -> backupStayPin?.longitude?.let { lng -> Coordinates(lat, lng) } }) { result ->
                backupStay = result.name
                backupStayPin = result.toPlaceAttachment("backup_stay")
            }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PlanInput("Rooms", rooms, Modifier.weight(1f), KeyboardType.Number) { rooms = it }
            PlanInput("Nights", nights, Modifier.weight(1f), KeyboardType.Number) { nights = it }
        }
        PlanInput("Outing", outing) { outing = it }
        PlanInput("Backup idea", backup) { backup = it }
        PlanInput("Return service", bus) { bus = it }
        PlanInput("Backup route / train (optional)", backupRoute) { backupRoute = it }
        PlanInput("Departs · HH:mm", departure) { departure = it }
        PlanInput("Last activity ends · HH:mm", end) { end = it }
        PlanInput("Transfer · min", transfer, keyboard = KeyboardType.Number) { transfer = it }
        PlanInput("Extra time · min", buffer, keyboard = KeyboardType.Number) { buffer = it }
        if (error.isNotEmpty()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
    }
}

@Composable
private fun EditStop(
    p: Plan,
    index: Int,
    close: () -> Unit,
    aws: AwsGatewayClient?,
    destination: String,
    regionCode: String?,
    save: (Plan) -> Unit,
) {
    val stop = p.itinerary.getOrNull(index)
    var name by rememberSaveable { mutableStateOf(stop?.title.orEmpty()) }
    var day by rememberSaveable { mutableStateOf((stop?.day ?: 1).toString()) }
    var time by rememberSaveable { mutableStateOf(stop?.time.orEmpty()) }
    var error by rememberSaveable { mutableStateOf(false) }
    var pin by remember { mutableStateOf(stop?.latitude?.let { lat -> stop?.longitude?.let { lng -> Coordinates(lat, lng) } }) }
    var mapUrl by remember { mutableStateOf(stop?.mapUrl) }
    var reviewUrl by remember { mutableStateOf(stop?.reviewUrl) }
    Editor(if (stop == null) "Add stop" else "Edit stop", close, {
        error = name.isBlank() || day.toIntOrNull() !in 1..365 || !time.validClock()
        if (!error) {
            val entry = Stop(day.toInt(), time.padStart(5, '0'), name.trim(), mapUrl, reviewUrl, stop?.category,
                pin?.lat, pin?.lng)
            val stops = p.itinerary.toMutableList()
            if (stop != null) stops[index] = entry else stops.add(entry)
            save(p.copy(itinerary = stops.sortedWith(compareBy<Stop> { it.day }.thenBy { it.time })))
        }
    }) {
        PlanInput("Activity", name) { name = it; pin = null; mapUrl = null; reviewUrl = null }
        if (aws != null) PlacePinPicker(aws, name, destination, regionCode, null, pin) { result ->
            name = result.name
            pin = result.coordinates
            mapUrl = result.mapUrl?.takeIf { it.startsWith("https://") }
            reviewUrl = result.reviewUrl?.takeIf { it.startsWith("https://") }
        }
        PlanInput("Day number", day, keyboard = KeyboardType.Number) { day = it }
        PlanInput("Time · HH:mm", time) { time = it }
        if (error) Text("Add a title, day (1–365) and 24-hour time.", color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        if (stop != null) {
            TextButton(onClick = { save(p.copy(itinerary = p.itinerary.filterIndexed { i, _ -> i != index })) }) {
                Text("Remove stop", color = JaauKyaColors.StatusRed)
            }
        }
    }
}

private fun Spot.toPlaceAttachment(category: String): PlaceAttachment = PlaceAttachment(
    name = name,
    category = category,
    kind = category,
    isBackup = category == "backup_stay",
    city = city.take(80),
    address = address,
    latitude = coordinates?.lat,
    longitude = coordinates?.lng,
    mapUrl = mapUrl?.takeIf { it.startsWith("https://") }.orEmpty(),
    reviewUrl = reviewUrl?.takeIf { it.startsWith("https://") }.orEmpty(),
)

@Composable
private fun PlacePinPicker(
    aws: AwsGatewayClient,
    name: String,
    destination: String,
    regionCode: String?,
    category: String?,
    pinned: Coordinates?,
    onSelect: (Spot) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var results by remember(name) { mutableStateOf<List<Spot>>(emptyList()) }
    var searching by remember(name) { mutableStateOf(false) }
    var message by remember(name) { mutableStateOf("") }
    var job by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    DisposableEffect(name) { onDispose { job?.cancel() } }
    if (pinned != null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Location pinned", color = JaauKyaColors.StatusGreen, fontSize = 12.sp, modifier = Modifier.weight(1f))
            TextButton(onClick = { AndroidIntegrations.openInMaps(context, name, pinned) }) { Text("View map") }
        }
    }
    TextButton(enabled = !searching && name.trim().length >= 2, onClick = {
        searching = true
        message = ""
        val query = listOf(name.trim(), destination.trim().takeIf { it.isNotBlank() && !name.contains(it, ignoreCase = true) }).filterNotNull().joinToString(", ")
        job = scope.launch {
            aws.searchPlaces(query, regionCode, category).onSuccess { response ->
                results = response.spots.filter { spot ->
                    val coords = spot.coordinates
                    coords != null && coords.lat.isFinite() && coords.lng.isFinite() && coords.lat in -90.0..90.0 && coords.lng in -180.0..180.0
                }.take(6)
                message = if (results.isEmpty()) "No mapped results. Try a more specific name." else "Select the right place to save its location."
            }.onFailure { message = "Place search is unavailable. You can still save the name." }
            searching = false
        }
    }) {
        Text(if (searching) "Searching…" else if (pinned == null) "Find & pin on map" else "Change map location")
    }
    if (message.isNotBlank()) Text(message, color = JaauKyaColors.Muted, fontSize = 11.sp)
    results.forEach { result ->
        Surface(
            onClick = { onSelect(result); results = emptyList(); message = "" },
            color = JaauKyaColors.Canvas,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
        ) {
            Column(Modifier.padding(10.dp)) {
                Text(result.name, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Charcoal)
                Text(listOf(result.address, result.city).filter(String::isNotBlank).joinToString(" · "), fontSize = 11.sp, color = JaauKyaColors.Muted)
            }
        }
    }
}

@Composable
private fun PricePicker(value: String, choices: List<String>, select: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { expanded = true }, shape = CircleShape) {
            Text(value, color = JaauKyaColors.Charcoal)
            Icon(Icons.Rounded.ArrowDropDown, null, tint = JaauKyaColors.Charcoal)
        }
        DropdownMenu(expanded, onDismissRequest = { expanded = false }) {
            choices.forEach { item ->
                DropdownMenuItem(text = { Text(item) }, onClick = { select(item); expanded = false })
            }
        }
    }
}

@Composable
private fun EditPrice(t: Trip, index: Int, close: () -> Unit, save: (Plan) -> Unit) {
    val p = t.plan
    val quote = p.prices.getOrNull(index)
    val stale = quote?.amount != null && t.amount(quote) == null
    var label by rememberSaveable { mutableStateOf(quote?.label.orEmpty()) }
    var amount by rememberSaveable { mutableStateOf(if (stale) "" else quote?.amount?.let { BigDecimal.valueOf(it, 2).toPlainString() }.orEmpty()) }
    var unit by rememberSaveable { mutableStateOf(quote?.unit ?: priceUnits.first()) }
    var item by rememberSaveable { mutableStateOf(quote?.item ?: "Other") }
    var date by rememberSaveable { mutableStateOf(if (stale) "" else quote?.date.orEmpty()) }
    var source by rememberSaveable { mutableStateOf(if (stale) "" else quote?.link.orEmpty()) }
    var error by rememberSaveable { mutableStateOf(false) }
    Editor(if (quote == null) "Add quote" else "Edit quote", close, {
        val valid = amount.isBlank() || amount.matches(Regex("[0-9]{1,9}([.][0-9]{1,2})?"))
        error = label.isBlank() || !valid
        if (!error) {
            val paise = amount.takeUnless { it.isBlank() }?.toBigDecimal()?.movePointRight(2)?.longValueExact()
            val replacement = Price(
                label.trim(),
                paise,
                unit,
                date.trim(),
                source.trim(),
                item,
                party = if (item == "Stay") t.people.size else 0,
            )
            val prices = p.prices.toMutableList()
            if (quote == null) prices.add(replacement) else prices[index] = replacement
            save(p.copy(prices = prices))
        }
    }) {
        if (stale) Text("Plan changed · Enter a fresh quote", color = JaauKyaColors.StatusAmber, fontSize = 12.sp)
        PlanInput("Name", label) { label = it }
        PlanInput("₹ · blank if unknown", amount, keyboard = KeyboardType.Decimal) { amount = it }
        PricePicker(unit, priceUnits) { unit = it }
        Text("Linked to", color = JaauKyaColors.Muted, fontSize = 12.sp)
        PricePicker(item, listOf("Other", "Stay", "Return", "Outing")) { item = it }
        PlanInput("Quote date · optional", date) { date = it }
        PlanInput("Source or link · private", source) { source = it }
        if (error) Text("Enter a name and a valid rupee amount.", color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        if (quote != null) {
            TextButton(onClick = { save(p.copy(prices = p.prices.filterIndexed { i, _ -> i != index })) }) {
                Text("Remove quote", color = JaauKyaColors.StatusRed)
            }
        }
    }
}
