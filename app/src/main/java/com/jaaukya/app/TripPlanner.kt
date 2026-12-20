package com.jaaukya.app

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.Canvas
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.LocationSearchPlace
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch
import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

private val STEP_TITLES = listOf("Basics", "Route", "Stops", "Details", "Review")

private fun mapsLink(lat: Double, lng: Double, label: String) =
    "https://maps.google.com/?q=${Uri.encode("$label@$lat,$lng")}"

private fun nextTime(last: String?): String {
    val m = Regex("""(\d{1,2}):(\d{2})""").matchEntire(last.orEmpty().trim()) ?: return "09:00"
    val h = (m.groupValues[1].toInt() + 2).coerceAtMost(23)
    return "%02d:%s".format(h, m.groupValues[2])
}

/** Full-screen step-by-step trip planner: Route → Stops (map, reorder, cost) → Review (options). */
@Composable
internal fun TripPlannerDialog(
    trip: Trip,
    aws: AwsGatewayClient?,
    onUpdate: (Trip) -> Unit,
    onClose: () -> Unit,
    initialStep: Int = 0,
    onDelete: (() -> Unit)? = null,
) {
    var step by rememberSaveable(trip.id) { mutableIntStateOf(initialStep.coerceIn(0, STEP_TITLES.lastIndex)) }
    // All edits happen on a draft and are saved once when the planner is closed.
    var draft by remember(trip.id) { mutableStateOf(trip) }
    val original = trip
    val trip = draft
    val onDraft: (Trip) -> Unit = { draft = it }
    val finish = {
        if (draft != original) onUpdate(draft)
        onClose()
    }
    Dialog(
        onDismissRequest = finish,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = JaauKyaColors.Canvas) {
            Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = finish) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Close planner", tint = JaauKyaColors.Charcoal)
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Plan your trip", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = JaauKyaColors.Charcoal)
                        Text(trip.title, fontSize = 12.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Stepper(step) { step = it }
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    when (step) {
                        0 -> BasicsStep(trip, onDraft, onDelete)
                        1 -> RouteStep(trip, aws, onDraft)
                        2 -> StopsStep(trip, aws, onDraft)
                        3 -> DetailsStep(trip, onDraft)
                        else -> ReviewStep(trip, onDraft)
                    }
                }
                Row(
                    Modifier.fillMaxWidth().background(JaauKyaColors.SurfaceWhite).padding(horizontal = 20.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (step > 0) CoralPillButton("Back", { step -= 1 }, Modifier.weight(1f), soft = true)
                    CoralPillButton(
                        text = if (step == STEP_TITLES.lastIndex) "Save & close" else "Next: ${STEP_TITLES[step + 1]}",
                        onClick = { if (step == STEP_TITLES.lastIndex) finish() else step += 1 },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun Stepper(current: Int, onSelect: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        STEP_TITLES.forEachIndexed { i, title ->
            val done = i < current
            val active = i == current
            Column(
                Modifier.clip(RoundedCornerShape(12.dp)).clickable { onSelect(i) }.padding(4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.size(30.dp).background(
                        when { active -> JaauKyaColors.Coral; done -> JaauKyaColors.Charcoal; else -> JaauKyaColors.Divider },
                        CircleShape,
                    ),
                    contentAlignment = Alignment.Center,
                ) {
                    if (done) Icon(Icons.Rounded.Check, null, tint = Color.White, modifier = Modifier.size(16.dp))
                    else Text("${i + 1}", color = if (active) Color.White else JaauKyaColors.Muted, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
                Text(title, fontSize = 11.sp, fontWeight = if (active) FontWeight.ExtraBold else FontWeight.Medium, color = JaauKyaColors.Charcoal)
            }
            if (i < STEP_TITLES.lastIndex) {
                Box(
                    Modifier.weight(1f).padding(horizontal = 6.dp).height(2.dp)
                        .background(if (done) JaauKyaColors.Charcoal else JaauKyaColors.Divider),
                )
            }
        }
    }
}

/** Search box backed by AWS Location search; calls [onPick] with the chosen place. */
@Composable
private fun PlaceSearch(
    label: String,
    trip: Trip,
    aws: AwsGatewayClient?,
    initial: String = "",
    clearOnPick: Boolean = false,
    onPick: (LocationSearchPlace) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf(initial) }
    var results by remember { mutableStateOf<List<LocationSearchPlace>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    fun search() {
        if (aws == null || busy) return
        busy = true; notice = ""
        scope.launch {
            aws.searchLocationPlaces(query, trip.regionCode)
                .onSuccess { results = it; if (it.isEmpty()) notice = "No places found." }
                .onFailure { notice = it.message ?: "Search failed." }
            busy = false
        }
    }
    OutlinedTextField(
        value = query,
        onValueChange = { query = it },
        label = { Text(label) },
        singleLine = true,
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth(),
        trailingIcon = {
            IconButton(onClick = ::search, enabled = aws != null && query.trim().length >= 2) {
                if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Icon(Icons.Rounded.Search, "Search places")
            }
        },
        keyboardOptions = KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { search() }),
    )
    if (notice.isNotBlank()) Text(notice, fontSize = 12.sp, color = JaauKyaColors.StatusAmber)
    results.take(6).forEach { p ->
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(JaauKyaColors.SurfaceWhite)
                .clickable {
                    onPick(p)
                    results = emptyList()
                    query = if (clearOnPick) "" else p.name
                }.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Place, null, tint = JaauKyaColors.Coral)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(p.name, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOf(p.city, p.address).filter { it.isNotBlank() }.joinToString(" · "), fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.Rounded.Add, "Add", tint = JaauKyaColors.CoralDeep)
        }
    }
}

@Composable
private fun RouteStep(trip: Trip, aws: AwsGatewayClient?, onUpdate: (Trip) -> Unit) {
    StepHeading("Where are you going?", "Search and pin your start and destination on the map.")
    Panel {
        Text("Starting from", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        PlaceSearch("Search start", trip, aws, initial = trip.origin) {
            onUpdate(trip.copy(origin = it.name, originCoords = GeoCoords(it.latitude, it.longitude)))
        }
        if (trip.originCoords != null) PinnedNote(trip.origin)
    }
    Panel {
        Text("Destination", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        PlaceSearch("Search destination", trip, aws, initial = trip.destination) {
            onUpdate(trip.copy(
                title = if (trip.title.isBlank() || trip.title == trip.destination) it.name else trip.title,
                destination = it.name,
                destinationCoords = GeoCoords(it.latitude, it.longitude),
            ))
        }
        if (trip.destinationCoords != null) PinnedNote(trip.destination)
    }
    RoutePreview(trip, trip.plan.itinerary)
}

@Composable
private fun PinnedNote(name: String) {
    Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.CheckCircle, null, tint = JaauKyaColors.StatusGreen, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text("Pinned: $name", fontSize = 12.sp, color = JaauKyaColors.StatusGreen, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun StepHeading(title: String, sub: String) {
    Column {
        Text(title, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = JaauKyaColors.Charcoal)
        Text(sub, fontSize = 13.sp, color = JaauKyaColors.Muted)
    }
}

@Composable
private fun StopsStep(trip: Trip, aws: AwsGatewayClient?, onUpdate: (Trip) -> Unit) {
    val plan = trip.plan
    var day by rememberSaveable(trip.id, trip.selected) { mutableIntStateOf(1) }
    val maxDay = maxOf(plan.itinerary.maxOfOrNull { it.day } ?: 1, day, plan.nights + 1)
    val dayStops = plan.itinerary.withIndex().filter { it.value.day == day }
    var mode by rememberSaveable { mutableStateOf("drive") }
    fun save(items: List<Stop>) = onUpdate(trip.withPlan(plan.copy(itinerary = items)))

    StepHeading("Add stops one by one", "Search a place, add it to the day, then reorder or remove as needed.")
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        (1..maxDay).forEach { d ->
            DarkFilterPill("${dayLabel(trip, d)} · ${plan.itinerary.count { it.day == d }}", day == d, { day = d })
        }
        DarkFilterPill("＋ Day", false, { day = maxDay + 1 })
    }
    RoutePreview(trip, dayStops.map { it.value })

    var addMode by rememberSaveable { mutableStateOf("search") }
    fun insertStop(stop: Stop) {
        val at = dayStops.lastOrNull()?.index?.plus(1) ?: plan.itinerary.indexOfLast { it.day < day } + 1
        save(plan.itinerary.toMutableList().apply { add(at, stop) })
    }
    val nextT = nextTime(dayStops.lastOrNull()?.value?.time)
    Panel {
        Text("Add a stop to ${dayLabel(trip, day)}", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DarkFilterPill("Search", addMode == "search", { addMode = "search" })
            DarkFilterPill("Manual", addMode == "manual", { addMode = "manual" })
            DarkFilterPill("Pinned places", addMode == "saved", { addMode = "saved" })
        }
        Spacer(Modifier.height(8.dp))
        when (addMode) {
            "search" -> PlaceSearch("Search a place or attraction", trip, aws, clearOnPick = true) { p ->
                insertStop(
                    Stop(
                        day = day, time = nextT, title = p.name,
                        mapUrl = p.mapUrl.ifBlank { mapsLink(p.latitude, p.longitude, p.name) },
                        latitude = p.latitude, longitude = p.longitude, placeId = p.placeId,
                        category = stopCategory(p.category),
                    )
                )
            }
            "manual" -> {
                var manual by remember { mutableStateOf("") }
                OutlinedTextField(
                    value = manual, onValueChange = { manual = it.take(160) },
                    label = { Text("Stop name (no map pin needed)") }, singleLine = true,
                    shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                CoralPillButton("Add stop", {
                    if (manual.isNotBlank()) { insertStop(Stop(day = day, time = nextT, title = manual.trim())); manual = "" }
                }, Modifier.fillMaxWidth(), leadingIcon = Icons.Rounded.Add)
            }
            else -> {
                val pins = buildList {
                    trip.originCoords?.let { add(Triple(trip.origin.ifBlank { "Start" }, it, "")) }
                    trip.destinationCoords?.let { add(Triple(trip.destination.ifBlank { trip.title }, it, "")) }
                    plan.places.forEach { p -> if (p.latitude != null && p.longitude != null) add(Triple(p.name, GeoCoords(p.latitude, p.longitude), p.mapUrl)) }
                }
                if (pins.isEmpty()) Text("No pinned places yet. Pin your route or attach places to the trip.", fontSize = 12.sp, color = JaauKyaColors.Muted)
                pins.forEach { (name, c, url) ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).clickable {
                            insertStop(Stop(day = day, time = nextT, title = name, latitude = c.lat, longitude = c.lng,
                                mapUrl = url.takeIf { it.startsWith("https://") } ?: mapsLink(c.lat, c.lng, name)))
                        }.padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Rounded.PushPin, null, tint = JaauKyaColors.Coral)
                        Spacer(Modifier.width(8.dp))
                        Text(name, Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Icon(Icons.Rounded.Add, "Add")
                    }
                }
            }
        }
    }

    if (dayStops.isEmpty()) {
        Text("No stops yet for Day $day.", fontSize = 13.sp, color = JaauKyaColors.Muted)
    }
    if (dayStops.size > 1) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Travel between stops", fontSize = 12.sp, color = JaauKyaColors.Muted)
            DarkFilterPill("Drive", mode == "drive", { mode = "drive" })
            DarkFilterPill("Walk", mode == "walk", { mode = "walk" })
        }
    }
    dayStops.forEachIndexed { pos, (idx, stop) ->
        if (pos > 0) LegInfo(aws, dayStops[pos - 1].value, stop, mode)
        StopCard(
            number = pos + 1,
            stop = stop,
            canUp = pos > 0,
            canDown = pos < dayStops.lastIndex,
            onMove = { dir ->
                val j = dayStops[pos + dir].index
                val list = plan.itinerary.toMutableList()
                val a = list[idx]; val b = list[j]
                list[idx] = b.copy(time = a.time)
                list[j] = a.copy(time = b.time)
                save(list)
            },
            onRemove = { save(plan.itinerary.filterIndexed { i, _ -> i != idx }) },
            onChange = { save(plan.itinerary.toMutableList().apply { set(idx, it) }) },
        )
    }
    StopsTotal(trip)
}

@Composable
private fun StopsTotal(trip: Trip) {
    val stops = trip.plan.itinerary.sumOf { it.cost ?: 0L }
    val others = (trip.cost.total - stops).coerceAtLeast(0L)
    Panel(containerColor = JaauKyaColors.PastelSky) {
        Text("Quoted so far", fontSize = 12.sp, color = JaauKyaColors.Muted)
        Row(Modifier.fillMaxWidth()) {
            Text("Stops", Modifier.weight(1f), color = JaauKyaColors.Charcoal)
            Text(money(stops), fontWeight = FontWeight.Bold)
        }
        if (others > 0) Row(Modifier.fillMaxWidth()) {
            Text("Other quotes (stay, travel…)", Modifier.weight(1f), color = JaauKyaColors.Charcoal)
            Text(money(others), fontWeight = FontWeight.Bold)
        }
        HorizontalDivider(Modifier.padding(vertical = 6.dp), color = JaauKyaColors.Divider)
        Row(Modifier.fillMaxWidth()) {
            Text("Total", Modifier.weight(1f), fontWeight = FontWeight.ExtraBold)
            Text(money(trip.cost.total), fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
        }
        trip.cost.shares.firstOrNull()?.let {
            Text("≈ ${money(it)} each for ${trip.people.size} travelers", fontSize = 12.sp, color = JaauKyaColors.Muted)
        }
    }
}

@Composable
private fun StopCard(
    number: Int,
    stop: Stop,
    canUp: Boolean,
    canDown: Boolean,
    onMove: (Int) -> Unit,
    onRemove: () -> Unit,
    onChange: (Stop) -> Unit,
) {
    var time by remember(stop.time) { mutableStateOf(stop.time) }
    var cost by remember(stop.cost) { mutableStateOf(stop.cost?.let { (it / 100).toString() }.orEmpty()) }
    Panel(padding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).background(JaauKyaColors.Coral, CircleShape), contentAlignment = Alignment.Center) {
                Text("$number", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(stop.title, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (stop.latitude == null) Text("Not pinned on map", fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
            }
            IconButton(onClick = { onMove(-1) }, enabled = canUp, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.KeyboardArrowUp, "Move up") }
            IconButton(onClick = { onMove(1) }, enabled = canDown, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.KeyboardArrowDown, "Move down") }
            IconButton(onClick = onRemove, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.Delete, "Remove stop", tint = JaauKyaColors.StatusRed) }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = time,
                onValueChange = {
                    time = it.take(5)
                    if (Regex("([01]?[0-9]|2[0-3]):[0-5][0-9]").matches(time)) onChange(stop.copy(time = time.padStart(5, '0')))
                },
                label = { Text("Time") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f),
            )
            OutlinedTextField(
                value = cost,
                onValueChange = { v ->
                    cost = v.filter(Char::isDigit).take(9)
                    onChange(stop.copy(cost = cost.toLongOrNull()?.times(100)))
                },
                label = { Text("Cost ₹ (optional)") }, singleLine = true, shape = RoundedCornerShape(14.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1.3f),
            )
        }
    }
}

@Composable
private fun ReviewStep(trip: Trip, onUpdate: (Trip) -> Unit) {
    val context = LocalContext.current
    val plan = trip.plan
    StepHeading("Review & options", "Compare different versions of your plan.")
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        trip.options.forEachIndexed { i, p -> DarkFilterPill(p.name, trip.selected == i, { onUpdate(trip.choose(i)) }) }
        CircleIconButton(Icons.Rounded.Add, "Add option", {
            val copy = plan.copy(name = "Option ${trip.options.size + 1}")
            onUpdate(trip.copy(options = trip.options + copy, selected = trip.options.size))
        }, containerColor = JaauKyaColors.CoralSoft)
    }
    if (trip.options.size > 1) {
        TextButton(onClick = {
            val opts = trip.options.filterIndexed { i, _ -> i != trip.selected }
            onUpdate(trip.copy(options = opts, selected = trip.selected.coerceAtMost(opts.lastIndex)))
        }) { Text("Remove ${plan.name}", color = JaauKyaColors.StatusRed) }
    }
    RoutePreview(trip, plan.itinerary)
    plan.itinerary.groupBy { it.day }.toSortedMap().forEach { (d, stops) ->
        Panel(padding = 14.dp) {
            Text(dayLabel(trip, d).uppercase(), fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
            stops.forEachIndexed { i, s ->
                Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${i + 1}.", Modifier.width(24.dp), color = JaauKyaColors.Muted, fontSize = 13.sp)
                    Column(Modifier.weight(1f)) {
                        Text(s.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                        Text(s.time, fontSize = 11.sp, color = JaauKyaColors.Muted)
                    }
                    Text(s.cost?.let { money(it) } ?: "—", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                }
            }
        }
    }
    if (plan.itinerary.isEmpty()) Text("No stops added yet. Go back to the Stops step.", color = JaauKyaColors.Muted, fontSize = 13.sp)
    StopsTotal(trip)
    val pins = plan.itinerary.filter { it.latitude != null && it.longitude != null }
    if (pins.isNotEmpty()) {
        CoralPillButton("Open route in Google Maps", {
            val pts = listOfNotNull(trip.originCoords?.let { "${it.lat},${it.lng}" }) +
                pins.map { "${it.latitude},${it.longitude}" } +
                listOfNotNull(trip.destinationCoords?.let { "${it.lat},${it.lng}" })
            val url = "https://www.google.com/maps/dir/" + pts.joinToString("/")
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
        }, Modifier.fillMaxWidth(), leadingIcon = Icons.Rounded.Map)
    }
}

/** Lightweight offline route map: pinned origin, stops (numbered) and destination connected in order. */
@Composable
private fun RoutePreview(trip: Trip, stops: List<Stop>) {
    data class Pt(val c: GeoCoords, val label: String, val color: Color)
    val pts = buildList {
        trip.originCoords?.let { add(Pt(it, "S", JaauKyaColors.StatusGreen)) }
        stops.forEachIndexed { i, s -> if (s.latitude != null && s.longitude != null) add(Pt(GeoCoords(s.latitude, s.longitude), "${i + 1}", JaauKyaColors.Coral)) }
        trip.destinationCoords?.let { add(Pt(it, "D", JaauKyaColors.Charcoal)) }
    }
    Box(
        Modifier.fillMaxWidth().height(190.dp).clip(RoundedCornerShape(22.dp)).background(JaauKyaColors.PastelMint),
        contentAlignment = Alignment.Center,
    ) {
        if (pts.isEmpty()) {
            Text("Pinned places will appear on this route map", fontSize = 12.sp, color = JaauKyaColors.Muted)
        } else {
            val line = JaauKyaColors.Charcoal
            Canvas(Modifier.fillMaxSize().padding(24.dp)) {
                val minLat = pts.minOf { it.c.lat }; val maxLat = pts.maxOf { it.c.lat }
                val minLng = pts.minOf { it.c.lng }; val maxLng = pts.maxOf { it.c.lng }
                val dLat = (maxLat - minLat).coerceAtLeast(0.002); val dLng = (maxLng - minLng).coerceAtLeast(0.002)
                fun pos(c: GeoCoords) = Offset(
                    ((c.lng - minLng) / dLng * size.width).toFloat(),
                    (size.height - (c.lat - minLat) / dLat * size.height).toFloat(),
                )
                for (i in 1 until pts.size) drawLine(line.copy(alpha = 0.5f), pos(pts[i - 1].c), pos(pts[i].c), strokeWidth = 4f)
                val paint = android.graphics.Paint().apply {
                    color = android.graphics.Color.WHITE; textSize = 26f; isFakeBoldText = true; textAlign = android.graphics.Paint.Align.CENTER
                }
                pts.forEach { p ->
                    val o = pos(p.c)
                    drawCircle(p.color, 22f, o)
                    drawCircle(Color.White, 22f, o, style = Stroke(3f))
                    drawIntoCanvas { it.nativeCanvas.drawText(p.label, o.x, o.y + 9f, paint) }
                }
            }
        }
    }
}

/** Distance & ETA between two consecutive stops, via the AWS Location route estimate API. */
@Composable
private fun LegInfo(aws: AwsGatewayClient?, from: Stop, to: Stop, mode: String) {
    val a = from.latitude?.let { la -> from.longitude?.let { GeoCoords(la, it) } }
    val b = to.latitude?.let { la -> to.longitude?.let { GeoCoords(la, it) } }
    if (aws == null || a == null || b == null) return
    var text by remember(a, b, mode) { mutableStateOf("Calculating route…") }
    var exact by remember(a, b, mode) { mutableStateOf(false) }
    LaunchedEffect(a, b, mode) {
        aws.estimateRoute(a, b, mode)
            .onSuccess { text = "${it.distanceKm} km · ${it.etaLabel}"; exact = it.basis == "location_route" }
            .onFailure { text = "Route unavailable" }
    }
    Row(Modifier.fillMaxWidth().padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(if (mode == "walk") Icons.Rounded.DirectionsWalk else Icons.Rounded.DirectionsCar, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(text + if (exact) "" else " (est.)", fontSize = 12.sp, color = JaauKyaColors.Muted, fontWeight = FontWeight.SemiBold)
    }
}

// ---------- dates ----------

internal fun isoToDate(s: String?): LocalDate? = s?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

private fun dm(d: LocalDate) = "${d.dayOfMonth} ${d.month.getDisplayName(TextStyle.SHORT, Locale.ENGLISH)}"

internal fun formatDateRange(a: LocalDate, b: LocalDate): String = when {
    a == b -> "${dm(a)} ${a.year}"
    a.year == b.year && a.month == b.month -> "${a.dayOfMonth}–${dm(b)} ${b.year}"
    a.year == b.year -> "${dm(a)} – ${dm(b)} ${b.year}"
    else -> "${dm(a)} ${a.year} – ${dm(b)} ${b.year}"
}

/** Sets ISO dates, the human label (`dates`, which parents see) and nights on every option. */
internal fun Trip.withDates(a: LocalDate, b: LocalDate): Trip {
    val nights = ChronoUnit.DAYS.between(a, b).toInt().coerceIn(1, 999)
    return copy(
        startDate = a.toString(), endDate = b.toString(), dates = formatDateRange(a, b),
        options = options.map { it.copy(nights = nights) },
    )
}

internal fun dayLabel(trip: Trip, day: Int): String {
    val start = isoToDate(trip.startDate) ?: return "Day $day"
    val d = start.plusDays((day - 1).toLong())
    return "Day $day · ${dm(d)}"
}

internal fun stopCategory(raw: String?): String? {
    val c = raw.orEmpty().lowercase()
    return when {
        listOf("food", "restaurant", "cafe", "eat").any { it in c } -> "food"
        listOf("stay", "hotel", "lodging", "resort").any { it in c } -> "stay"
        listOf("sight", "attraction", "tourist", "park", "museum", "temple", "viewpoint").any { it in c } -> "sightseeing"
        listOf("travel", "station", "airport", "transport", "bus").any { it in c } -> "travel"
        else -> null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DateRangeField(start: String?, end: String?, onChange: (LocalDate, LocalDate) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val s = isoToDate(start)
    val e = isoToDate(end)
    Surface(
        onClick = { open = true }, shape = RoundedCornerShape(16.dp), color = JaauKyaColors.Canvas,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(horizontal = 14.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.CalendarMonth, null, tint = JaauKyaColors.Coral)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Travel dates", fontSize = 11.sp, color = JaauKyaColors.Muted)
                Text(
                    if (s != null && e != null) formatDateRange(s, e) else "Select dates",
                    fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal,
                )
            }
            if (s != null && e != null) {
                Text("${ChronoUnit.DAYS.between(s, e)} nights", fontSize = 12.sp, color = JaauKyaColors.Muted)
            }
        }
    }
    if (open) {
        fun ms(d: LocalDate?) = d?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli()
        fun date(m: Long) = Instant.ofEpochMilli(m).atZone(ZoneOffset.UTC).toLocalDate()
        val state = rememberDateRangePickerState(initialSelectedStartDateMillis = ms(s), initialSelectedEndDateMillis = ms(e))
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(
                    enabled = state.selectedStartDateMillis != null && state.selectedEndDateMillis != null,
                    onClick = {
                        val a = date(state.selectedStartDateMillis!!)
                        val b = date(state.selectedEndDateMillis!!)
                        open = false
                        onChange(a, b)
                    },
                ) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
        ) {
            DateRangePicker(state, Modifier.height(500.dp), title = { Text("Select travel dates", Modifier.padding(16.dp)) })
        }
    }
}

// ---------- steps: basics & details ----------

@Composable
private fun BasicsStep(trip: Trip, onUpdate: (Trip) -> Unit, onDelete: (() -> Unit)?) {
    var deleting by remember { mutableStateOf(false) }
    var budget by remember {
        mutableStateOf(trip.budget.takeIf { it > 0 }?.let { BigDecimal.valueOf(it, 2).stripTrailingZeros().toPlainString() }.orEmpty())
    }
    StepHeading("Trip basics", "Name, dates and budget. Everyone you share with sees these.")
    Panel {
        OutlinedTextField(
            value = trip.title, onValueChange = { onUpdate(trip.copy(title = it.take(80))) },
            label = { Text("Trip name") }, singleLine = true, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(10.dp))
        DateRangeField(trip.startDate, trip.endDate) { a, b -> onUpdate(trip.withDates(a, b)) }
        if (trip.startDate == null && trip.dates.isNotBlank()) {
            Text("Current: ${trip.dates} — pick dates to replace it.", fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
        }
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
            value = budget,
            onValueChange = { v ->
                budget = v.take(11)
                val p = budget.trim()
                if (p.isEmpty()) onUpdate(trip.copy(budget = 0))
                else if (p.matches(Regex("[0-9]{1,8}(\\.[0-9]{1,2})?"))) {
                    runCatching { BigDecimal(p).movePointRight(2).longValueExact() }.getOrNull()?.let { onUpdate(trip.copy(budget = it)) }
                }
            },
            label = { Text("Budget per person (₹)") }, singleLine = true, shape = RoundedCornerShape(16.dp),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
            value = trip.reason, onValueChange = { onUpdate(trip.copy(reason = it.take(240))) },
            label = { Text("Why this trip?") }, shape = RoundedCornerShape(16.dp), minLines = 2, maxLines = 4, modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(10.dp))
        Text("Category", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            tripCategories.drop(1).forEach { cat -> DarkFilterPill(cat, trip.category == cat, { onUpdate(trip.copy(category = cat)) }) }
        }
    }
    if (onDelete != null) {
        TextButton(onClick = { deleting = true }) { Text("Delete trip", color = JaauKyaColors.StatusRed, fontWeight = FontWeight.Bold) }
    }
    if (deleting) {
        AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text("Delete this trip?") },
            text = { Text("Its plans and drafts will be removed.") },
            confirmButton = { TextButton(onClick = { onDelete?.invoke() }) { Text("Delete", color = JaauKyaColors.StatusRed) } },
            dismissButton = { TextButton(onClick = { deleting = false }) { Text("Keep") } },
        )
    }
}

private val CLOCK = Regex("([01]?[0-9]|2[0-3]):[0-5][0-9]")

@Composable
private fun DetailField(label: String, value: String, modifier: Modifier = Modifier, number: Boolean = false, onValue: (String) -> Unit) {
    var text by remember { mutableStateOf(value) }
    OutlinedTextField(
        value = text, onValueChange = { text = it.take(120); onValue(text) },
        label = { Text(label) }, singleLine = true, shape = RoundedCornerShape(16.dp), modifier = modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(keyboardType = if (number) KeyboardType.Number else KeyboardType.Text),
    )
}

@Composable
private fun DetailsStep(trip: Trip, onUpdate: (Trip) -> Unit) {
    val p = trip.plan
    fun set(n: Plan) = onUpdate(trip.withPlan(n))
    StepHeading("Plan details", "Stay, travel and timing for ${p.name}.")
    Panel {
        SectionTitle(Icons.Rounded.Hotel, "Stay")
        DetailField("Stay", p.stay) { set(p.copy(stay = it.trim())) }
        DetailField("Plan B stay (optional)", p.backupStay) { set(p.copy(backupStay = it.trim())) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DetailField("Rooms", p.rooms.toString(), Modifier.weight(1f), true) { v -> v.toIntOrNull()?.takeIf { it in 1..999 }?.let { set(p.copy(rooms = it)) } }
            DetailField("Nights", p.nights.toString(), Modifier.weight(1f), true) { v -> v.toIntOrNull()?.takeIf { it in 1..999 }?.let { set(p.copy(nights = it)) } }
        }
        if (trip.startDate != null) Text("Nights follow your travel dates; edit them only for exceptions.", fontSize = 11.sp, color = JaauKyaColors.Muted)
    }
    Panel {
        SectionTitle(Icons.Rounded.Landscape, "Activities")
        DetailField("Main outing", p.outing) { set(p.copy(outing = it.trim())) }
        DetailField("Backup idea (rain / closed)", p.backup) { set(p.copy(backup = it.trim())) }
    }
    Panel {
        SectionTitle(Icons.Rounded.DirectionsBus, "Return travel & timing")
        DetailField("Return service", p.bus) { set(p.copy(bus = it.trim())) }
        DetailField("Backup route / train (optional)", p.backupRoute) { set(p.copy(backupRoute = it.trim())) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DetailField("Departs · HH:mm", p.departure, Modifier.weight(1f)) { v -> if (v.isBlank() || CLOCK.matches(v)) set(p.copy(departure = v.trim())) }
            DetailField("Last activity ends", p.end, Modifier.weight(1f)) { v -> if (v.isBlank() || CLOCK.matches(v)) set(p.copy(end = v.trim())) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DetailField("Transfer · min", p.transfer.toString(), Modifier.weight(1f), true) { v -> v.toIntOrNull()?.takeIf { it in 0..720 }?.let { set(p.copy(transfer = it)) } }
            DetailField("Extra time · min", p.buffer.toString(), Modifier.weight(1f), true) { v -> v.toIntOrNull()?.takeIf { it in 0..720 }?.let { set(p.copy(buffer = it)) } }
        }
        if ((p.shortBy ?: 0) > 0) {
            Text("Short by ${p.shortBy} min · finish by ${p.latestEnd}", color = JaauKyaColors.StatusAmber, fontWeight = FontWeight.Bold, fontSize = 13.sp)
        }
    }
}

@Composable
private fun SectionTitle(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 6.dp)) {
        Icon(icon, null, tint = JaauKyaColors.Coral, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(title, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
    }
}

// ---------- check-in ----------

/** Horizontal chip row to check in at planned stops; optional opt-in auto check-in when near a stop. */
@Composable
internal fun StopCheckInRow(trip: Trip, aws: AwsGatewayClient?, onUpdate: (Trip) -> Unit) {
    val stops = trip.plan.itinerary
    if (stops.isEmpty()) return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var auto by rememberSaveable(trip.id) { mutableStateOf(false) }
    var note by remember { mutableStateOf("") }
    val latest by rememberUpdatedState(trip)

    fun mark(index: Int, on: Boolean, coords: GeoCoords? = null, automatic: Boolean = false) {
        val t = latest
        val stop = t.plan.itinerary.getOrNull(index) ?: return
        val stamp = if (on) java.time.Instant.now().toString() else null
        onUpdate(t.withPlan(t.plan.copy(itinerary = t.plan.itinerary.toMutableList().apply { set(index, stop.copy(checkedInAt = stamp)) })))
        if (on && aws != null) scope.launch {
            aws.postRichQuickUpdate(
                tripId = t.id, message = "Reached ${stop.title}", kind = "arrived",
                coords = coords, checkpointName = stop.title, autoDetected = automatic,
            )
        }
    }

    fun checkNearby() {
        val manager = context.getSystemService(android.location.LocationManager::class.java) ?: return
        val granted = listOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION)
            .any { androidx.core.content.ContextCompat.checkSelfPermission(context, it) == android.content.pm.PackageManager.PERMISSION_GRANTED }
        if (!granted) return
        val provider = listOf(android.location.LocationManager.FUSED_PROVIDER, android.location.LocationManager.NETWORK_PROVIDER, android.location.LocationManager.GPS_PROVIDER)
            .firstOrNull { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) } ?: run { note = "Turn on location for auto check-in."; return }
        runCatching {
            androidx.core.location.LocationManagerCompat.getCurrentLocation(
                manager, provider, android.os.CancellationSignal(),
                androidx.core.content.ContextCompat.getMainExecutor(context),
            ) { loc ->
                if (loc == null) return@getCurrentLocation
                val here = GeoCoords(loc.latitude, loc.longitude)
                latest.plan.itinerary.forEachIndexed { i, s ->
                    val lat = s.latitude; val lng = s.longitude
                    if (s.checkedInAt == null && lat != null && lng != null && distanceMeters(here, GeoCoords(lat, lng)) <= 200.0) {
                        mark(i, true, here, automatic = true)
                    }
                }
            }
        }
    }

    val perm = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions(),
    ) { res ->
        if (res.values.any { it }) { auto = true; checkNearby() } else { auto = false; note = "Location permission declined. Tap stops to check in manually." }
    }
    LaunchedEffect(auto, trip.id) {
        while (auto) { checkNearby(); kotlinx.coroutines.delay(60_000) }
    }

    val done = stops.count { it.checkedInAt != null }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Check in · $done/${stops.size}", Modifier.weight(1f), fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            DarkFilterPill("Auto", auto, {
                if (auto) auto = false
                else perm.launch(arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION))
            })
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            stops.forEachIndexed { i, s ->
                val checked = s.checkedInAt != null
                AssistChip(
                    onClick = { mark(i, !checked, coordsOf(s)) },
                    label = { Text("D${s.day} · ${s.title}", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    leadingIcon = { Icon(if (checked) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked, null, Modifier.size(18.dp), tint = if (checked) JaauKyaColors.StatusGreen else JaauKyaColors.Muted) },
                )
            }
        }
        if (note.isNotBlank()) Text(note, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
    }
}

private fun coordsOf(s: Stop): GeoCoords? = s.latitude?.let { la -> s.longitude?.let { GeoCoords(la, it) } }

private fun distanceMeters(a: GeoCoords, b: GeoCoords): Double {
    val r = 6_371_000.0
    val dLat = Math.toRadians(b.lat - a.lat); val dLng = Math.toRadians(b.lng - a.lng)
    val h = Math.sin(dLat / 2).let { it * it } + Math.cos(Math.toRadians(a.lat)) * Math.cos(Math.toRadians(b.lat)) * Math.sin(dLng / 2).let { it * it }
    return 2 * r * Math.asin(Math.min(1.0, Math.sqrt(h)))
}
